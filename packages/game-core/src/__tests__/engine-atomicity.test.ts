import { describe, expect, it } from 'vitest';
import { GameEngine, type Card, type CardType, type CatName, type GameState } from '../index';
import { stateOf } from './helpers';

let cardSeq = 0;

function makeCard(type: CardType, cat?: CatName): Card {
  cardSeq += 1;
  return { id: `atomic-${cardSeq}`, type, ...(cat ? { cat } : {}) };
}

function startGame(seed: number, playerCount: 2 | 3 | 4 | 5 = 3): GameEngine {
  const engine = GameEngine.createRoom({
    targetPlayerCount: playerCount,
    seed,
    hostName: '测试玩家',
    hostIsBot: false,
  });
  for (let seat = 2; seat <= playerCount; seat += 1) {
    engine.apply({ type: 'JOIN_ROOM', isBot: true, name: `模拟玩家${seat}` });
  }
  for (const player of engine.snapshot().players) {
    engine.apply({ type: 'SET_READY', playerId: player.id, ready: true });
  }
  engine.apply({ type: 'SET_START_PLAYER', playerId: 'p1', startPlayerId: 'p1' });
  const started = engine.apply({ type: 'START_GAME', playerId: 'p1' });
  expect(started.ok).toBe(true);
  return engine;
}

function stripType(state: GameState, type: CardType): void {
  for (const player of state.players) {
    player.hand = player.hand.filter((card) => card.type !== type);
  }
}

/** 断言失败动作没有留下任何状态副作用。 */
function expectNoSideEffect(engine: GameEngine, action: Parameters<GameEngine['apply']>[0]): void {
  const before = engine.snapshot();
  const result = engine.apply(action);
  const after = engine.snapshot();

  expect(result.ok).toBe(false);
  expect(after).toEqual(before);
  expect(after.stepCount).toBe(before.stepCount);
  expect(after.stateVersion).toBe(before.stateVersion);
  expect(after.rngState).toBe(before.rngState);
  expect(after.eventLog).toHaveLength(before.eventLog.length);
  expect(after.pending).toEqual(before.pending);
  expect(after.processedActions).toHaveLength(before.processedActions.length);
  expect(after.players.map((player) => player.hand.length)).toEqual(
    before.players.map((player) => player.hand.length)
  );
  expect(after.drawPile).toHaveLength(before.drawPile.length);
  expect(after.discardPile).toHaveLength(before.discardPile.length);
  expect(after.removedPile).toHaveLength(before.removedPile.length);
}

describe('E-03 失败动作零副作用：全部分支', () => {
  it('加入房间：对局开始后拒绝且不改变状态', () => {
    const engine = startGame(601);
    expectNoSideEffect(engine, { type: 'JOIN_ROOM', name: '迟到的玩家', isBot: true });
  });

  it('准备：玩家不存在时拒绝且不改变状态', () => {
    const engine = startGame(603);
    expectNoSideEffect(engine, { type: 'SET_READY', playerId: 'ghost', ready: true });
  });

  it('指定起始玩家：非房主拒绝且不改变状态', () => {
    const engine = GameEngine.createRoom({ targetPlayerCount: 3, seed: 605 });
    engine.apply({ type: 'JOIN_ROOM', isBot: true, name: '乙' });
    expectNoSideEffect(engine, { type: 'SET_START_PLAYER', playerId: 'p2', startPlayerId: 'p2' });
  });

  it('开始游戏：人数不足时拒绝且不改变状态', () => {
    const engine = GameEngine.createRoom({ targetPlayerCount: 3, seed: 607 });
    engine.apply({ type: 'JOIN_ROOM', isBot: true, name: '乙' });
    expectNoSideEffect(engine, { type: 'START_GAME', playerId: 'p1' });
  });

  it('出牌：非当前玩家拒绝且不改变状态', () => {
    const engine = startGame(609);
    const state = stateOf(engine);
    const notCurrent = state.players.find((player) => player.id !== state.currentPlayerId)!;
    const card = makeCard('skip');
    notCurrent.hand.push(card);
    expectNoSideEffect(engine, { type: 'PLAY_CARD', playerId: notCurrent.id, cardIds: [card.id] });
  });

  it('出牌：卡牌不在手牌中拒绝且不改变状态', () => {
    const engine = startGame(611);
    const currentId = engine.snapshot().currentPlayerId as string;
    expectNoSideEffect(engine, { type: 'PLAY_CARD', playerId: currentId, cardIds: ['missing-card'] });
  });

  it('出牌：组合指定非法卡名时拒绝，已选卡牌不离开手牌', () => {
    const engine = startGame(613);
    const state = stateOf(engine);
    const currentId = state.currentPlayerId as string;
    const player = state.players.find((item) => item.id === currentId)!;
    const cats = [makeCard('cat', 'burger'), makeCard('cat', 'burger'), makeCard('cat', 'burger')];
    player.hand = [...player.hand, ...cats];
    const handBefore = player.hand.length;
    expectNoSideEffect(engine, {
      type: 'PLAY_CARD',
      playerId: currentId,
      cardIds: cats.map((card) => card.id),
      targetPlayerId: state.players.find((item) => item.id !== currentId)!.id,
      namedCardName: 'bomb',
    });
    expect(stateOf(engine).players.find((item) => item.id === currentId)!.hand).toHaveLength(handBefore);
  });

  it('出牌：目标选择自己时拒绝且不改变状态', () => {
    const engine = startGame(617);
    const state = stateOf(engine);
    const currentId = state.currentPlayerId as string;
    const player = state.players.find((item) => item.id === currentId)!;
    const favor = makeCard('favor');
    player.hand.push(favor);
    expectNoSideEffect(engine, {
      type: 'PLAY_CARD',
      playerId: currentId,
      cardIds: [favor.id],
      targetPlayerId: currentId,
    });
  });

  it('出牌：已有待处理效果时拒绝且不改变状态', () => {
    const engine = startGame(619);
    const state = stateOf(engine);
    stripType(state, 'nope');
    const currentId = state.currentPlayerId as string;
    const targetId = state.players.find((item) => item.id !== currentId)!.id;
    const player = state.players.find((item) => item.id === currentId)!;
    const favor = makeCard('favor');
    player.hand.push(favor);
    expect(engine.apply({ type: 'PLAY_CARD', playerId: currentId, cardIds: [favor.id], targetPlayerId: targetId }).ok).toBe(true);
    expect(engine.snapshot().pending?.awaiting).toBe('favorGive');
    const second = makeCard('skip');
    stateOf(engine).players.find((item) => item.id === currentId)!.hand.push(second);
    expectNoSideEffect(engine, { type: 'PLAY_CARD', playerId: currentId, cardIds: [second.id] });
  });

  it('抽牌：非当前玩家拒绝且不改变状态', () => {
    const engine = startGame(623);
    const state = stateOf(engine);
    const notCurrent = state.players.find((player) => player.id !== state.currentPlayerId)!;
    expectNoSideEffect(engine, { type: 'DRAW_CARD', playerId: notCurrent.id });
  });

  it('抽牌：抽牌堆为空时拒绝且不改变状态', () => {
    const engine = startGame(627);
    const state = stateOf(engine);
    stripType(state, 'nope');
    state.drawPile = [];
    expectNoSideEffect(engine, { type: 'DRAW_CARD', playerId: state.currentPlayerId as string });
  });

  it('反制：没有待处理效果时拒绝且不改变状态', () => {
    const engine = startGame(629);
    expectNoSideEffect(engine, { type: 'RESPOND_COUNTER', playerId: 'p2', useNope: true });
  });

  it('交出恩惠卡：没有待处理恩惠时拒绝且不改变状态', () => {
    const engine = startGame(631);
    expectNoSideEffect(engine, { type: 'CHOOSE_FAVOR_CARD', playerId: 'p2', cardId: 'x' });
  });

  it('处理炸弹：没有待处理炸弹时拒绝且不改变状态', () => {
    const engine = startGame(633);
    expectNoSideEffect(engine, { type: 'RESOLVE_BOMB', playerId: 'p1', useDefuse: true });
  });

  it('放回炸弹：没有待放回炸弹时拒绝且不改变状态', () => {
    const engine = startGame(637);
    expectNoSideEffect(engine, { type: 'CHOOSE_BOMB_INSERT', playerId: 'p1', index: 0 });
  });

  it('确认预见未来：没有待确认效果时拒绝且不改变状态', () => {
    const engine = startGame(639);
    expectNoSideEffect(engine, { type: 'ACK_SEE_FUTURE', playerId: 'p1' });
  });

  it('炸弹放回：位置越界时拒绝且抽牌堆与待处理状态不变', () => {
    const engine = startGame(641);
    const state = stateOf(engine);
    stripType(state, 'defuse');
    // 构造一个真实的待放回炸弹：先给玩家拆除卡，抽到炸弹后使用拆除。
    state.players.find((player) => player.id === (state.currentPlayerId as string))!.hand.push(makeCard('defuse'));
    state.drawPile = [makeCard('bomb'), ...state.drawPile];
    expect(engine.apply({ type: 'DRAW_CARD', playerId: state.currentPlayerId as string }).ok).toBe(true);
    expect(engine.apply({ type: 'RESOLVE_BOMB', playerId: state.currentPlayerId as string, useDefuse: true }).ok).toBe(true);
    expect(engine.snapshot().pending?.awaiting).toBe('bombInsert');
    expectNoSideEffect(engine, {
      type: 'CHOOSE_BOMB_INSERT',
      playerId: state.currentPlayerId as string,
      index: 999,
    });
  });
});

describe('E-03 成功幂等', () => {
  it('同一玩家同一 actionId 成功后重复提交不重复结算', () => {
    const engine = startGame(701);
    const state = stateOf(engine);
    stripType(state, 'defuse');
    state.drawPile = [makeCard('skip'), makeCard('skip'), makeCard('skip')];
    const currentId = state.currentPlayerId as string;

    const first = engine.apply({ type: 'DRAW_CARD', playerId: currentId }, 'draw-once');
    const afterFirst = engine.snapshot();
    const handAfterFirst = afterFirst.players.find((player) => player.id === currentId)!.hand.length;

    const second = engine.apply({ type: 'DRAW_CARD', playerId: currentId }, 'draw-once');
    const afterSecond = engine.snapshot();

    expect(first).toEqual({ ok: true });
    expect(second).toEqual(first);
    expect(afterSecond).toEqual(afterFirst);
    expect(afterSecond.players.find((player) => player.id === currentId)!.hand).toHaveLength(handAfterFirst);
    expect(afterSecond.stateVersion).toBe(afterFirst.stateVersion);
    expect(afterSecond.processedActions).toHaveLength(afterFirst.processedActions.length);
  });

  it('重复请求返回首次成功保存的结果', () => {
    const engine = startGame(703);
    const state = stateOf(engine);
    stripType(state, 'defuse');
    state.drawPile = [makeCard('skip'), makeCard('skip')];
    const currentId = state.currentPlayerId as string;

    const first = engine.apply({ type: 'DRAW_CARD', playerId: currentId }, 'replay-1');
    const recorded = engine.snapshot().processedActions.find((record) => record.actionId === 'replay-1');
    expect(recorded).toBeDefined();
    expect(recorded!.playerId).toBe(currentId);
    expect(recorded!.result).toEqual(first);
    const replay = engine.apply({ type: 'DRAW_CARD', playerId: currentId }, 'replay-1');
    expect(replay).toEqual(recorded!.result);
  });

  it('重复请求不再追加事件、不推进随机数、不增加版本', () => {
    const engine = startGame(709);
    const state = stateOf(engine);
    stripType(state, 'nope');
    state.drawPile = [makeCard('skip'), makeCard('skip'), makeCard('skip')];
    const currentId = state.currentPlayerId as string;

    engine.apply({ type: 'DRAW_CARD', playerId: currentId }, 'quiet-1');
    const before = engine.snapshot();
    engine.apply({ type: 'DRAW_CARD', playerId: currentId }, 'quiet-1');
    const after = engine.snapshot();

    expect(after.eventLog).toHaveLength(before.eventLog.length);
    expect(after.eventLog).toEqual(before.eventLog);
    expect(after.rngState).toBe(before.rngState);
    expect(after.stateVersion).toBe(before.stateVersion);
    expect(after.drawPile).toHaveLength(before.drawPile.length);
  });

  it('失败动作不占用 actionId：失败后同 ID 修正重试可以成功', () => {
    const engine = startGame(719);
    const state = stateOf(engine);
    stripType(state, 'defuse');
    state.drawPile = [];
    const currentId = state.currentPlayerId as string;

    const failed = engine.apply({ type: 'DRAW_CARD', playerId: currentId }, 'retry-1');
    expect(failed.ok).toBe(false);
    expect(engine.snapshot().processedActions).toHaveLength(0);

    // 修正：换一个合法动作，使用同一 actionId 重试。
    stateOf(engine).drawPile = [makeCard('skip')];
    const retried = engine.apply({ type: 'DRAW_CARD', playerId: currentId }, 'retry-1');
    expect(retried.ok).toBe(true);
    expect(engine.snapshot().processedActions).toHaveLength(1);
  });

  it('不同玩家使用相同 actionId 互不影响', () => {
    const engine = GameEngine.createRoom({ targetPlayerCount: 3, seed: 727 });
    const first = engine.apply({ type: 'JOIN_ROOM', isBot: true, name: '乙', playerId: 'p2' }, 'shared-id');
    const second = engine.apply({ type: 'JOIN_ROOM', isBot: true, name: '丙', playerId: 'p3' }, 'shared-id');

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(engine.snapshot().players.map((player) => player.id)).toEqual(['p1', 'p2', 'p3']);
    const records = engine.snapshot().processedActions.filter((record) => record.actionId === 'shared-id');
    expect(records).toHaveLength(2);
    expect(records.map((record) => record.playerId).sort()).toEqual(['p2', 'p3']);
  });

  it('未指定 actionId 的动作不做幂等拦截，每次都会结算', () => {
    const engine = startGame(733);
    const state = stateOf(engine);
    stripType(state, 'nope');
    state.drawPile = [makeCard('skip'), makeCard('skip')];
    const currentId = state.currentPlayerId as string;

    const versionBefore = engine.snapshot().stateVersion;
    expect(engine.apply({ type: 'DRAW_CARD', playerId: currentId }).ok).toBe(true);
    const second = engine.apply({ type: 'DRAW_CARD', playerId: 'p2' });
    expect(second.ok).toBe(true);
    expect(engine.snapshot().stateVersion).toBe(versionBefore + 2);
    expect(engine.snapshot().processedActions).toHaveLength(0);
  });
});
