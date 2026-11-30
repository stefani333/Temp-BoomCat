import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  SNAPSHOT_SCHEMA_VERSION,
  getGameView,
  parseGameSnapshot,
  runFullSimulation,
  type GameSnapshot,
  type ReadonlyGameState,
  type Player,
} from '../index';

/** 开一局到 playing 阶段，不发牌外动作，保证状态稳定可断言。 */
function startPlaying(seed: number, playerCount: 2 | 3 | 4 | 5 = 4): ReadonlyGameState {
  const engine = GameEngine.createRoom({
    targetPlayerCount: playerCount,
    seed,
    hostName: '甲',
    hostIsBot: true,
  });
  for (let seat = 2; seat <= playerCount; seat += 1) {
    engine.apply({ type: 'JOIN_ROOM', isBot: true, name: `乙${seat}` });
  }
  for (const player of engine.snapshot().players) {
    engine.apply({ type: 'SET_READY', playerId: player.id, ready: true });
  }
  engine.apply({ type: 'SET_START_PLAYER', playerId: 'p1', startPlayerId: 'p1' });
  const started = engine.apply({ type: 'START_GAME', playerId: 'p1' });
  expect(started.ok).toBe(true);
  expect(engine.snapshot().phase).toBe('playing');
  return structuredClone(engine.snapshot());
}

/** 开一局并打出一张跳过牌，制造真实的 pending 反制状态。 */
function startWithPending(seed: number): ReadonlyGameState {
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

  const current = engine.snapshot().players.find(player => player.id === engine.snapshot().currentPlayerId);
  expect(current).toBeDefined();
  const playable = current?.hand.find(card => card.type === 'skip' || card.type === 'attack');
  expect(playable).toBeDefined();
  const played = engine.apply({
    type: 'PLAY_CARD',
    playerId: current?.id as string,
    cardIds: [playable?.id as string],
  });
  expect(played.ok).toBe(true);
  return structuredClone(engine.snapshot());
}

function snapshotOf(state: ReadonlyGameState): GameSnapshot {
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    gameId: state.gameId,
    roomId: state.roomId,
    state: structuredClone(state),
  };
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function expectError(result: ReturnType<typeof parseGameSnapshot>, code: string): void {
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error(`预期应当拒绝，实际通过，期望错误码 ${code}`);
  }
  expect(result.error.code).toBe(code);
  expect(result.error.path.length).toBeGreaterThan(0);
  expect(result.error.detail.length).toBeGreaterThan(0);
}

describe('parseGameSnapshot 合法快照', () => {
  it('接受等待阶段的真实快照', () => {
    const engine = GameEngine.createRoom({ targetPlayerCount: 2, seed: 7 });
    engine.apply({ type: 'JOIN_ROOM', name: '乙', isBot: true });
    const result = parseGameSnapshot(snapshotOf(engine.snapshot()));
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('不应失败');
    expect(result.value.schemaVersion).toBe(SNAPSHOT_SCHEMA_VERSION);
    expect(result.value.schemaVersion).toBe(2);
    expect(result.value.gameId).toBe(engine.snapshot().gameId);
    expect(result.value.roomId).toBe(engine.snapshot().roomId);
    expect(result.value.state.players).toHaveLength(2);
  });

  it('接受进行中的真实快照并保持状态等价', () => {
    const state = startPlaying(11, 3);
    const result = parseGameSnapshot(snapshotOf(state));
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('不应失败');
    expect(result.value.state).toEqual(state);
    expect(result.value.state.phase).toBe('playing');
  });

  it('接受已结束的真实快照', () => {
    const outcome = runFullSimulation({ playerCount: 2, seed: 3 });
    expect(outcome.finished).toBe(true);
    const result = parseGameSnapshot(snapshotOf(outcome.state));
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('不应失败');
    expect(result.value.state.winnerPlayerId).not.toBeNull();
  });

  it('解析后的快照可直接进入引擎并继续对局视图', () => {
    const state = startPlaying(23, 3);
    const result = parseGameSnapshot(snapshotOf(state));
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('不应失败');
    const engine = GameEngine.restore(result.value);
    const viewer = engine.snapshot().players[0] as Player;
    const view = getGameView(engine, viewer.id);
    expect(view.phase).toBe('playing');
    expect(view.players).toHaveLength(view.players.length);
  });
  it('多人数、多随机种子的完整对局快照均可解析', () => {
    const playerCounts = [2, 3, 4, 5] as const;
    for (const playerCount of playerCounts) {
      for (const seed of [5, 17, 29]) {
        const outcome = runFullSimulation({ playerCount, seed, maxSteps: 600 });
        const result = parseGameSnapshot(snapshotOf(outcome.state));
        if (!result.ok) {
          throw new Error(
            `${playerCount} 人 seed=${seed} 的真实快照被拒绝：${result.error.code} @ ${result.error.path} ${result.error.detail}`
          );
        }
        expect(result.ok).toBe(true);
      }
    }
  });
});

describe('parseGameSnapshot 拒绝非法输入', () => {
  it('非对象输入被拒绝', () => {
    expectError(parseGameSnapshot('not-a-snapshot'), 'invalid_input');
    expectError(parseGameSnapshot(null), 'invalid_input');
    expectError(parseGameSnapshot([]), 'invalid_input');
  });

  it('缺少 schemaVersion 被拒绝', () => {
    const state = startPlaying(31);
    const withoutVersion: Record<string, unknown> = snapshotOf(state) as unknown as Record<string, unknown>;
    delete withoutVersion.schemaVersion;
    expectError(parseGameSnapshot(withoutVersion), 'missing_schema_version');
  });

  it('schemaVersion 类型非法被拒绝', () => {
    const state = startPlaying(37);
    expectError(parseGameSnapshot({ ...snapshotOf(state), schemaVersion: '1' }), 'invalid_schema_version');
    expectError(parseGameSnapshot({ ...snapshotOf(state), schemaVersion: -1 }), 'invalid_schema_version');
    expectError(parseGameSnapshot({ ...snapshotOf(state), schemaVersion: 1.5 }), 'invalid_schema_version');
  });

  it('缺少必填字段被拒绝', () => {
    const state = startPlaying(41);
    const missingPlayers: Record<string, unknown> = clone(snapshotOf(state)) as unknown as Record<string, unknown>;
    const inner = missingPlayers.state as Record<string, unknown>;
    delete inner.players;
    expectError(parseGameSnapshot(missingPlayers), 'missing_field');

    const missingRng: Record<string, unknown> = clone(snapshotOf(state)) as unknown as Record<string, unknown>;
    delete (missingRng.state as Record<string, unknown>).rngState;
    expectError(parseGameSnapshot(missingRng), 'missing_field');

    const missingHand: Record<string, unknown> = clone(snapshotOf(state)) as unknown as Record<string, unknown>;
    const players = (missingHand.state as Record<string, unknown>).players as Array<Record<string, unknown>>;
    delete (players[0] as Record<string, unknown>).hand;
    expectError(parseGameSnapshot(missingHand), 'missing_field');
  });

  it('包装层与状态内 gameId 不一致被拒绝', () => {
    const state = startPlaying(43);
    const snap = snapshotOf(state);
    expectError(parseGameSnapshot({ ...snap, gameId: 'game-mismatch' }), 'state_contradiction');
  });

  it('非法 phase 被拒绝', () => {
    const state = startPlaying(47);
    const snap = clone(snapshotOf(state)) as unknown as { state: Record<string, unknown> };
    snap.state.phase = 'paused';
    expectError(parseGameSnapshot(snap), 'invalid_phase');
  });

  it('未知字段被拒绝', () => {
    const state = startPlaying(53);
    const withExtraField: Record<string, unknown> = clone(snapshotOf(state)) as unknown as Record<string, unknown>;
    withExtraField.extra = 'should-not-pass';
    expectError(parseGameSnapshot(withExtraField), 'unknown_field');

    const innerExtra: Record<string, unknown> = clone(snapshotOf(state)) as unknown as Record<string, unknown>;
    (innerExtra.state as Record<string, unknown>).seed = 123;
    expectError(parseGameSnapshot(innerExtra), 'unknown_field');
  });

  it('非法字段类型被拒绝', () => {
    const state = startPlaying(59);
    const snap: Record<string, unknown> = clone(snapshotOf(state)) as unknown as Record<string, unknown>;
    const players = (snap.state as Record<string, unknown>).players as Array<Record<string, unknown>>;
    (players[0] as Record<string, unknown>).seat = '1';
    expectError(parseGameSnapshot(snap), 'invalid_type');

    const boolSnap: Record<string, unknown> = clone(snapshotOf(state)) as unknown as Record<string, unknown>;
    const boolPlayers = (boolSnap.state as Record<string, unknown>).players as Array<Record<string, unknown>>;
    (boolPlayers[0] as Record<string, unknown>).alive = 1;
    expectError(parseGameSnapshot(boolSnap), 'invalid_type');
  });

  it('座位重复被拒绝', () => {
    const state = startPlaying(61);
    const snap: Record<string, unknown> = clone(snapshotOf(state)) as unknown as Record<string, unknown>;
    const players = (snap.state as Record<string, unknown>).players as Array<Record<string, unknown>>;
    (players[1] as Record<string, unknown>).seat = (players[0] as Record<string, unknown>).seat;
    expectError(parseGameSnapshot(snap), 'duplicate_seat');
  });

  it('玩家 ID 重复被拒绝', () => {
    const state = startPlaying(67);
    const snap: Record<string, unknown> = clone(snapshotOf(state)) as unknown as Record<string, unknown>;
    const players = (snap.state as Record<string, unknown>).players as Array<Record<string, unknown>>;
    (players[1] as Record<string, unknown>).id = (players[0] as Record<string, unknown>).id;
    expectError(parseGameSnapshot(snap), 'duplicate_id');
  });

  it('卡牌 ID 重复被拒绝', () => {
    const state = startPlaying(71);
    const snap: Record<string, unknown> = clone(snapshotOf(state)) as unknown as Record<string, unknown>;
    const inner = snap.state as Record<string, unknown>;
    const players = inner.players as Array<Record<string, unknown>>;
    const handA = (players[0] as Record<string, unknown>).hand as Array<Record<string, unknown>>;
    const handB = (players[1] as Record<string, unknown>).hand as Array<Record<string, unknown>>;
    expect(handA.length).toBeGreaterThan(0);
    expect(handB.length).toBeGreaterThan(0);
    (handB[0] as Record<string, unknown>).id = (handA[0] as Record<string, unknown>).id;
    expectError(parseGameSnapshot(snap), 'duplicate_card_id');
  });

  it('卡牌不足 56 张被拒绝', () => {
    const state = startPlaying(73);
    const snap: Record<string, unknown> = clone(snapshotOf(state)) as unknown as Record<string, unknown>;
    const inner = snap.state as Record<string, unknown>;
    const players = inner.players as Array<Record<string, unknown>>;
    const hand = (players[0] as Record<string, unknown>).hand as Array<Record<string, unknown>>;
    expect(hand.length).toBeGreaterThan(0);
    hand.pop();
    expectError(parseGameSnapshot(snap), 'card_count_mismatch');
  });

  it('卡牌总量正确但类型分布错误被拒绝', () => {
    const state = startPlaying(79);
    const snap: Record<string, unknown> = clone(snapshotOf(state)) as unknown as Record<string, unknown>;
    const inner = snap.state as Record<string, unknown>;
    const players = inner.players as Array<Record<string, unknown>>;
    const hand = (players[0] as Record<string, unknown>).hand as Array<Record<string, unknown>>;
    const target = hand.find(card => card.type !== 'bomb');
    expect(target).toBeDefined();
    (target as Record<string, unknown>).type = 'bomb';
    expectError(parseGameSnapshot(snap), 'card_type_mismatch');
  });

  it('等待阶段持有卡牌被拒绝', () => {
    const engine = GameEngine.createRoom({ targetPlayerCount: 2, seed: 83 });
    engine.apply({ type: 'JOIN_ROOM', name: '乙', isBot: true });
    const snap = snapshotOf(engine.snapshot());
    const modified: Record<string, unknown> = clone(snap) as unknown as Record<string, unknown>;
    const players = (modified.state as Record<string, unknown>).players as Array<Record<string, unknown>>;
    (players[0] as Record<string, unknown>).hand = [{ id: 'defuse-1', type: 'defuse' }];
    expectError(parseGameSnapshot(modified), 'card_count_mismatch');
  });

  it('pending 与 phase 不匹配被拒绝', () => {
    const state = startPlaying(89);
    const snapWithPending: Record<string, unknown> = clone(snapshotOf(state)) as unknown as Record<string, unknown>;
    const inner = snapWithPending.state as Record<string, unknown>;
    inner.pending = {
      id: 'pending-x',
      kind: 'favor',
      sourcePlayerId: (inner.players as Array<Record<string, unknown>>)[0]?.id,
      targetPlayerId: (inner.players as Array<Record<string, unknown>>)[1]?.id,
      playedCards: [],
      awaiting: 'counter',
      counterQueue: [],
      counterStack: [],
    };
    expectError(parseGameSnapshot(snapWithPending), 'invalid_pending');
  });

  it('已结束对局带 pending 被拒绝', () => {
    const outcome = runFullSimulation({ playerCount: 2, seed: 97 });
    const snap: Record<string, unknown> = clone(snapshotOf(outcome.state)) as unknown as Record<string, unknown>;
    const inner = snap.state as Record<string, unknown>;
    const players = inner.players as Array<Record<string, unknown>>;
    inner.pending = {
      id: 'pending-y',
      kind: 'favor',
      sourcePlayerId: (players[0] as Record<string, unknown>).id,
      targetPlayerId: (players[1] as Record<string, unknown>).id,
      playedCards: [],
      awaiting: 'counter',
      counterQueue: [(players[0] as Record<string, unknown>).id],
      counterStack: [],
    };
    expectError(parseGameSnapshot(snap), 'invalid_pending');
  });

  it('进行中缺失当前玩家被拒绝', () => {
    const state = startPlaying(101);
    const snap: Record<string, unknown> = clone(snapshotOf(state)) as unknown as Record<string, unknown>;
    (snap.state as Record<string, unknown>).currentPlayerId = null;
    expectError(parseGameSnapshot(snap), 'state_contradiction');
  });

  it('未知版本被拒绝', () => {
    const state = startPlaying(103);
    const snap = snapshotOf(state) as unknown as Record<string, unknown>;
    expectError(parseGameSnapshot({ ...snap, schemaVersion: 99 }), 'unsupported_schema_version');
  });

  it('低于当前版本但无登记迁移被拒绝', () => {
    const state = startPlaying(107);
    const snap = snapshotOf(state) as unknown as Record<string, unknown>;
    expectError(parseGameSnapshot({ ...snap, schemaVersion: 0 }), 'migration_missing');
  });

  it('缺少版本 0 到 1 的迁移时明确拒绝而不猜测', () => {
    const state = startPlaying(113);
    const snap = snapshotOf(state) as unknown as Record<string, unknown>;
    const legacy = { ...snap, schemaVersion: 0 };
    expectError(parseGameSnapshot(legacy, { migrations: [] }), 'migration_missing');
  });
});

describe('parseGameSnapshot 不修改输入', () => {
  it('合法快照解析前后输入保持深度相等', () => {
    const state = startPlaying(127);
    const snap = snapshotOf(state);
    const before = JSON.stringify(snap);
    const result = parseGameSnapshot(snap);
    expect(result.ok).toBe(true);
    expect(JSON.stringify(snap)).toBe(before);
    if (!result.ok) throw new Error('不应失败');
    expect(result.value).not.toBe(snap);
    expect(result.value.state).not.toBe(snap.state);
  });

  it('非法快照解析失败时输入同样保持不变', () => {
    const state = startPlaying(131);
    const snap: Record<string, unknown> = clone(snapshotOf(state)) as unknown as Record<string, unknown>;
    (snap.state as Record<string, unknown>).phase = 'paused';
    const before = JSON.stringify(snap);
    expectError(parseGameSnapshot(snap), 'invalid_phase');
    expect(JSON.stringify(snap)).toBe(before);
  });
});
