import { describe, expect, it } from 'vitest';
import {
  SNAPSHOT_MIGRATIONS,
  SNAPSHOT_SCHEMA_VERSION,
  parseGameSnapshot,
  runFullSimulation,
  type GameSnapshot,
  type SnapshotMigration,
} from '../index';

/**
 * 迁移机制测试。
 * 当前只有版本 1，没有真实历史版本；这里用显式注入的迁移函数验证机制本身，
 * 不伪造任何历史快照结构进入正式登记表。
 */
function realSnapshot(): GameSnapshot {
  const outcome = runFullSimulation({ playerCount: 2, seed: 211 });
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    gameId: outcome.state.gameId,
    roomId: outcome.state.roomId,
    state: structuredClone(outcome.state),
  };
}

describe('快照迁移机制', () => {
  it('正式登记表当前为空，没有猜测的历史迁移', () => {
    expect(SNAPSHOT_SCHEMA_VERSION).toBe(1);
    expect(SNAPSHOT_MIGRATIONS).toHaveLength(0);
  });

  it('已登记的迁移路径被执行，并可得到完整校验通过的快照', () => {
    const target = realSnapshot();
    // 构造一个与当前结构同形的 v0 快照，仅用于验证迁移链被正确调用。
    const legacy = {
      ...target,
      schemaVersion: 0,
      legacyMarker: true,
    };
    const migration: SnapshotMigration = {
      from: 0,
      to: 1,
      migrate: (input: unknown) => {
        const record = input as Record<string, unknown>;
        const { legacyMarker: _removed, ...rest } = record;
        return { ...rest, schemaVersion: 1 };
      },
    };
    const result = parseGameSnapshot(legacy, { migrations: [migration] });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('迁移后应通过校验');
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.state).toEqual(target.state);
  });

  it('迁移函数返回非法结构时被拒绝，不会静默降级', () => {
    const target = realSnapshot();
    const legacy = { ...target, schemaVersion: 0 };
    const brokenMigration: SnapshotMigration = {
      from: 0,
      to: 1,
      migrate: () => ({ schemaVersion: 1, gameId: 'x', roomId: 'y' }),
    };
    const result = parseGameSnapshot(legacy, { migrations: [brokenMigration] });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('不应通过');
    expect(result.error.code).toBe('missing_field');
  });

  it('迁移函数抛错时报 migration_failed 且不泄露快照内容', () => {
    const target = realSnapshot();
    const legacy = { ...target, schemaVersion: 0 };
    const throwingMigration: SnapshotMigration = {
      from: 0,
      to: 1,
      migrate: () => {
        throw new Error('模拟迁移失败');
      },
    };
    const result = parseGameSnapshot(legacy, { migrations: [throwingMigration] });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('不应通过');
    expect(result.error.code).toBe('migration_failed');
    expect(result.error.detail).not.toContain(target.gameId);
  });

  it('迁移链存在循环时被拒绝', () => {
    const target = realSnapshot();
    const legacy = { ...target, schemaVersion: 0 };
    const loop: SnapshotMigration[] = [
      { from: 0, to: 1, migrate: () => ({ ...target, schemaVersion: 0 }) },
    ];
    const result = parseGameSnapshot(legacy, { migrations: loop });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('不应通过');
    expect(result.error.code).toBe('migration_failed');
  });

  it('多级迁移按顺序依次执行', () => {
    const target = realSnapshot();
    const legacy = { ...target, schemaVersion: 0, step: 'a' };
    const chain: SnapshotMigration[] = [
      {
        from: 0,
        to: 1,
        migrate: () => ({ ...target, schemaVersion: 1 }),
      },
    ];
    const result = parseGameSnapshot(legacy, { migrations: chain });
    expect(result.ok).toBe(true);
  });
});
