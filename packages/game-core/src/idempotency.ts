import type { ProcessedActionRecord } from './types';

/**
 * 幂等记录窗口的工程默认值。
 *
 * 这是当前工程的保留策略，不是产品决策参数：可以按真实对局的动作数量调整，
 * 调整后需要同步快照 Schema 版本与迁移，不能在多个文件里散落硬编码。
 */
export const MAX_PROCESSED_ACTIONS_PER_PLAYER = 200;

/**
 * 版本 1 迁移来的历史记录没有玩家归属（playerId 为 null），单独成桶。
 * 它与按玩家去重的语义不同：匹配时不区分玩家，保持版本 1 的全局 actionId 语义。
 */
export const MAX_LEGACY_PROCESSED_ACTIONS = 200;

/** 单机 / 单房间最大玩家数，用于给出快照记录总量的明确上限。 */
const MAX_PLAYER_SEATS = 5;

/**
 * 快照内幂等记录的总量硬上限：5 名玩家各自的窗口加上历史 null 桶。
 * 纯玩家记录总量不会超过 5 × 200 = 1000，额外 200 是历史兼容桶。
 */
export const MAX_TOTAL_PROCESSED_ACTIONS =
  MAX_PLAYER_SEATS * MAX_PROCESSED_ACTIONS_PER_PLAYER + MAX_LEGACY_PROCESSED_ACTIONS;

const LEGACY_BUCKET = 'legacy:null';

/** 记录的保留桶：历史 null 记录单独成桶，其余按玩家分桶。 */
export function processedBucketKey(record: { playerId: string | null }): string {
  return record.playerId === null ? LEGACY_BUCKET : `player:${record.playerId}`;
}

function bucketLimit(record: { playerId: string | null }): number {
  return record.playerId === null ? MAX_LEGACY_PROCESSED_ACTIONS : MAX_PROCESSED_ACTIONS_PER_PLAYER;
}

/**
 * 按保留策略裁剪幂等记录：每个桶只保留最近的记录，桶内与桶外的相对顺序不变。
 * 纯函数，不修改入参；被淘汰的记录只可能来自同一个桶，不会波及他人。
 */
export function trimProcessedActions(
  records: readonly ProcessedActionRecord[]
): ProcessedActionRecord[] {
  const kept = new Array<boolean>(records.length).fill(false);
  const counts = new Map<string, number>();

  // 从后往前遍历：桶内最近 limit 条保留，更早的丢弃。
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index] as ProcessedActionRecord;
    const key = processedBucketKey(record);
    const seen = (counts.get(key) ?? 0) + 1;
    if (seen <= bucketLimit(record)) {
      kept[index] = true;
      counts.set(key, seen);
    }
  }

  return records.filter((_, index) => kept[index]);
}

/**
 * 幂等查询：同一玩家的同一 actionId 命中一次；历史 null 记录按版本 1 的全局语义匹配。
 * 只能命中仍在窗口内的记录，窗口外由服务端数据库兜底。
 */
export function findProcessedAction(
  records: readonly ProcessedActionRecord[],
  actionId: string,
  owner: string | null
): ProcessedActionRecord | undefined {
  return records.find(
    (record) => record.actionId === actionId && (record.playerId === null || record.playerId === owner)
  );
}
