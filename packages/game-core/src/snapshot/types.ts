import type { DeepReadonly } from '../readonly';
import type { GameState } from '../types';

/** 当前持久化快照的 Schema 版本。与单机 localStorage 的外层 version 不是同一概念。 */
export const SNAPSHOT_SCHEMA_VERSION = 3;

/**
 * 快照包装结构。
 * schemaVersion 只存在于包装层，GameState 内部不重复版本字段。
 * state 对外按只读暴露，调用方不能借快照修改引擎状态。
 *
 * 版本 3 与版本 2 的结构相同，区别是幂等记录受窗口上限约束：
 * 每个玩家最多 200 条、历史 null 桶最多 200 条，总量不超过 1200 条。
 */
export interface GameSnapshotV3 {
  schemaVersion: 3;
  gameId: string;
  roomId: string;
  state: DeepReadonly<GameState>;
}

/**
 * 版本 2 的快照结构，仅用于迁移实现与迁移测试。
 * 与版本 3 的唯一差别是 processedActions 没有窗口上限。
 */
export interface GameSnapshotV2 {
  schemaVersion: 2;
  gameId: string;
  roomId: string;
  state: DeepReadonly<GameState>;
}

/**
 * 版本 1 的历史快照结构，仅用于迁移实现与迁移测试。
 * 与版本 2 的差异全部体现在 state 内的 stateVersion / processedActions 两个字段。
 */
export interface GameSnapshotV1 {
  schemaVersion: 1;
  gameId: string;
  roomId: string;
  state: DeepReadonly<Omit<GameState, 'stateVersion' | 'processedActions'> & {
    processedActionIds: string[];
  }>;
}

export type GameSnapshot = GameSnapshotV3;

export type SnapshotErrorCode =
  | 'invalid_input'
  | 'missing_schema_version'
  | 'invalid_schema_version'
  | 'unsupported_schema_version'
  | 'missing_field'
  | 'invalid_type'
  | 'unknown_field'
  | 'invalid_phase'
  | 'invalid_enum'
  | 'duplicate_seat'
  | 'duplicate_card_id'
  | 'duplicate_id'
  | 'card_count_mismatch'
  | 'card_type_mismatch'
  | 'invalid_pending'
  | 'state_contradiction'
  | 'migration_missing'
  | 'migration_failed';

export interface SnapshotError {
  code: SnapshotErrorCode;
  /** 可定位的字段路径，例如 state.players[0].seat。 */
  path: string;
  /** 具体原因，不含完整快照内容。 */
  detail: string;
}

export type ParseSnapshotResult =
  | { ok: true; value: GameSnapshot }
  | { ok: false; error: SnapshotError };

/**
 * 版本迁移登记项：把 from 版本的快照升级到 to 版本。
 * 只登记有真实依据的迁移，不猜测历史结构。
 */
export interface SnapshotMigration {
  from: number;
  to: number;
  migrate: (input: unknown) => unknown;
}

export interface ParseSnapshotOptions {
  /** 迁移登记表，默认使用 SNAPSHOT_MIGRATIONS；测试与后续版本可显式注入。 */
  migrations?: readonly SnapshotMigration[];
}
