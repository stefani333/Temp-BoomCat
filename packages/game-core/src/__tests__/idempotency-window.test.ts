import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  SNAPSHOT_SCHEMA_VERSION,
  parseGameSnapshot,
  type GameSnapshot,
} from '../index';
import { stateOf } from './helpers';

const PER_PLAYER = 200;
const LEGACY = 200;
const TOTAL_CAP = 1200;

function lobbyEngine(seed = 1001): GameEngine {
  return GameEngine.createRoom({ targetPlayerCount: 3, seed, hostName: '我' });
}

/** 大厅里再加入一名模拟玩家，便于验证多玩家窗口互不影响。 */
function lobbyWithGuest(seed: number): GameEngine {
  const engine = lobbyEngine(seed);
  expect(engine.apply({ type: 'JOIN_ROOM', isBot: true, name: '乙' }).ok).toBe(true);
  return engine;
}

function playingEngine(seed = 1003): GameEngine {
  const engine = lobbyEngine(seed);
  engine.apply({ type: 'JOIN_ROOM', isBot: true, name: '乙' });
  engine.apply({ type: 'JOIN_ROOM', isBot: true, name: '丙' });
  for (const player of engine.snapshot().players) {
    engine.apply({ type: 'SET_READY', playerId: player.id, ready: true });
  }
  engine.apply({ type: 'SET_START_PLAYER', playerId: 'p1', startPlayerId: 'p1' });
  expect(engine.apply({ type: 'START_GAME', playerId: 'p1' }).ok).toBe(true);
  return engine;
}

/** 大厅里反复准备是最轻的成功动作，用于快速填充幂等记录窗口。 */
function ready(engine: GameEngine, playerId: string, actionId: string): void {
  const result = engine.apply({ type: 'SET_READY', playerId, ready: true }, actionId);
  expect(result.ok).toBe(true);
}

function actionsOf(engine: GameEngine, playerId: string | null): string[] {
  return engine
    .snapshot()
    .processedActions.filter((record) => record.playerId === playerId)
    .map((record) => record.actionId);
}

function snapshotOf(engine: GameEngine): GameSnapshot {
  const state = engine.snapshot();
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    gameId: state.gameId,
    roomId: state.roomId,
    state,
  };
}

type SyntheticRecord = { actionId: string; playerId: string | null };

/** 用真实快照为底，替换幂等记录，构造用于迁移与上限校验的载荷。 */
function withRecords(
  base: GameSnapshot,
  records: SyntheticRecord[],
  version: 2 | 3 = 3
): Record<string, unknown> {
  const payload = structuredClone(base) as unknown as Record<string, unknown>;
  const state = payload.state as Record<string, unknown>;
  state.processedActions = records.map((record) => ({
    actionId: record.actionId,
    playerId: record.playerId,
    result: { ok: true },
  }));
  state.stepCount = Math.max(records.length + 10, 300);
  state.stateVersion = Math.min(state.stateVersion as number, state.stepCount as number);
  payload.schemaVersion = version;
  return payload;
}

describe('E-04 每玩家窗口', () => {
  it('单玩家 200 条全部保留，顺序为提交顺序', () => {
    const engine = lobbyEngine();
    for (let index = 1; index <= PER_PLAYER; index += 1) ready(engine, 'p1', `a-${index}`);
    expect(actionsOf(engine, 'p1')).toEqual(
      Array.from({ length: PER_PLAYER }, (_, index) => `a-${index + 1}`)
    );
  });

  it('第 201 条只保留最近 200 条，淘汰最旧一条', () => {
    const engine = lobbyEngine(1007);
    for (let index = 1; index <= PER_PLAYER + 1; index += 1) ready(engine, 'p1', `a-${index}`);
    const kept = actionsOf(engine, 'p1');
    expect(kept).toHaveLength(PER_PLAYER);
    expect(kept[0]).toBe('a-2');
    expect(kept.at(-1)).toBe('a-201');
  });

  it('继续增加时窗口不超过 200，且始终淘汰最旧记录', () => {
    const engine = lobbyEngine(1009);
    for (let index = 1; index <= 260; index += 1) ready(engine, 'p1', `a-${index}`);
    const kept = actionsOf(engine, 'p1');
    expect(kept).toHaveLength(PER_PLAYER);
    expect(kept[0]).toBe('a-61');
    expect(kept.at(-1)).toBe('a-260');
    const seqs = kept.map((id) => Number(id.slice(2)));
    expect(seqs).toEqual([...seqs].sort((left, right) => left - right));
  });

  it('多玩家分别计算，某玩家动作多不会淘汰其他玩家记录', () => {
    const engine = lobbyWithGuest(1013);
    for (let index = 1; index <= 200; index += 1) {
      ready(engine, 'p1', `p1-${index}`);
      ready(engine, 'p2', `p2-${index}`);
    }
    expect(actionsOf(engine, 'p2')).toHaveLength(PER_PLAYER);

    // p1 再追加 40 条，只应淘汰 p1 自己的记录。
    for (let index = 201; index <= 240; index += 1) ready(engine, 'p1', `p1-${index}`);
    expect(actionsOf(engine, 'p1')).toHaveLength(PER_PLAYER);
    expect(actionsOf(engine, 'p1')[0]).toBe('p1-41');
    expect(actionsOf(engine, 'p2')).toHaveLength(PER_PLAYER);
    expect(actionsOf(engine, 'p2')[0]).toBe('p2-1');
    expect(actionsOf(engine, 'p2').at(-1)).toBe('p2-200');
    expect(engine.snapshot().processedActions).toHaveLength(400);
  });

  it('快照记录总量有明确上限：5 名玩家各满窗加历史桶共 1200 条合法，超出拒绝', () => {
    const base = snapshotOf(playingEngine(1017));
    const full: SyntheticRecord[] = [];
    for (let player = 1; player <= 5; player += 1) {
      for (let index = 1; index <= PER_PLAYER; index += 1) {
        full.push({ actionId: `p${player}-${index}`, playerId: `p${player}` });
      }
    }
    const legacy: SyntheticRecord[] = Array.from({ length: LEGACY }, (_, index) => ({
      actionId: `legacy-${index + 1}`,
      playerId: null,
    }));
    expect(full.length + legacy.length).toBe(TOTAL_CAP);
    const atCap = parseGameSnapshot(withRecords(base, [...full, ...legacy]));
    expect(atCap.ok).toBe(true);

    // 总量上限作为最后防线：记录来自 7 个桶时每个桶都没超窗口，但总量超限。
    const overTotal: SyntheticRecord[] = [];
    for (let bucket = 1; bucket <= 7; bucket += 1) {
      for (let index = 1; index <= PER_PLAYER; index += 1) {
        overTotal.push({ actionId: `x${bucket}-${index}`, playerId: `x${bucket}` });
      }
    }
    const overResult = parseGameSnapshot(withRecords(base, overTotal));
    expect(overResult.ok).toBe(false);
    if (overResult.ok) throw new Error('不应通过');
    expect(overResult.error.code).toBe('state_contradiction');
  });
});

describe('E-04 窗口内的重复请求语义', () => {
  it('窗口内重复请求返回首次保存的原始结果', () => {
    const engine = lobbyEngine(1019);
    ready(engine, 'p1', 'dup-1');
    const recorded = engine.snapshot().processedActions.find((record) => record.actionId === 'dup-1');
    const replay = engine.apply({ type: 'SET_READY', playerId: 'p1', ready: true }, 'dup-1');
    expect(replay).toEqual(recorded?.result);
    expect(replay).toEqual({ ok: true });
  });

  it('重复请求不改变版本、步数、事件与随机数', () => {
    const engine = lobbyEngine(1021);
    ready(engine, 'p1', 'dup-2');
    const before = engine.snapshot();
    engine.apply({ type: 'SET_READY', playerId: 'p1', ready: true }, 'dup-2');
    const after = engine.snapshot();
    expect(after.stateVersion).toBe(before.stateVersion);
    expect(after.stepCount).toBe(before.stepCount);
    expect(after.eventLog).toEqual(before.eventLog);
    expect(after.rngState).toBe(before.rngState);
    expect(after.processedActions).toEqual(before.processedActions);
  });

  it('被窗口淘汰的旧记录不再被内存命中，会重新结算', () => {
    const engine = lobbyEngine(1023);
    for (let index = 1; index <= PER_PLAYER; index += 1) ready(engine, 'p1', `w-${index}`);
    // a-1 是最早的记录，仍在窗口内，重复请求不结算。
    const versionBeforeReplay = engine.snapshot().stateVersion;
    ready(engine, 'p1', 'w-1');
    expect(engine.snapshot().stateVersion).toBe(versionBeforeReplay);

    // 追加一条把它挤出窗口，再重复请求会重新结算。
    ready(engine, 'p1', 'w-201');
    expect(actionsOf(engine, 'p1')).not.toContain('w-1');
    const versionBefore = engine.snapshot().stateVersion;
    ready(engine, 'p1', 'w-1');
    expect(engine.snapshot().stateVersion).toBe(versionBefore + 1);
    expect(actionsOf(engine, 'p1').at(-1)).toBe('w-1');
  });

  it('不同玩家相同 actionId 在窗口内互相独立', () => {
    const engine = lobbyWithGuest(1027);
    for (let index = 1; index <= 5; index += 1) {
      ready(engine, 'p1', `shared-${index}`);
      ready(engine, 'p2', `shared-${index}`);
    }
    const shared = engine
      .snapshot()
      .processedActions.filter((record) => record.actionId === 'shared-1');
    expect(shared).toHaveLength(2);
    expect(shared.map((record) => record.playerId).sort()).toEqual(['p1', 'p2']);
  });

  it('失败动作不占用窗口，也不淘汰已有记录', () => {
    const engine = lobbyEngine(1029);
    for (let index = 1; index <= PER_PLAYER; index += 1) ready(engine, 'p1', `f-${index}`);
    const before = engine.snapshot().processedActions;
    expect(before).toHaveLength(PER_PLAYER);

    const failed = engine.apply({ type: 'SET_READY', playerId: 'ghost', ready: true }, 'f-fail');
    expect(failed.ok).toBe(false);
    expect(engine.snapshot().processedActions).toEqual(before);
    expect(actionsOf(engine, 'p1')[0]).toBe('f-1');

    // 失败后同一 ID 修正重试可以成功，并正常进入窗口。
    ready(engine, 'p1', 'f-fail');
    const after = engine.snapshot().processedActions;
    expect(after).toHaveLength(PER_PLAYER);
    expect(after.at(-1)?.actionId).toBe('f-fail');
    expect(after[0]?.actionId).toBe('f-2');
  });

  it('修改返回的 ActionResult 不影响内部保存的结果', () => {
    const engine = lobbyEngine(1031);
    const first = engine.apply({ type: 'SET_READY', playerId: 'p1', ready: true }, 'mut-1');
    expect(first.ok).toBe(true);
    (first as { ok: boolean }).ok = false;

    const stored = engine.snapshot().processedActions.find((record) => record.actionId === 'mut-1');
    expect(stored?.result).toEqual({ ok: true });
    const replay = engine.apply({ type: 'SET_READY', playerId: 'p1', ready: true }, 'mut-1');
    expect(replay).toEqual({ ok: true });
  });
});

describe('E-04 历史 null 桶与迁移', () => {
  it('null 桶按窗口保留最近记录，且保留版本 1 的全局匹配语义', () => {
    const base = snapshotOf(lobbyEngine(1033));
    const legacy: SyntheticRecord[] = Array.from({ length: 250 }, (_, index) => ({
      actionId: `legacy-${index + 1}`,
      playerId: null,
    }));
    const parsed = parseGameSnapshot(withRecords(base, legacy, 2));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error('版本 2 快照应迁移成功');

    const kept = parsed.value.state.processedActions;
    expect(kept).toHaveLength(LEGACY);
    expect(kept.every((record) => record.playerId === null)).toBe(true);
    expect(kept[0]?.actionId).toBe('legacy-51');
    expect(kept.at(-1)?.actionId).toBe('legacy-250');

    const engine = GameEngine.restore(parsed.value);
    const versionBefore = engine.snapshot().stateVersion;
    // 历史 null 记录不归属任何玩家，任何玩家的同名请求都按旧版全局语义命中。
    const replay = engine.apply({ type: 'SET_READY', playerId: 'p1', ready: true }, 'legacy-250');
    expect(replay).toEqual({ ok: true });
    expect(engine.snapshot().stateVersion).toBe(versionBefore);

    // 已被裁剪掉的记录不再命中。
    const evicted = engine.apply({ type: 'SET_READY', playerId: 'p1', ready: true }, 'legacy-1');
    expect(evicted.ok).toBe(true);
    expect(engine.snapshot().stateVersion).toBe(versionBefore + 1);
  });

  it('新产生的成功记录始终带真实 playerId，不会落入 null 桶', () => {
    const engine = lobbyEngine(1037);
    // 未指定 playerId 的加入房间动作按新加入的玩家归属。
    expect(engine.apply({ type: 'JOIN_ROOM', isBot: true, name: '乙' }, 'join-1').ok).toBe(true);
    const record = engine.snapshot().processedActions.find((item) => item.actionId === 'join-1');
    expect(record?.playerId).toBe('p2');
    expect(engine.snapshot().processedActions.every((item) => item.playerId !== null)).toBe(true);
  });

  it('迁移旧版超限快照：每个桶只裁剪最旧记录，其余内容不变', () => {
    const base = snapshotOf(playingEngine(1039));
    const records: SyntheticRecord[] = [];
    for (let index = 1; index <= 250; index += 1) {
      records.push({ actionId: `heavy-${index}`, playerId: 'p1' });
      records.push({ actionId: `light-${index}`, playerId: 'p2' });
    }
    const payload = withRecords(base, records, 2);
    const before = JSON.stringify(payload);
    const stepCountBefore = (payload.state as Record<string, unknown>).stepCount;

    const parsed = parseGameSnapshot(payload);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error('迁移应成功');
    expect(parsed.value.schemaVersion).toBe(3);

    const heavy = parsed.value.state.processedActions.filter((record) => record.playerId === 'p1');
    const light = parsed.value.state.processedActions.filter((record) => record.playerId === 'p2');
    expect(heavy).toHaveLength(PER_PLAYER);
    expect(heavy[0]?.actionId).toBe('heavy-51');
    expect(light).toHaveLength(PER_PLAYER);
    expect(light[0]?.actionId).toBe('light-51');
    expect(parsed.value.state.stepCount).toBe(stepCountBefore);
    expect(parsed.value.state.stateVersion).toBe(base.state.stateVersion);

    // 迁移不修改输入对象
    expect(JSON.stringify(payload)).toBe(before);
  });

  it('迁移结果通过完整校验：恢复后快照再解析仍然合法', () => {
    const base = snapshotOf(playingEngine(1041));
    const records: SyntheticRecord[] = Array.from({ length: 260 }, (_, index) => ({
      actionId: `m-${index + 1}`,
      playerId: 'p1',
    }));
    const parsed = parseGameSnapshot(withRecords(base, records, 2));
    if (!parsed.ok) throw new Error('不应失败');
    const engine = GameEngine.restore(parsed.value);
    const reparsed = parseGameSnapshot(snapshotOf(engine));
    expect(reparsed.ok).toBe(true);
  });

  it('迁移失败与未知版本明确拒绝', () => {
    const base = snapshotOf(playingEngine(1043));
    const brokenArray = withRecords(base, [], 2);
    (brokenArray.state as Record<string, unknown>).processedActions = 'not-an-array';
    const broken = parseGameSnapshot(brokenArray);
    expect(broken.ok).toBe(false);
    if (broken.ok) throw new Error('不应通过');
    expect(broken.error.code).toBe('migration_failed');

    const unknown = parseGameSnapshot({ ...withRecords(base, [], 3), schemaVersion: 99 });
    expect(unknown.ok).toBe(false);
    if (unknown.ok) throw new Error('不应通过');
    expect(unknown.error.code).toBe('unsupported_schema_version');
  });

  it('旧版单机存档（存档格式 2、快照版本 2）仍能恢复续局', () => {
    const base = snapshotOf(playingEngine(1047));
    const legacySaveState = structuredClone(base.state) as unknown as Record<string, unknown>;
    const save = {
      version: 2,
      savedAt: '2026-11-30T00:00:00.000Z',
      config: { count: 3, name: '我', startSeat: 1 },
      snapshotSchemaVersion: 2,
      state: legacySaveState,
    };
    const restored = GameEngine.restore({
      schemaVersion: save.snapshotSchemaVersion,
      gameId: save.state.gameId,
      roomId: save.state.roomId,
      state: save.state,
    });
    expect(restored.snapshot().phase).toBe('playing');
    const currentId = restored.snapshot().currentPlayerId as string;
    expect(restored.apply({ type: 'DRAW_CARD', playerId: currentId }, 'after-legacy').ok).toBe(true);
  });

  it('快照序列化往返后记录不超上限，restore 后内容与顺序一致', () => {
    const engine = lobbyEngine(1049);
    for (let index = 1; index <= 230; index += 1) ready(engine, 'p1', `s-${index}`);
    const payload = snapshotOf(engine);
    const roundTrip = JSON.parse(JSON.stringify(payload)) as GameSnapshot;
    expect(roundTrip.state.processedActions).toHaveLength(PER_PLAYER);

    const restored = GameEngine.restore(roundTrip);
    expect(restored.snapshot().processedActions).toEqual(engine.snapshot().processedActions);
    expect(restored.snapshot().processedActions.map((record) => record.actionId)).toEqual(
      actionsOf(engine, 'p1')
    );
  });

  it('恢复后的窗口仍按玩家裁剪', () => {
    const engine = lobbyEngine(1051);
    for (let index = 1; index <= PER_PLAYER; index += 1) ready(engine, 'p1', `r-${index}`);
    const restored = GameEngine.restore(snapshotOf(engine));
    ready(restored, 'p1', 'r-201');
    const kept = actionsOf(restored, 'p1');
    expect(kept).toHaveLength(PER_PLAYER);
    expect(kept[0]).toBe('r-2');
    expect(kept.at(-1)).toBe('r-201');
  });

  it('校验拒绝超过每玩家窗口的快照，不静默接受超限数据', () => {
    const base = snapshotOf(playingEngine(1053));
    const records: SyntheticRecord[] = Array.from({ length: 201 }, (_, index) => ({
      actionId: `over-${index + 1}`,
      playerId: 'p1',
    }));
    const result = parseGameSnapshot(withRecords(base, records, 3));
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('不应通过');
    expect(result.error.code).toBe('state_contradiction');
    // 同一份超限数据以版本 2 输入会被迁移裁剪后通过，说明拒绝只针对未迁移的当前版本。
    const migrated = parseGameSnapshot(withRecords(base, records, 2));
    expect(migrated.ok).toBe(true);
  });
});
