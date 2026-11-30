import type { RoomState } from '../types';

/** 房间快照的 Schema 版本。初始版本为 1；只有真实结构升级时才新增迁移。 */
export const ROOM_SNAPSHOT_SCHEMA_VERSION = 1;

/**
 * 房间快照包装结构。
 * schemaVersion 只存在于包装层，RoomState 内部不重复版本字段。
 * 快照只包含房间领域数据，不包含任何游戏私有状态、seed 或随机流状态。
 */
export interface RoomSnapshotV1 {
  schemaVersion: 1;
  roomId: string;
  state: RoomState;
}

export type RoomSnapshot = RoomSnapshotV1;

export type RoomSnapshotErrorCode =
  | 'invalid_input'
  | 'missing_schema_version'
  | 'invalid_schema_version'
  | 'unsupported_schema_version'
  | 'missing_field'
  | 'invalid_type'
  | 'unknown_field'
  | 'invalid_enum'
  | 'invalid_time'
  | 'duplicate_player'
  | 'duplicate_seat'
  | 'duplicate_join_sequence'
  | 'invalid_owner'
  | 'invalid_vote'
  | 'state_contradiction';

export interface RoomSnapshotError {
  code: RoomSnapshotErrorCode;
  /** 可定位的字段路径，例如 state.players[0].seat。 */
  path: string;
  /** 具体原因，不包含完整快照内容。 */
  detail: string;
}

export type ParseRoomSnapshotResult =
  | { ok: true; value: RoomSnapshotV1 }
  | { ok: false; error: RoomSnapshotError };

export interface RestoreRoomOptions {
  /** 恢复时刻，必须显式传入；用于重建等待房间的回收计时起点。 */
  now: number;
}

export type RestoreRoomResult =
  | { ok: true; state: RoomState; normalizedConnections: boolean }
  | { ok: false; error: RoomSnapshotError };
