/**
 * 迁移状态三向校验。
 *
 * 三方来源必须区分清楚，避免把不同性质的不一致混成同一个布尔值：
 * - expected：代码中登记的期望迁移清单（EXPECTED_MIGRATIONS）
 * - loaded：TypeORM 实际从迁移目录加载到的迁移类名
 * - executed：数据库 migrations 表中已执行的迁移名称
 *
 * 判定顺序：先看待执行，再看待登记，最后才判定就绪。
 */

export type MigrationMismatchReason = 'migrations_pending' | 'migrations_unexpected';

export interface MigrationStateInput {
  expected: readonly string[];
  loaded: readonly string[];
  executed: readonly string[];
}

export interface MigrationStateDetails {
  pending: string[];
  unexpectedInDatabase: string[];
  unlisted: string[];
}

export type MigrationStateResult =
  | { ok: true; details: MigrationStateDetails }
  | { ok: false; reason: MigrationMismatchReason; details: MigrationStateDetails };

function unique(values: readonly string[]): string[] {
  return Array.from(new Set(values));
}

export function evaluateMigrationState(input: MigrationStateInput): MigrationStateResult {
  const expected = unique(input.expected);
  const loaded = unique(input.loaded);
  const executed = unique(input.executed);

  const executedSet = new Set(executed);
  const loadedSet = new Set(loaded);
  const expectedSet = new Set(expected);

  const details: MigrationStateDetails = {
    // 登记了但数据库里没有：需要执行迁移。
    pending: expected.filter(name => !executedSet.has(name)),
    // 数据库里有但代码加载不到：其他人或其他分支执行过、或迁移文件被删除。
    unexpectedInDatabase: executed.filter(name => !loadedSet.has(name)),
    // 迁移文件已加载但没有登记到期望清单：清单本身漏登记。
    unlisted: loaded.filter(name => !expectedSet.has(name)),
  };

  if (details.pending.length > 0) {
    return { ok: false, reason: 'migrations_pending', details };
  }
  if (details.unexpectedInDatabase.length > 0 || details.unlisted.length > 0) {
    return { ok: false, reason: 'migrations_unexpected', details };
  }
  return { ok: true, details };
}
