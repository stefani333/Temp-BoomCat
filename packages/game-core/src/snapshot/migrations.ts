import { SNAPSHOT_SCHEMA_VERSION, type SnapshotMigration } from './types';
import { trimProcessedActions } from '../idempotency';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 版本 1 到版本 2 的真实迁移。
 *
 * 版本 1 的 state 使用 processedActionIds 字符串数组，且没有 stateVersion；
 * 版本 2 改为带结果的 processedActions 记录，并新增 stateVersion。
 *
 * 迁移规则全部确定，不含推测：
 * - processedActionIds 逐项转为 { actionId, playerId: null, result: { ok: true } }，顺序保持不变。
 *   版本 1 的重复请求统一返回 { ok: true }，因此迁移后的原结果就是这个值。
 *   playerId 记为 null，表示历史记录没有玩家归属信息，查询时按版本 1 的全局语义匹配。
 * - stateVersion 记为 0：版本 1 没有版本计数，历史成功动作次数无法从快照还原，
 *   因此不使用 stepCount 冒充版本号，迁移后的版本从 0 重新开始。
 * - 输入先深拷贝，迁移不修改调用方对象。
 */
export const migrateV1ToV2: SnapshotMigration = {
  from: 1,
  to: 2,
  migrate(input: unknown): unknown {
    const snapshot = structuredClone(input) as Record<string, unknown>;
    const state = snapshot.state;
    if (!isRecord(state)) {
      throw new Error('版本 1 快照缺少 state 对象');
    }
    if ('stateVersion' in state || 'processedActions' in state) {
      throw new Error('版本 1 快照包含版本 2 字段，拒绝推测性迁移');
    }
    const ids = state.processedActionIds;
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
      throw new Error('版本 1 快照的 processedActionIds 结构无效');
    }

    const processedActions = ids.map((actionId) => ({
      actionId: actionId as string,
      playerId: null,
      result: { ok: true },
    }));
    delete state.processedActionIds;
    state.processedActions = processedActions;
    state.stateVersion = 0;
    snapshot.schemaVersion = 2;
    return snapshot;
  },
};

/**
 * 版本 2 到版本 3 的真实迁移。
 *
 * 版本 2 的幂等记录没有窗口上限，长时间对局可能把每个玩家的全部成功动作都写进快照；
 * 版本 3 引入窗口上限，迁移只做一件事：按既定保留策略裁剪每个玩家与 null 桶的最旧记录。
 *
 * 迁移规则全部确定，不含推测：
 * - 每个桶保留数组中最近的记录，桶内与桶外相对顺序不变；不足上限时原样保留。
 * - 不修改记录内容，不重新分配历史 null 记录，不修改 stepCount 与 stateVersion。
 * - 输入先深拷贝；processedActions 结构非法时直接失败，不静默丢弃记录。
 */
export const migrateV2ToV3: SnapshotMigration = {
  from: 2,
  to: 3,
  migrate(input: unknown): unknown {
    const snapshot = structuredClone(input) as Record<string, unknown>;
    const state = snapshot.state;
    if (!isRecord(state)) {
      throw new Error('版本 2 快照缺少 state 对象');
    }
    const records = state.processedActions;
    if (!Array.isArray(records)) {
      throw new Error('版本 2 快照的 processedActions 结构无效');
    }
    const valid = records.every(
      (record) =>
        isRecord(record) &&
        typeof record.actionId === 'string' &&
        (record.playerId === null || typeof record.playerId === 'string')
    );
    if (!valid) {
      throw new Error('版本 2 快照的 processedActions 记录结构无效');
    }

    state.processedActions = trimProcessedActions(
      records as Array<{ actionId: string; playerId: string | null; result: { ok: true } }>
    );
    snapshot.schemaVersion = 3;
    return snapshot;
  },
};

/** 已登记的快照迁移表。新增版本时在此追加，只登记有真实依据的迁移。 */
export const SNAPSHOT_MIGRATIONS: readonly SnapshotMigration[] = [migrateV1ToV2, migrateV2ToV3];

export { SNAPSHOT_SCHEMA_VERSION };
