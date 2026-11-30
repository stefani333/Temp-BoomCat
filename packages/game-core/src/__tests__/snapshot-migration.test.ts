import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  SNAPSHOT_MIGRATIONS,
  SNAPSHOT_SCHEMA_VERSION,
  getGameView,
  parseGameSnapshot,
  runFullSimulation,
  type GameSnapshot,
  type SnapshotMigration,
} from '../index';

function realSnapshot(): GameSnapshot {
  const outcome = runFullSimulation({ playerCount: 2, seed: 211 });
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    gameId: outcome.state.gameId,
    roomId: outcome.state.roomId,
    state: structuredClone(outcome.state),
  };
}

/** 进行中的真实快照，用于验证迁移后还能继续行动。 */
function playingSnapshot(seed: number): GameSnapshot {
  const engine = GameEngine.createRoom({
    targetPlayerCount: 3,
    seed,
    hostName: '甲',
    hostIsBot: true,
  });
  engine.apply({ type: 'JOIN_ROOM', isBot: true, name: '乙' });
  engine.apply({ type: 'JOIN_ROOM', isBot: true, name: '丙' });
  for (const player of engine.snapshot().players) {
    engine.apply({ type: 'SET_READY', playerId: player.id, ready: true });
  }
  engine.apply({ type: 'SET_START_PLAYER', playerId: 'p1', startPlayerId: 'p1' });
  engine.apply({ type: 'START_GAME', playerId: 'p1' });
  const state = engine.snapshot();
  expect(state.phase).toBe('playing');
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    gameId: state.gameId,
    roomId: state.roomId,
    state: structuredClone(state),
  };
}

/**
 * 把当前版本的快照改写为真实的版本 1 结构：
 * state 内用 processedActionIds 替代 processedActions，且没有 stateVersion。
 */
function toLegacyV1(snapshot: GameSnapshot): Record<string, unknown> {
  const legacy = structuredClone(snapshot) as unknown as Record<string, unknown>;
  const state = legacy.state as Record<string, unknown>;
  const records = state.processedActions as Array<{ actionId: string }>;
  delete state.stateVersion;
  delete state.processedActions;
  state.processedActionIds = records.map((record) => record.actionId);
  legacy.schemaVersion = 1;
  return legacy;
}

describe('快照迁移机制', () => {
  it('正式登记表登记了 1 → 2 与 2 → 3 的真实迁移，当前版本为 3', () => {
    expect(SNAPSHOT_SCHEMA_VERSION).toBe(3);
    expect(SNAPSHOT_MIGRATIONS).toHaveLength(2);
    expect(SNAPSHOT_MIGRATIONS[0]?.from).toBe(1);
    expect(SNAPSHOT_MIGRATIONS[0]?.to).toBe(2);
    expect(SNAPSHOT_MIGRATIONS[1]?.from).toBe(2);
    expect(SNAPSHOT_MIGRATIONS[1]?.to).toBe(3);
  });

  it('已登记的迁移路径被执行，并可得到完整校验通过的快照', () => {
    const target = realSnapshot();
    const legacy = { ...target, schemaVersion: 0, legacyMarker: true };
    const migration: SnapshotMigration = {
      from: 0,
      to: SNAPSHOT_SCHEMA_VERSION,
      migrate: (input: unknown) => {
        const record = input as Record<string, unknown>;
        const { legacyMarker: _removed, ...rest } = record;
        return { ...rest, schemaVersion: SNAPSHOT_SCHEMA_VERSION };
      },
    };
    const result = parseGameSnapshot(legacy, { migrations: [migration] });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('迁移后应通过校验');
    expect(result.value.schemaVersion).toBe(SNAPSHOT_SCHEMA_VERSION);
    expect(result.value.state).toEqual(target.state);
  });

  it('迁移函数返回非法结构时被拒绝，不会静默降级', () => {
    const target = realSnapshot();
    const legacy = { ...target, schemaVersion: 0 };
    const brokenMigration: SnapshotMigration = {
      from: 0,
      to: SNAPSHOT_SCHEMA_VERSION,
      migrate: () => ({ schemaVersion: SNAPSHOT_SCHEMA_VERSION, gameId: 'x', roomId: 'y' }),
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
      to: SNAPSHOT_SCHEMA_VERSION,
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
      { from: 0, to: 1, migrate: () => ({ ...target, schemaVersion: 1 }) },
      {
        from: 1,
        to: SNAPSHOT_SCHEMA_VERSION,
        migrate: (input: unknown) => ({ ...(input as Record<string, unknown>), schemaVersion: SNAPSHOT_SCHEMA_VERSION }),
      },
    ];
    const result = parseGameSnapshot(legacy, { migrations: chain });
    expect(result.ok).toBe(true);
  });
});

describe('版本 1 到版本 2 的真实迁移', () => {
  it('真实版本 1 快照迁移成功并通过完整校验', () => {
    const current = realSnapshot();
    const legacy = toLegacyV1(current);
    expect(Array.isArray((legacy.state as Record<string, unknown>).processedActionIds)).toBe(true);

    const result = parseGameSnapshot(legacy);
    if (!result.ok) {
      throw new Error(`版本 1 快照应迁移成功：${result.error.code} @ ${result.error.path} ${result.error.detail}`);
    }
    expect(result.value.schemaVersion).toBe(3);
    expect(result.value.state.stateVersion).toBe(0);

    const ids = (legacy.state as Record<string, unknown>).processedActionIds as string[];
    // 版本 1 的记录全部进入 null 桶，迁移链会按窗口上限裁剪最旧记录。
    const expected = ids.slice(Math.max(0, ids.length - 200));
    expect(result.value.state.processedActions).toHaveLength(expected.length);
    expect(result.value.state.processedActions.map((record) => record.actionId)).toEqual(expected);
    expect(result.value.state.processedActions.every((record) => record.playerId === null)).toBe(true);
    expect(result.value.state.processedActions.every((record) => record.result.ok)).toBe(true);
    expect('processedActionIds' in (result.value.state as unknown as Record<string, unknown>)).toBe(false);
  });

  it('迁移结果通过完整校验：恢复后快照再解析仍然合法', () => {
    const legacy = toLegacyV1(realSnapshot());
    const parsed = parseGameSnapshot(legacy);
    if (!parsed.ok) throw new Error('不应失败');
    const engine = GameEngine.restore(parsed.value);
    const reparsed = parseGameSnapshot({
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
      gameId: engine.snapshot().gameId,
      roomId: engine.snapshot().roomId,
      state: engine.snapshot(),
    });
    expect(reparsed.ok).toBe(true);
  });

  it('迁移是确定性的：同一输入两次迁移结果深度相等', () => {
    const legacy = toLegacyV1(realSnapshot());
    const first = parseGameSnapshot(legacy);
    const second = parseGameSnapshot(legacy);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) throw new Error('不应失败');
    expect(first.value.state).toEqual(second.value.state);
  });

  it('迁移不修改原始输入', () => {
    const legacy = toLegacyV1(realSnapshot());
    const before = JSON.stringify(legacy);
    parseGameSnapshot(legacy);
    expect(JSON.stringify(legacy)).toBe(before);
  });

  it('版本 1 快照缺少 processedActionIds 时报 migration_failed，不补字段', () => {
    const legacy = toLegacyV1(realSnapshot());
    delete (legacy.state as Record<string, unknown>).processedActionIds;
    const result = parseGameSnapshot(legacy);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('不应通过');
    expect(result.error.code).toBe('migration_failed');
  });

  it('版本 1 快照带有版本 2 字段时拒绝推测性迁移', () => {
    const current = realSnapshot();
    const legacy = toLegacyV1(current);
    const state = legacy.state as Record<string, unknown>;
    state.stateVersion = 12;
    state.processedActions = [];
    const result = parseGameSnapshot(legacy);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('不应通过');
    expect(result.error.code).toBe('migration_failed');
  });

  it('迁移后的引擎可以继续行动，版本从 0 开始递增', () => {
    const legacy = toLegacyV1(playingSnapshot(231));
    const parsed = parseGameSnapshot(legacy);
    if (!parsed.ok) throw new Error('不应失败');
    const engine = GameEngine.restore(parsed.value);
    expect(engine.snapshot().stateVersion).toBe(0);

    const state = engine.snapshot();
    const currentId = state.currentPlayerId as string;
    const result = engine.apply({ type: 'DRAW_CARD', playerId: currentId }, 'after-migration');
    expect(result.ok).toBe(true);
    expect(engine.snapshot().stateVersion).toBe(1);
  });

  it('迁移后状态版本与对局视图一致', () => {
    const legacy = toLegacyV1(playingSnapshot(233));
    const parsed = parseGameSnapshot(legacy);
    if (!parsed.ok) throw new Error('不应失败');
    const engine = GameEngine.restore(parsed.value);
    const viewerId = engine.snapshot().players[0]!.id;
    expect(getGameView(engine, viewerId).stateVersion).toBe(engine.snapshot().stateVersion);
  });
});
