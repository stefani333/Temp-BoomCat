import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  SNAPSHOT_SCHEMA_VERSION,
  getGameView,
  parseGameSnapshot,
  type GameSnapshot,
  type ReadonlyGameState,
} from '../index';

function playingEngine(seed = 401, playerCount: 2 | 3 | 4 | 5 = 4): GameEngine {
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
  engine.apply({ type: 'START_GAME', playerId: 'p1' });
  return engine;
}

function snapshotPayload(state: ReadonlyGameState): GameSnapshot {
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    gameId: state.gameId,
    roomId: state.roomId,
    state,
  };
}

function clonePayload(engine: GameEngine): Record<string, unknown> {
  return JSON.parse(JSON.stringify(snapshotPayload(engine.snapshot()))) as Record<string, unknown>;
}

describe('E-02 状态封装', () => {
  it('编译层面与运行层面都无法直接访问引擎状态字段', () => {
    const engine = playingEngine();
    // @ts-expect-error 引擎状态为私有，外部不可读取
    const leaked = engine.state;
    expect(leaked).toBeUndefined();
    expect(Object.keys(engine as unknown as object)).not.toContain('state');
  });

  it('编译层面禁止写入只读快照', () => {
    const engine = playingEngine(403);
    const snapshot = engine.snapshot();
    // @ts-expect-error 快照为只读类型，编译期禁止写入
    snapshot.phase = 'finished';
    // @ts-expect-error 快照数组为只读类型，编译期禁止写入
    snapshot.players.push(snapshot.players[0]!);
    expect(engine.snapshot().phase).toBe('playing');
  });

  it('snapshot 返回独立对象，不是引擎内部状态引用', () => {
    const engine = playingEngine(409);
    const first = engine.snapshot();
    const second = engine.snapshot();
    expect(first).not.toBe(second);
    expect(first.players).not.toBe(second.players);
    expect(first.players[0]?.hand).not.toBe(second.players[0]?.hand);
  });

  it('修改快照的嵌套对象不影响引擎', () => {
    const engine = playingEngine(419);
    const before = engine.snapshot();
    const snapshot = engine.snapshot() as unknown as {
      phase: string;
      players: Array<{ name: string; seat: number; ready: boolean }>;
    };
    snapshot.phase = 'finished';
    snapshot.players[0]!.name = '被篡改';
    snapshot.players[0]!.seat = 99;
    snapshot.players[0]!.ready = false;
    const after = engine.snapshot();
    expect(after.phase).toBe(before.phase);
    expect(after.players[0]!.name).toBe(before.players[0]!.name);
    expect(after.players[0]!.seat).toBe(before.players[0]!.seat);
    expect(after.players[0]!.ready).toBe(before.players[0]!.ready);
  });

  it('修改快照的嵌套数组不影响引擎', () => {
    const engine = playingEngine(421);
    const before = engine.snapshot();
    const snapshot = engine.snapshot() as unknown as {
      drawPile: unknown[];
      discardPile: unknown[];
      players: Array<{ hand: unknown[] }>;
      eventLog: unknown[];
      processedActions: unknown[];
    };
    const drawBefore = before.drawPile.length;
    const discardBefore = before.discardPile.length;
    const handBefore = before.players[0]!.hand.length;
    const logBefore = before.eventLog.length;
    snapshot.drawPile.length = 0;
    snapshot.discardPile.push({ id: 'x', type: 'bomb' });
    snapshot.players[0]!.hand.length = 0;
    snapshot.eventLog.length = 0;
    snapshot.processedActions.push({ actionId: 'fake', playerId: 'p1', result: { ok: true } });
    const after = engine.snapshot();
    expect(after.drawPile).toHaveLength(drawBefore);
    expect(after.discardPile).toHaveLength(discardBefore);
    expect(after.players[0]!.hand).toHaveLength(handBefore);
    expect(after.eventLog).toHaveLength(logBefore);
    expect(after.processedActions).toHaveLength(0);
  });

  it('连续读取快照不产生额外状态变化', () => {
    const engine = playingEngine(431);
    const first = engine.snapshot();
    engine.snapshot();
    engine.snapshot();
    const last = engine.snapshot();
    expect(last).toEqual(first);
    expect(last.stepCount).toBe(first.stepCount);
    expect(last.eventLog).toHaveLength(first.eventLog.length);
    expect(last.rngState).toBe(first.rngState);
  });

  it('快照可序列化往返且不改变引擎', () => {
    const engine = playingEngine(433);
    const before = engine.snapshot();
    const parsed = JSON.parse(JSON.stringify(snapshotPayload(engine.snapshot()))) as GameSnapshot;
    expect(parsed.schemaVersion).toBe(SNAPSHOT_SCHEMA_VERSION);
    expect(parsed.state.players).toHaveLength(before.players.length);
    expect(engine.snapshot()).toEqual(before);
  });
});

describe('E-08 安全恢复', () => {
  it('合法快照可恢复且状态与来源一致', () => {
    const engine = playingEngine(439);
    const restored = GameEngine.restore(clonePayload(engine));
    expect(restored.snapshot()).toEqual(engine.snapshot());
  });

  it('等待阶段快照可恢复', () => {
    const engine = GameEngine.createRoom({ targetPlayerCount: 2, seed: 443 });
    engine.apply({ type: 'JOIN_ROOM', name: '乙', isBot: true });
    const restored = GameEngine.restore(clonePayload(engine));
    expect(restored.snapshot().phase).toBe('lobby');
  });

  it('篡改字段类型的快照恢复失败', () => {
    const engine = playingEngine(449);
    const payload = clonePayload(engine);
    const players = (payload.state as Record<string, unknown>).players as Array<Record<string, unknown>>;
    (players[0] as Record<string, unknown>).alive = 'yes';
    expect(() => GameEngine.restore(payload)).toThrowError(/invalid_type/);
  });

  it('缺少玩家的快照恢复失败', () => {
    const engine = playingEngine(457);
    const payload = clonePayload(engine);
    const players = (payload.state as Record<string, unknown>).players as Array<Record<string, unknown>>;
    players.splice(1, 1);
    expect(() => GameEngine.restore(payload)).toThrowError();
  });

  it('座位重复的快照恢复失败', () => {
    const engine = playingEngine(461);
    const payload = clonePayload(engine);
    const players = (payload.state as Record<string, unknown>).players as Array<Record<string, unknown>>;
    (players[1] as Record<string, unknown>).seat = (players[0] as Record<string, unknown>).seat;
    expect(() => GameEngine.restore(payload)).toThrowError(/duplicate_seat/);
  });

  it('非法 phase 的快照恢复失败', () => {
    const engine = playingEngine(463);
    const payload = clonePayload(engine);
    (payload.state as Record<string, unknown>).phase = 'paused';
    expect(() => GameEngine.restore(payload)).toThrowError(/invalid_phase/);
  });

  it('pending 与 phase 不匹配的快照恢复失败', () => {
    const engine = playingEngine(467);
    const payload = clonePayload(engine);
    const state = payload.state as Record<string, unknown>;
    const players = state.players as Array<Record<string, unknown>>;
    state.phase = 'finished';
    state.pending = {
      id: 'pending-restore',
      kind: 'favor',
      sourcePlayerId: (players[0] as Record<string, unknown>).id,
      targetPlayerId: (players[1] as Record<string, unknown>).id,
      playedCards: [],
      awaiting: 'counter',
      counterQueue: [(players[0] as Record<string, unknown>).id],
      counterStack: [],
    };
    expect(() => GameEngine.restore(payload)).toThrowError(/invalid_pending/);
  });

  it('未知版本的快照恢复失败', () => {
    const engine = playingEngine(479);
    const payload = { ...clonePayload(engine), schemaVersion: 42 };
    expect(() => GameEngine.restore(payload)).toThrowError(/unsupported_schema_version/);
  });

  it('缺少 schemaVersion 的快照恢复失败', () => {
    const engine = playingEngine(481);
    const payload = clonePayload(engine);
    delete payload.schemaVersion;
    expect(() => GameEngine.restore(payload)).toThrowError(/missing_schema_version/);
  });

  it('非对象输入恢复失败', () => {
    expect(() => GameEngine.restore('not-a-snapshot')).toThrowError(/invalid_input/);
    expect(() => GameEngine.restore(null)).toThrowError(/invalid_input/);
    expect(() => GameEngine.restore([])).toThrowError(/invalid_input/);
  });

  it('恢复入口确实经过 parseGameSnapshot：错误码与字段路径完全一致', () => {
    const engine = playingEngine(487);
    const payload = clonePayload(engine);
    const players = (payload.state as Record<string, unknown>).players as Array<Record<string, unknown>>;
    (players[1] as Record<string, unknown>).seat = (players[0] as Record<string, unknown>).seat;

    const parsed = parseGameSnapshot(payload);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) throw new Error('不应通过');

    let thrown: unknown;
    try {
      GameEngine.restore(payload);
    } catch (err) {
      thrown = err;
    }
    const error = thrown as { code?: string; path?: string; detail?: string };
    expect(error.code).toBe(parsed.error.code);
    expect(error.path).toBe(parsed.error.path);
    expect(error.detail).toBe(parsed.error.detail);
  });

  it('恢复入口经过迁移阶段：低版本且无登记迁移时报 migration_missing', () => {
    const engine = playingEngine(491);
    const legacy = { ...clonePayload(engine), schemaVersion: 0 };

    // migration_missing 只可能由解析器的迁移阶段产生，可证明 restore 复用了该校验链路。
    let thrown: unknown;
    try {
      GameEngine.restore(legacy);
    } catch (err) {
      thrown = err;
    }
    expect((thrown as { code?: string }).code).toBe('migration_missing');

    const parsed = parseGameSnapshot(legacy);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) throw new Error('不应通过');
    expect(parsed.error.code).toBe('migration_missing');
  });

  it('恢复后的快照再次完整校验通过', () => {
    const engine = playingEngine(499);
    const restored = GameEngine.restore(clonePayload(engine));
    const reparsed = parseGameSnapshot(snapshotPayload(restored.snapshot()));
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) throw new Error('恢复后的快照应通过校验');
    expect(reparsed.value.state).toEqual(restored.snapshot());
  });
});

describe('E-08 恢复后的行为一致性', () => {
  it('恢复后继续执行合法动作，结果与不中断的原始引擎一致', () => {
    const original = playingEngine(503);
    const restored = GameEngine.restore(clonePayload(original));

    const currentId = original.snapshot().currentPlayerId as string;
    const action = { type: 'DRAW_CARD', playerId: currentId } as const;

    const originalResult = original.apply(action, 'compare-1');
    const restoredResult = restored.apply(action, 'compare-1');
    expect(restoredResult).toEqual(originalResult);
    expect(restored.snapshot()).toEqual(original.snapshot());
  });

  it('恢复后连续多步动作与原始引擎逐步一致', () => {
    const original = playingEngine(509);
    const restored = GameEngine.restore(clonePayload(original));

    let applied = 0;
    for (let step = 0; step < 12; step += 1) {
      // 两侧各自推进一次模拟玩家决策，随机源保持在同一起点，动作必须一致。
      const firstPlan = original.planBotStep();
      const secondPlan = restored.planBotStep();
      expect(secondPlan?.action ?? null).toEqual(firstPlan?.action ?? null);
      if (!firstPlan) break;
      const originalResult = original.apply(firstPlan.action, `step-${step}`);
      const restoredResult = restored.apply(firstPlan.action, `step-${step}`);
      expect(restoredResult.ok).toBe(originalResult.ok);
      expect(restored.snapshot()).toEqual(original.snapshot());
      applied += 1;
    }
    expect(applied).toBeGreaterThan(0);
    expect(restored.snapshot().phase).toBe(original.snapshot().phase);
  });

  it('恢复失败不产生半初始化实例，且不修改输入', () => {
    const engine = playingEngine(521);
    const payload = clonePayload(engine);
    (payload.state as Record<string, unknown>).phase = 'unknown';
    const frozenInput = JSON.stringify(payload);

    expect(() => GameEngine.restore(payload)).toThrowError();
    expect(JSON.stringify(payload)).toBe(frozenInput);
  });

  it('恢复得到的引擎可继续生成对局视图', () => {
    const engine = playingEngine(523);
    const restored = GameEngine.restore(clonePayload(engine));
    const viewerId = restored.snapshot().players[0]!.id;
    const view = getGameView(restored, viewerId);
    expect(view.players).toHaveLength(restored.snapshot().players.length);
    expect(view.phase).toBe('playing');
    expect(view.myHand.length).toBeGreaterThan(0);
  });

  it('恢复不共享来源状态：双方各自推进互不影响', () => {
    const original = playingEngine(541);
    const restored = GameEngine.restore(clonePayload(original));
    const originalBefore = original.snapshot();

    const currentId = restored.snapshot().currentPlayerId as string;
    restored.apply({ type: 'DRAW_CARD', playerId: currentId }, 'isolate-1');

    expect(original.snapshot()).toEqual(originalBefore);
    expect(restored.snapshot()).not.toEqual(originalBefore);
  });
});
