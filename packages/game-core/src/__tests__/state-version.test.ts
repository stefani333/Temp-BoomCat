import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  SNAPSHOT_SCHEMA_VERSION,
  getGameView,
  parseGameSnapshot,
  type GameSnapshot,
} from '../index';
import { stateOf } from './helpers';

function lobbyEngine(seed = 801): GameEngine {
  return GameEngine.createRoom({ targetPlayerCount: 3, seed, hostName: '我' });
}

function playingEngine(seed = 803): GameEngine {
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

function snapshotPayload(engine: GameEngine): GameSnapshot {
  const state = engine.snapshot();
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    gameId: state.gameId,
    roomId: state.roomId,
    state,
  };
}

describe('E-05 stateVersion 规则', () => {
  it('新局 stateVersion 为 0', () => {
    const engine = lobbyEngine();
    expect(engine.snapshot().stateVersion).toBe(0);
  });

  it('成功动作使版本加 1，连续成功严格单调递增', () => {
    const engine = lobbyEngine(807);
    expect(engine.apply({ type: 'JOIN_ROOM', isBot: true, name: '乙' }).ok).toBe(true);
    expect(engine.snapshot().stateVersion).toBe(1);
    expect(engine.apply({ type: 'JOIN_ROOM', isBot: true, name: '丙' }).ok).toBe(true);
    expect(engine.snapshot().stateVersion).toBe(2);
    expect(engine.apply({ type: 'SET_READY', playerId: 'p1', ready: true }).ok).toBe(true);
    expect(engine.snapshot().stateVersion).toBe(3);

    const versions = [1, 2, 3];
    expect(versions).toEqual([...versions].sort((a, b) => a - b));
  });

  it('对外可见状态无变化的成功动作同样加 1', () => {
    const engine = lobbyEngine(811);
    engine.apply({ type: 'JOIN_ROOM', isBot: true, name: '乙' });
    engine.apply({ type: 'SET_START_PLAYER', playerId: 'p1', startPlayerId: 'p2' });
    const before = engine.snapshot().stateVersion;
    // 重复指定同一名起始玩家：成功接受，事件日志追加，版本必须增加。
    const result = engine.apply({ type: 'SET_START_PLAYER', playerId: 'p1', startPlayerId: 'p2' });
    expect(result.ok).toBe(true);
    expect(engine.snapshot().stateVersion).toBe(before + 1);
  });

  it('失败动作不增加版本', () => {
    const engine = playingEngine(813);
    const before = engine.snapshot().stateVersion;
    const result = engine.apply({ type: 'DRAW_CARD', playerId: 'p2' });
    expect(result.ok).toBe(false);
    expect(engine.snapshot().stateVersion).toBe(before);
    const second = engine.apply({ type: 'PLAY_CARD', playerId: 'p1', cardIds: ['not-in-hand'] });
    expect(second.ok).toBe(false);
    expect(engine.snapshot().stateVersion).toBe(before);
  });

  it('重复请求不增加版本', () => {
    const engine = playingEngine(817);
    const state = stateOf(engine);
    state.drawPile = [
      { id: 'skip-a', type: 'skip' },
      ...state.drawPile,
    ];
    const currentId = state.currentPlayerId as string;
    const before = engine.snapshot().stateVersion;
    expect(engine.apply({ type: 'DRAW_CARD', playerId: currentId }, 'version-1').ok).toBe(true);
    const afterFirst = engine.snapshot().stateVersion;
    expect(afterFirst).toBe(before + 1);
    expect(engine.apply({ type: 'DRAW_CARD', playerId: currentId }, 'version-1').ok).toBe(true);
    expect(engine.snapshot().stateVersion).toBe(afterFirst);
  });

  it('版本与步数语义分离：stepCount 与 stateVersion 都只统计成功动作', () => {
    const engine = playingEngine(819);
    const state = stateOf(engine);
    const currentId = state.currentPlayerId as string;
    const versionBefore = engine.snapshot().stateVersion;
    const stepBefore = engine.snapshot().stepCount;

    expect(engine.apply({ type: 'DRAW_CARD', playerId: 'p2' }).ok).toBe(false);
    expect(engine.apply({ type: 'DRAW_CARD', playerId: currentId }).ok).toBe(true);

    expect(engine.snapshot().stateVersion).toBe(versionBefore + 1);
    expect(engine.snapshot().stepCount).toBe(stepBefore + 1);
    expect(engine.snapshot().stateVersion).toBe(engine.snapshot().stepCount);
  });

  it('快照保存版本，恢复后版本一致且继续递增不重置', () => {
    const engine = playingEngine(821);
    const versionBefore = engine.snapshot().stateVersion;
    expect(versionBefore).toBeGreaterThan(0);

    const restored = GameEngine.restore(snapshotPayload(engine));
    expect(restored.snapshot().stateVersion).toBe(versionBefore);

    const currentId = restored.snapshot().currentPlayerId as string;
    const result = restored.apply({ type: 'DRAW_CARD', playerId: currentId }, 'restore-version-1');
    expect(result.ok).toBe(true);
    expect(restored.snapshot().stateVersion).toBe(versionBefore + 1);
  });

  it('恢复后连续行动的版本与不中断引擎一致', () => {
    const original = playingEngine(823);
    const restored = GameEngine.restore(snapshotPayload(original));
    const currentId = original.snapshot().currentPlayerId as string;

    original.apply({ type: 'DRAW_CARD', playerId: currentId }, 'compare-version');
    restored.apply({ type: 'DRAW_CARD', playerId: currentId }, 'compare-version');
    expect(restored.snapshot().stateVersion).toBe(original.snapshot().stateVersion);
  });

  it('对局视图携带与引擎一致的版本', () => {
    const engine = playingEngine(827);
    const viewerId = engine.snapshot().players[0]!.id;
    expect(getGameView(engine, viewerId).stateVersion).toBe(engine.snapshot().stateVersion);

    const currentId = engine.snapshot().currentPlayerId as string;
    engine.apply({ type: 'DRAW_CARD', playerId: currentId });
    expect(getGameView(engine, viewerId).stateVersion).toBe(engine.snapshot().stateVersion);
  });

  it('快照校验接受合法版本并拒绝非法版本', () => {
    const engine = playingEngine(829);
    const payload = snapshotPayload(engine);
    expect(parseGameSnapshot(payload).ok).toBe(true);

    const negative = structuredClone(payload) as unknown as { state: Record<string, unknown> };
    negative.state.stateVersion = -1;
    const negativeResult = parseGameSnapshot(negative);
    expect(negativeResult.ok).toBe(false);
    if (negativeResult.ok) throw new Error('不应通过');
    expect(negativeResult.error.code).toBe('invalid_type');

    const ahead = structuredClone(payload) as unknown as { state: Record<string, unknown> };
    ahead.state.stateVersion = (ahead.state.stepCount as number) + 1;
    const aheadResult = parseGameSnapshot(ahead);
    expect(aheadResult.ok).toBe(false);
    if (aheadResult.ok) throw new Error('不应通过');
    expect(aheadResult.error.code).toBe('state_contradiction');

    const missing = structuredClone(payload) as unknown as { state: Record<string, unknown> };
    delete missing.state.stateVersion;
    const missingResult = parseGameSnapshot(missing);
    expect(missingResult.ok).toBe(false);
    if (missingResult.ok) throw new Error('不应通过');
    expect(missingResult.error.code).toBe('missing_field');
  });
});
