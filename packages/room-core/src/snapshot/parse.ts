import { cloneRoomState, isFiniteTime } from '../internal';
import type { RoomState } from '../types';
import {
  ROOM_SNAPSHOT_SCHEMA_VERSION,
  type ParseRoomSnapshotResult,
  type RestoreRoomOptions,
  type RestoreRoomResult,
  type RoomSnapshotError,
  type RoomSnapshotV1,
} from './types';
import { validateRoomState } from './validate';

const SNAPSHOT_KEYS = ['schemaVersion', 'roomId', 'state'] as const;

function bad(code: RoomSnapshotError['code'], path: string, detail: string): RoomSnapshotError {
  return { code, path, detail };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 生成可持久化的房间快照：深拷贝，不与运行时状态共享引用。 */
export function createRoomSnapshot(state: RoomState): RoomSnapshotV1 {
  return {
    schemaVersion: ROOM_SNAPSHOT_SCHEMA_VERSION,
    roomId: state.roomId,
    state: cloneRoomState(state),
  };
}

/**
 * 严格解析房间快照。
 * 只接受当前版本；未知字段、缺失字段、非法枚举、重复玩家/座位/joinSequence 与状态矛盾一律拒绝。
 * 不做任何隐式迁移，避免把不确定的数据带入房间。
 */
export function parseRoomSnapshot(input: unknown): ParseRoomSnapshotResult {
  if (!isPlainObject(input)) {
    return { ok: false, error: bad('invalid_input', '$', '快照必须是对象') };
  }
  for (const key of Object.keys(input)) {
    if (!(SNAPSHOT_KEYS as readonly string[]).includes(key)) {
      return { ok: false, error: bad('unknown_field', `$.${key}`, '未知字段') };
    }
  }
  if (!('schemaVersion' in input)) {
    return {
      ok: false,
      error: bad('missing_schema_version', '$.schemaVersion', '缺少 Schema 版本'),
    };
  }
  const version = input.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version <= 0) {
    return {
      ok: false,
      error: bad('invalid_schema_version', '$.schemaVersion', 'Schema 版本必须是正整数'),
    };
  }
  if (version !== ROOM_SNAPSHOT_SCHEMA_VERSION) {
    return {
      ok: false,
      error: bad(
        'unsupported_schema_version',
        '$.schemaVersion',
        `仅支持版本 ${ROOM_SNAPSHOT_SCHEMA_VERSION}`,
      ),
    };
  }
  if (typeof input.roomId !== 'string' || input.roomId.trim() === '') {
    return { ok: false, error: bad('invalid_type', '$.roomId', '必须是非空字符串') };
  }
  if (!('state' in input)) {
    return { ok: false, error: bad('missing_field', '$.state', '缺少房间状态') };
  }
  const validated = validateRoomState(input.state, '$.state');
  if (!validated.ok) return validated;
  if (validated.value.roomId !== input.roomId) {
    return {
      ok: false,
      error: bad('state_contradiction', '$.roomId', '包装层与房间状态的 roomId 不一致'),
    };
  }
  return {
    ok: true,
    value: { schemaVersion: ROOM_SNAPSHOT_SCHEMA_VERSION, roomId: input.roomId, state: validated.value },
  };
}

/**
 * 从快照恢复房间。
 * 连接引用属于上一进程的传输层资源，恢复时一律置为离线并要求服务端等待重连：
 * 不能把重启前的 Socket 连接当成仍然有效，也不能让等待房间立即被误判为需要回收。
 * 恢复不改写 roomVersion，因为这不是一次业务转换。
 */
export function restoreRoom(input: unknown, options: RestoreRoomOptions): RestoreRoomResult {
  if (!isFiniteTime(options?.now)) {
    return { ok: false, error: bad('invalid_time', 'now', '恢复时间必须是毫秒时间戳') };
  }
  const parsed = parseRoomSnapshot(input);
  if (!parsed.ok) return { ok: false, error: parsed.error };

  const state = cloneRoomState(parsed.value.state);
  let normalizedConnections = false;
  for (const player of state.players) {
    if (player.connection === 'online') {
      normalizedConnections = true;
    }
    player.connection = 'offline';
    player.connectionId = null;
  }
  if (state.status === 'waiting') {
    state.waitingEmptySince = options.now;
  }
  return { ok: true, state, normalizedConnections };
}
