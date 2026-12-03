import type { ReadonlyGameState } from '@bombcat/game-core';

export interface SnapshotConfig {
  count: 2 | 3 | 4 | 5;
  name: string;
  seed?: number;
  startSeat: number;
}

/**
 * 单机本地存档结构。
 * 该结构只服务本地存档，version 是存档格式版本，与 game-core 快照的 schemaVersion 不是同一概念。
 * snapshotSchemaVersion 记录写入 state 时使用的快照 Schema 版本，只用于在续局时选择迁移路径。
 * state 使用只读类型，避免调用方通过存档对象改写引擎状态。
 */
export interface GameSnapshot {
  version: 2;
  savedAt: string;
  config: SnapshotConfig;
  snapshotSchemaVersion: number;
  state: ReadonlyGameState;
}

const STORAGE_KEY = 'bombcat:game-snapshot:v1';

/** 版本 1 存档没有记录快照 Schema 版本，state 固定是快照版本 1 的结构。 */
const LEGACY_SAVE_VERSION = 1;
const LEGACY_STATE_SCHEMA_VERSION = 1;

function isValidConfig(value: unknown): value is SnapshotConfig {
  if (!value || typeof value !== 'object') return false;
  const config = value as Partial<SnapshotConfig>;
  return (
    typeof config.count === 'number'
    && Number.isInteger(config.count)
    && config.count >= 2
    && config.count <= 5
    && typeof config.name === 'string'
    && typeof config.startSeat === 'number'
    && Number.isInteger(config.startSeat)
    && config.startSeat >= 1
    && config.startSeat <= config.count
    && (config.seed === undefined || typeof config.seed === 'number')
  );
}

function isValidState(value: unknown): value is ReadonlyGameState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<ReadonlyGameState>;
  return (
    (state.phase === 'lobby' || state.phase === 'playing' || state.phase === 'finished')
    && Array.isArray(state.players)
    && state.players.length > 0
    && Array.isArray(state.drawPile)
    && Array.isArray(state.discardPile)
    && Array.isArray(state.removedPile)
    && Array.isArray(state.eventLog)
    && typeof state.rngState === 'number'
    && typeof state.targetPlayerCount === 'number'
  );
}

/**
 * 读取本地存档。
 *
 * 兼容处理只针对单机存档自身的格式：早期版本的存档没有 processedActionIds 与 stepCount
 * 两个记账字段，这里按旧版读取逻辑补上空值，属于存档格式兼容，不是把旧数据冒充新 Schema 版本。
 * 真正的结构校验与版本迁移由 GameEngine.restore 调用 game-core 的快照解析器完成。
 *
 * 读取失败时保留原始存档不清除，避免用户进度被静默删除。
 */
export function loadSnapshot(): GameSnapshot | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      version?: unknown;
      savedAt?: unknown;
      config?: unknown;
      snapshotSchemaVersion?: unknown;
      state?: unknown;
    };
    if (!isValidConfig(parsed.config) || !isValidState(parsed.state)) {
      return null;
    }
    const legacy = parsed.version === LEGACY_SAVE_VERSION;
    if (!legacy && parsed.version !== 2) {
      return null;
    }
    const snapshotSchemaVersion = legacy
      ? LEGACY_STATE_SCHEMA_VERSION
      : typeof parsed.snapshotSchemaVersion === 'number'
        ? parsed.snapshotSchemaVersion
        : LEGACY_STATE_SCHEMA_VERSION;
    // 只有版本 1 存档才补旧记账字段；版本 2 存档的结构必须原样交给快照校验器，不得额外加字段。
    const rawState = parsed.state as ReadonlyGameState & {
      processedActionIds?: unknown;
      stepCount?: unknown;
    };
    const state = legacy
      ? ({
          ...rawState,
          processedActionIds: Array.isArray(rawState.processedActionIds)
            ? rawState.processedActionIds
            : [],
          stepCount: typeof rawState.stepCount === 'number' ? rawState.stepCount : 0,
        } as ReadonlyGameState)
      : parsed.state;
    return {
      version: 2,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
      config: parsed.config,
      snapshotSchemaVersion,
      state,
    };
  } catch {
    return null;
  }
}

export function saveSnapshot(snapshot: GameSnapshot): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // 存储空间不足或隐私模式禁用时忽略，不影响当前对局
  }
}

/** 删除本地单机存档；只影响本地进度，不涉及服务端数据与游客会话。 */
export function clearSnapshot(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 隐私模式下可能拒绝访问，忽略失败
  }
}
