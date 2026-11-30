import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GameEngine,
  MAX_SEED,
  SNAPSHOT_SCHEMA_VERSION,
  getGameView,
  nextBotStep,
  parseGameSnapshot,
  runFullSimulation,
  type GameSnapshot,
} from '../index';
import { createRngState } from '../rng';
import { stateOf } from './helpers';

function buildGame(seed: number, playerCount: 2 | 3 | 4 | 5 = 3, hostIsBot = true): GameEngine {
  const engine = GameEngine.createRoom({
    targetPlayerCount: playerCount,
    seed,
    hostName: '甲',
    hostIsBot,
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

function snapshotPayload(engine: GameEngine): GameSnapshot {
  const state = engine.snapshot();
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    gameId: state.gameId,
    roomId: state.roomId,
    state,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('E-06 权威种子', () => {
  it('缺少 seed 时拒绝创建，不静默使用随机数', () => {
    const create = GameEngine.createRoom as unknown as (options: Record<string, unknown>) => GameEngine;
    expect(() => create({ targetPlayerCount: 2 })).toThrowError(RangeError);
  });

  it('非整数、越界与非数字 seed 全部拒绝', () => {
    const create = GameEngine.createRoom as unknown as (options: Record<string, unknown>) => GameEngine;
    const invalid = [1.5, -1, MAX_SEED + 1, Number.NaN, Number.POSITIVE_INFINITY, '1', null];
    for (const seed of invalid) {
      expect(() => create({ targetPlayerCount: 2, seed }), `seed=${String(seed)}`).toThrowError(RangeError);
    }
  });

  it('边界值 0 与 0xffffffff 合法', () => {
    expect(GameEngine.createRoom({ targetPlayerCount: 2, seed: 0 }).snapshot().rngState).toBe(createRngState(0));
    expect(GameEngine.createRoom({ targetPlayerCount: 2, seed: MAX_SEED }).snapshot().rngState).toBe(createRngState(MAX_SEED));
  });

  it('相同 seed 与相同初始参数得到相同初始状态', () => {
    const options = { targetPlayerCount: 4 as const, seed: 12345, hostName: '甲' };
    const first = GameEngine.createRoom(options).snapshot();
    const second = GameEngine.createRoom(options).snapshot();
    expect(second).toEqual(first);
  });

  it('不同 seed 初始化不同的权威随机序列', () => {
    const first = GameEngine.createRoom({ targetPlayerCount: 2, seed: 1 }).snapshot();
    const second = GameEngine.createRoom({ targetPlayerCount: 2, seed: 2 }).snapshot();
    expect(first.rngState).not.toBe(second.rngState);
    expect(first.gameId).not.toBe(second.gameId);
  });

  it('game-core 创建对局不调用 Math.random 生成权威种子', () => {
    const spy = vi.spyOn(Math, 'random');
    GameEngine.createRoom({ targetPlayerCount: 3, seed: 2026 });
    expect(spy).not.toHaveBeenCalled();
  });

  it('gameId 不直接编码原始种子', () => {
    const seed = 0x1a2b3c;
    const snapshot = GameEngine.createRoom({ targetPlayerCount: 2, seed }).snapshot();
    expect(snapshot.gameId).not.toContain(seed.toString(16));
  });
});

describe('E-06 AI 随机隔离', () => {
  it('AI 决策前后权威随机状态完全一致', () => {
    const engine = buildGame(3001, 3);
    const before = engine.snapshot();
    const step = engine.planBotStep();
    expect(step).not.toBeNull();
    const after = engine.snapshot();
    expect(after.rngState).toBe(before.rngState);
    expect(after.stateVersion).toBe(before.stateVersion);
    expect(after.stepCount).toBe(before.stepCount);
    expect(after.eventLog).toEqual(before.eventLog);
  });

  it('连续多次 AI 决策不推进权威随机流', () => {
    const engine = buildGame(3007, 4);
    const before = engine.snapshot().rngState;
    for (let index = 0; index < 8; index += 1) {
      engine.planBotStep();
      expect(engine.snapshot().rngState).toBe(before);
    }
  });

  it('执行与不执行 AI 决策后，相同权威随机输入得到相同结果', () => {
    const withPlanning = buildGame(3011, 3);
    const withoutPlanning = buildGame(3011, 3);
    for (let index = 0; index < 6; index += 1) withPlanning.planBotStep();

    const currentId = withPlanning.snapshot().currentPlayerId as string;
    expect(withPlanning.snapshot()).toEqual(withoutPlanning.snapshot());

    const first = withPlanning.apply({ type: 'DRAW_CARD', playerId: currentId }, 'iso-1');
    const second = withoutPlanning.apply({ type: 'DRAW_CARD', playerId: currentId }, 'iso-1');
    expect(first).toEqual(second);
    expect(withPlanning.snapshot()).toEqual(withoutPlanning.snapshot());
  });

  it('bot 独立随机流可确定性复现，连续调用序列一致', () => {
    const first = buildGame(3019, 3);
    const second = buildGame(3019, 3);
    for (let index = 0; index < 5; index += 1) {
      const left = first.planBotStep();
      const right = second.planBotStep();
      expect(left).toEqual(right);
    }
  });

  it('bot 随机流与权威随机流互不污染', () => {
    const engine = buildGame(3023, 3);
    const state = stateOf(engine);
    const authoritative = state.rngState;

    const botRng = { rngState: 0x51ed270b };
    const step = nextBotStep(state, botRng);
    expect(step).not.toBeNull();
    expect(state.rngState).toBe(authoritative);
    expect(botRng.rngState).not.toBe(0x51ed270b);

    const secondBotRng = { rngState: 0x51ed270b };
    nextBotStep(state, secondBotRng);
    expect(secondBotRng.rngState).toBe(botRng.rngState);
  });

  it('恢复对局后 bot 随机流由 gameId 确定性重建', () => {
    const engine = buildGame(3029, 3);
    const restoredA = GameEngine.restore(snapshotPayload(engine));
    const restoredB = GameEngine.restore(snapshotPayload(engine));
    expect(restoredA.planBotStep()).toEqual(restoredB.planBotStep());
    expect(restoredA.planBotStep()).toEqual(restoredB.planBotStep());
  });
});

describe('E-06 公开信息不含随机细节', () => {
  it('GameView 不包含 seed 与 rngState', () => {
    const seed = 0x2f2f2f;
    const engine = buildGame(seed, 3);
    const view = getGameView(engine, 'p1') as unknown as Record<string, unknown>;
    expect('rngState' in view).toBe(false);
    expect('seed' in view).toBe(false);
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain(seed.toString(16));
  });

  it('公开事件不含种子与抽牌堆顺序', () => {
    const seed = 0x3a3a3a;
    const engine = buildGame(seed, 3);
    for (let index = 0; index < 6; index += 1) {
      const step = engine.planBotStep();
      if (!step) break;
      engine.apply(step.action);
    }
    const state = engine.snapshot();
    const messages = state.eventLog.map((event) => event.message).join('\n');
    expect(messages).not.toContain(seed.toString(16));
    const pileOrder = state.drawPile.map((card) => card.id).join(',');
    expect(pileOrder.length).toBeGreaterThan(0);
    expect(messages).not.toContain(pileOrder);
    const view = getGameView(engine, 'p1') as unknown as Record<string, unknown>;
    expect('drawPile' in view).toBe(false);
  });
});

describe('E-06 单机兼容与旧存档', () => {
  it('保存后恢复可以继续由 AI 打完一局', () => {
    const engine = buildGame(4001, 3);
    const restored = GameEngine.restore(snapshotPayload(engine));
    let steps = 0;
    while (restored.snapshot().phase === 'playing' && steps < 800) {
      const step = restored.planBotStep();
      if (!step) break;
      const result = restored.apply(step.action);
      expect(result.ok).toBe(true);
      steps += 1;
    }
    const state = restored.snapshot();
    expect(['playing', 'finished']).toContain(state.phase);
    if (state.phase === 'finished') {
      expect(state.players.filter((player) => player.alive)).toHaveLength(1);
    }
    expect(state.drawPile.length + state.discardPile.length + state.removedPile.length
      + state.players.reduce((sum, player) => sum + player.hand.length, 0)
      + (state.pending?.playedCards.length ?? 0) + (state.pending?.seenCards?.length ?? 0)).toBe(56);
  });

  it('版本 2 与版本 3 快照都能恢复并继续 AI 决策', () => {
    const engine = buildGame(4007, 3);
    const v3 = snapshotPayload(engine);
    const restoredV3 = GameEngine.restore(v3);
    expect(restoredV3.planBotStep()).not.toBeUndefined();

    const v2 = structuredClone(v3) as unknown as Record<string, unknown>;
    v2.schemaVersion = 2;
    const parsedV2 = parseGameSnapshot(v2);
    expect(parsedV2.ok).toBe(true);
    if (!parsedV2.ok) throw new Error('版本 2 快照应迁移成功');
    const restoredV2 = GameEngine.restore(parsedV2.value);
    expect(restoredV2.planBotStep()).not.toBeUndefined();
    expect(restoredV2.planBotStep()).toEqual(restoredV2.planBotStep());
  });

  it('非法存档恢复失败且不修改原始输入', () => {
    const engine = buildGame(4013, 2);
    const payload = snapshotPayload(engine) as unknown as Record<string, unknown>;
    const state = payload.state as Record<string, unknown>;
    state.phase = 'paused';
    const before = JSON.stringify(payload);
    expect(() => GameEngine.restore(payload)).toThrowError(/invalid_phase/);
    expect(JSON.stringify(payload)).toBe(before);
  });

  it('演示与回归共用的整局模拟在隔离随机流下仍可复现', () => {
    const first = runFullSimulation({ playerCount: 4, seed: 5150 });
    const second = runFullSimulation({ playerCount: 4, seed: 5150 });
    expect(second.finished).toBe(first.finished);
    expect(second.steps).toBe(first.steps);
    expect(second.winnerName).toBe(first.winnerName);
  });
});
