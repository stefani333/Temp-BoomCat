import { transferRecord } from '../TransferLog';
import { GameEngine, getGameView, type GameView } from '@bombcat/game-core';
import { describe, expect, it } from 'vitest';
import { AnimationQueue } from '../../visual/anim/lifecycle';
import { buildScene } from '../canvas/scene';
import { resultRanks } from '../settlement';
import { openingDeal, planAnimations } from '../animAdapter';

const HOST = 'player-a';
const IDS = [HOST, 'player-b', 'player-c', 'player-d', 'player-e'] as const;

function createGame(count: 2 | 3 | 4 | 5, seed: number): GameEngine {
  const engine = GameEngine.createRoom({
    targetPlayerCount: count,
    seed,
    roomId: 'room-1',
    hostPlayerId: HOST,
    hostName: '甲',
    gameId: 'game-1',
  });
  IDS.slice(1, count).forEach((id, index) => {
    engine.apply({ type: 'JOIN_ROOM', name: `玩家${index + 2}`, isBot: false, playerId: id });
  });
  IDS.slice(0, count).forEach((id) => {
    engine.apply({ type: 'SET_READY', playerId: id, ready: true });
  });
  engine.apply({ type: 'START_GAME', playerId: HOST });
  return engine;
}

function findGame(
  count: 2 | 3 | 4 | 5,
  predicate: (engine: GameEngine) => boolean,
  maxSeeds = 400,
): GameEngine {
  for (let seed = 1; seed <= maxSeeds; seed += 1) {
    const engine = createGame(count, seed);
    if (predicate(engine)) return engine;
  }
  throw new Error('未找到满足条件的随机种子');
}

function currentPlayer(engine: GameEngine) {
  const state = engine.snapshot();
  return state.players.find((player) => player.id === state.currentPlayerId) ?? null;
}

function readonlyView(engine: GameEngine, playerId: string): GameView {
  return getGameView(engine, playerId);
}

describe('AnimMeta 适配层', () => {
  it('立即生效的攻击保留出牌轨迹并只占一个演出时段', () => {
    const engine = findGame(3, candidate => {
      const player = currentPlayer(candidate)!;
      return player.hand.some(card => card.type === 'attack') &&
        candidate.snapshot().players.every(p => p.id === player.id || !p.hand.some(card => card.type === 'nope'));
    });
    const player = currentPlayer(engine)!;
    const before = readonlyView(engine, player.id);
    const card = player.hand.find(c => c.type === 'attack')!;
    expect(engine.apply({ type: 'PLAY_CARD', playerId: player.id, cardIds: [card.id] }).ok).toBe(true);
    const after = readonlyView(engine, player.id);
    const plays = planAnimations(before, after).events.filter(e => e.type === 'play');
    expect(plays).toHaveLength(1);
    expect(plays[0]).toMatchObject({ effect: 'attack', duration: 1500, targetPlayerId: after.currentPlayerId });
    expect(plays[0]?.cards[0]?.cardId).toBe(card.id);
  });

  it.each(['comboThree','comboFive'] as const)('%s 返牌只展示本人的手牌，旁观者仅有数量', kind => {
    const engine = createGame(3, 7);
    const count = kind === 'comboThree' ? 3 : 1;
    const cards = Array.from({ length: count }, (_, i) =>
      ({ type: 'cat', cat: 'burger', id: 'returned-' + i } as const));
    for (const viewer of [HOST, IDS[1]]) {
      const view = readonlyView(engine, viewer);
      const before: GameView = {
        ...view, discardPile: cards, pending: {
          id: 'pending', kind, awaiting: 'counter', sourcePlayerId: HOST,
          sourceName: '甲', counterDepth: 0, playedCardLabels: [],
        },
      };
      const message = count === 3 ? '甲 的三张相同猫咪组合失败，三张猫咪退回手牌' : '甲 从弃牌堆获得「汉堡猫咪」';
      const after: GameView = {
        ...view, stateVersion: view.stateVersion + 1,
        events: [...view.events, {seq: 1000, kind: 'effect', message}],
        myHand: viewer === HOST ? [...view.myHand, ...cards] : view.myHand,
      };
      const event = planAnimations(before, after).events.find(e => e.type === 'recover');
      expect(event).toMatchObject({ count, targetPlayerId: HOST, visibility: viewer === HOST ? 'self' : 'hidden' });
      expect(event?.cards).toHaveLength(viewer === HOST ? count : 0);
      expect(transferRecord(before, after)).toBeNull();
    }
  });

  it('首次视图、同版本重复、版本跳跃都只建立基线，不补播历史动画', () => {
    const engine = createGame(3, 7);
    const view = readonlyView(engine, HOST);
    expect(planAnimations(null, view)).toMatchObject({ mode: 'initial', events: [] });
    expect(planAnimations(view, view)).toMatchObject({ mode: 'duplicate', events: [] });
    const jumped: GameView = { ...view, stateVersion: view.stateVersion + 3 };
    expect(planAnimations(view, jumped)).toMatchObject({ mode: 'resync', events: [] });
    // 乱序到达的旧视图同样丢弃
    expect(planAnimations(jumped, view).mode).toBe('duplicate');
  });

  it('普通抽牌：自己看到真实牌面，其他观察者只能看到卡背', () => {
    const engine = findGame(3, (candidate) => candidate.snapshot().drawPile[0]?.type !== 'bomb');
    const drawer = currentPlayer(engine);
    expect(drawer).not.toBeNull();
    const other = IDS.slice(0, 3).find((id) => id !== drawer!.id)!;
    const beforeMine = readonlyView(engine, drawer!.id);
    const beforeOther = readonlyView(engine, other);

    expect(engine.apply({ type: 'DRAW_CARD', playerId: drawer!.id }).ok).toBe(true);

    const afterMine = readonlyView(engine, drawer!.id);
    const planMine = planAnimations(beforeMine, afterMine);
    expect(planMine.mode).toBe('incremental');
    const drawMine = planMine.events.find((event) => event.type === 'draw');
    expect(drawMine).toBeTruthy();
    expect(drawMine!.cards).toHaveLength(1);
    expect(drawMine!.cards[0]?.visibility).toBe('self');
    expect(drawMine!.cards[0]?.cardId).toBe(afterMine.myHand[afterMine.myHand.length - 1]?.id);

    const planOther = planAnimations(beforeOther, readonlyView(engine, other));
    const drawOther = planOther.events.find((event) => event.type === 'draw');
    for (const plan of [planMine, planOther]) {
      // 抽牌起音由 AudioScheduler 播放，换回合只显示动画。
      expect(plan.events.find(event => event.type === 'turn')?.cues).toEqual([]);
      expect(plan.events.flatMap(event => event.cues)).toEqual([]);
    }
    expect(drawOther).toBeTruthy();
    expect(drawOther!.cards).toHaveLength(0);
    expect(JSON.stringify(planOther)).not.toContain(drawMine!.cards[0]?.cardId ?? '__missing__');
  });

  it('回合切换排在动作演出之后', () => {
    const engine = findGame(3, (candidate) => candidate.snapshot().drawPile[0]?.type !== 'bomb');
    const drawer = currentPlayer(engine)!;
    const before = readonlyView(engine, drawer.id);
    engine.apply({ type: 'DRAW_CARD', playerId: drawer.id });
    const after = readonlyView(engine, drawer.id);
    const plan = planAnimations(before, after);
    const types = plan.events.map((event) => event.type);
    expect(types).toContain('draw');
    expect(types[types.length - 1]).toBe('turn');
    const turn = plan.events[plan.events.length - 1];
    expect(turn?.sourcePlayerId).toBe(after.currentPlayerId);
    expect(turn?.duration).toBe(900);
  });

  it('抽到炸弹：炸弹牌面对全员公开，且属于不可跳过的关键演出', () => {
    const engine = findGame(3, (candidate) => candidate.snapshot().drawPile[0]?.type === 'bomb');
    const drawer = currentPlayer(engine)!;
    const before = readonlyView(engine, HOST);
    const bombCard = engine.snapshot().drawPile[0]!;
    expect(engine.apply({ type: 'DRAW_CARD', playerId: drawer.id }).ok).toBe(true);

    const plan = planAnimations(before, readonlyView(engine, HOST));
    const bomb = plan.events.find((event) => event.type === 'bomb');
    expect(bomb).toBeTruthy();
    expect(bomb!.effect).toBe('bomb');
    expect(bomb!.keySequence).toBe(true);
    expect(bomb!.skippable).toBe(false);
    expect(bomb!.cards[0]).toMatchObject({ cardId: bombCard.id, visibility: 'public' });
    expect(bomb!.cues).toEqual([{ at: 0.27, sfx: 'boom' }]);
  });

  it('预见未来：发起者看到真实牌面，其他观察者的事件里没有任何牌面信息', () => {
    const engine = findGame(3, (candidate) => {
      const current = currentPlayer(candidate);
      const others = candidate.snapshot().players.filter((player) => player.id !== current?.id);
      return !!current?.alive
        && current.hand.some((card) => card.type === 'seeFuture')
        && others.some((player) => player.alive && player.hand.length > 0)
        // 无人持休想时，出牌会立即结算，预见未来牌面才会下发
        && others.every((player) => !player.hand.some((card) => card.type === 'nope'));
    });
    const source = currentPlayer(engine)!;
    const other = engine.snapshot().players.find((player) => player.id !== source.id)!;
    const card = source.hand.find((item) => item.type === 'seeFuture')!;
    const beforeSource = readonlyView(engine, source.id);
    const beforeOther = readonlyView(engine, other.id);

    expect(engine.apply({ type: 'PLAY_CARD', playerId: source.id, cardIds: [card.id] }).ok).toBe(true);

    const afterSource = readonlyView(engine, source.id);
    const planSource = planAnimations(beforeSource, afterSource);
    const seeSource = planSource.events.find((event) => event.type === 'seeFuture');
    expect(seeSource).toBeTruthy();
    expect(seeSource!.cards).toHaveLength(3);
    expect(seeSource!.cards.every((item) => item.visibility === 'self')).toBe(true);
    const seenIds = (afterSource.pending?.seenCards ?? []).map((item) => item.id);
    expect(seenIds).toHaveLength(3);
    expect(seeSource!.cards.map((item) => item.cardId)).toEqual(seenIds);

    const planOther = planAnimations(beforeOther, readonlyView(engine, other.id));
    const seeOther = planOther.events.find((event) => event.type === 'seeFuture');
    expect(seeOther).toBeTruthy();
    expect(seeOther!.cards).toHaveLength(0);
    const serialized = JSON.stringify(planOther);
    for (const id of seenIds) expect(serialized).not.toContain(id);
  });

  it('偷牌组合：不读取被偷玩家手牌，所有观察者只得到卡背级事件', () => {
    const engine = findGame(3, (candidate) => {
      const current = currentPlayer(candidate);
      if (!current?.alive) return false;
      const cats = current.hand.filter((card) => card.type === 'cat');
      const sameCat = cats.find((card) => cats.filter((other) => other.cat === card.cat).length >= 2);
      const victims = candidate
        .snapshot()
        .players
        .filter((player) => player.id !== current.id && player.alive && player.hand.length > 0);
      return !!sameCat && victims.length > 0;
    });
    const stateBefore = engine.snapshot();
    const source = stateBefore.players.find((player) => player.id === stateBefore.currentPlayerId)!;
    const victim = stateBefore.players.find((player) => player.id !== source.id && player.alive && player.hand.length > 0)!;
    const cats = source.hand.filter((card) => card.type === 'cat');
    const byCat = new Map<string, typeof cats>();
    for (const card of cats) {
      if (!card.cat) continue;
      byCat.set(card.cat, [...(byCat.get(card.cat) ?? []), card]);
    }
    const pair = Array.from(byCat.values()).find((group) => group.length >= 2)?.slice(0, 2) ?? [];
    expect(pair).toHaveLength(2);
    const hiddenIds = victim.hand.map((card) => card.id);
    const beforeOther = readonlyView(engine, victim.id);

    expect(engine.apply({
      type: 'PLAY_CARD',
      playerId: source.id,
      cardIds: pair.map((card) => card.id),
      targetPlayerId: victim.id,
    }).ok).toBe(true);

    const planOther = planAnimations(beforeOther, readonlyView(engine, victim.id));
    const play = planOther.events.find((event) => event.type === 'play');
    expect(play).toBeTruthy();
    expect(play!.count).toBe(2);
    expect(play!.cards.map(card => card.cardId)).toEqual(pair.map(card => card.id));
    expect(play!.cards.every(card => card.visibility === 'public')).toBe(true);
    expect(planOther.events.filter(event => event.type === 'give').every(event => !event.cards.length)).toBe(true);
    const serialized = JSON.stringify(planOther);
    for (const id of hiddenIds) expect(serialized).not.toContain(id);
  });

  it('恩惠交牌：交出的牌不从客户端推断，观察者与目标都只得到卡背事件', () => {
    const engine = findGame(3, (candidate) => {
      const current = currentPlayer(candidate);
      if (!current?.alive) return false;
      const targets = candidate
        .snapshot()
        .players
        .filter((player) => player.id !== current.id && player.alive && player.hand.length > 0);
      return current.hand.some((card) => card.type === 'favor') && targets.length > 0;
    });
    const state = engine.snapshot();
    const source = state.players.find((player) => player.id === state.currentPlayerId)!;
    const target = state.players.find((player) => player.id !== source.id && player.alive && player.hand.length > 0)!;
    const favor = source.hand.find((card) => card.type === 'favor')!;
    const hiddenIds = target.hand.map((card) => card.id);
    const beforeSource = readonlyView(engine, source.id);
    const beforeTarget = readonlyView(engine, target.id);

    expect(engine.apply({
      type: 'PLAY_CARD',
      playerId: source.id,
      cardIds: [favor.id],
      targetPlayerId: target.id,
    }).ok).toBe(true);

    for (const [before, viewer] of [[beforeSource, source.id], [beforeTarget, target.id]] as const) {
      const plan = planAnimations(before, readonlyView(engine, viewer));
      const favorEvent = plan.events.find((event) => event.type === 'favor');
      expect(favorEvent).toBeTruthy();
      expect(favorEvent!.cards).toHaveLength(0);
      const serialized = JSON.stringify(plan);
      for (const id of hiddenIds) expect(serialized).not.toContain(id);
    }
  });

  it.each(['favor', 'comboTwo'])('%s 结算时仅接收方的动画持有新增手牌', kind => {
    const engine = findGame(3, candidate => {
      const hand = currentPlayer(candidate)!.hand;
      return kind === 'favor' ? hand.some(c => c.type === 'favor')
        : hand.some(c => c.cat && hand.filter(other => other.cat === c.cat).length >= 2);
    });
    const actor = currentPlayer(engine)!;
    const [giver, observer] = engine.snapshot().players.filter(p => p.id !== actor.id);
    const pair = actor.hand.find(c => c.cat && actor.hand.filter(other => other.cat === c.cat).length >= 2);
    const cardIds = kind === 'favor'
      ? [actor.hand.find(c => c.type === 'favor')!.id]
      : actor.hand.filter(c => c.cat === pair!.cat).slice(0, 2).map(c => c.id);
    const viewers = [actor.id, giver!.id, observer!.id];
    const views = () => viewers.map(id => getGameView(engine, id));
    let before = views();
    expect(engine.apply({ type: 'PLAY_CARD', playerId: actor.id, cardIds, targetPlayerId: giver!.id }).ok).toBe(true);
    while (engine.snapshot().pending) {
      before = views();
      const pending = before[0]!.pending!;
      if (pending.awaiting === 'counter') {
        expect(engine.apply({
          type: 'RESPOND_COUNTER', playerId: pending.counterResponderId!, useNope: false,
        }).ok).toBe(true);
      } else {
        expect(pending.awaiting).toBe('favorGive');
        expect(engine.apply({
          type: 'CHOOSE_FAVOR_CARD', playerId: giver!.id, cardId: giver!.hand[0]!.id,
        }).ok).toBe(true);
      }
    }
    const after = views();
    const moved = after[0]!.myHand.find(card => giver!.hand.some(c => c.id === card.id))!;
    expect(moved).toBeDefined();
    after.forEach((view, i) => {
      const plan = planAnimations(before[i]!, view);
      const history = transferRecord(before[i]!, view);
      if (i === 2) expect(history).toBeNull();
      else expect(history).toMatchObject({ received: i === 0, who: i === 0 ? giver!.name : actor.name });
      const transfer = plan.events.find(event => event.type === 'give');
      expect(transfer).toMatchObject({ sourcePlayerId: giver!.id, targetPlayerId: actor.id });
      if (view.myPlayerId === actor.id) {
        expect(transfer!.cards).toMatchObject([{ cardId: moved.id, visibility: 'self' }]);
      } else {
        expect(transfer!.cards).toEqual([]);
        expect(JSON.stringify([view, plan, buildScene(view)])).not.toContain(JSON.stringify(moved.id));
      }
    });
  });

  it('淘汰按事件序号、胜者来自服务端结果', () => {
    const engine = createGame(3, 5);
    const before = readonlyView(engine, HOST);
    const next = JSON.parse(JSON.stringify(before)) as GameView;
    next.stateVersion = before.stateVersion + 1;
    next.players = next.players.map((player, index) => (
      index === 1 || index === 2 ? { ...player, alive: false, handCount: 0 } : player
    ));
    next.phase = 'finished';
    next.winnerPlayerId = next.players[0]?.id ?? null;
    next.winnerName = next.players[0]?.name ?? null;
    expect(resultRanks(next).size).toBe(1);
    for (const id of [IDS[2], IDS[1]]) {
      const player = before.players.find(p => p.id === id)!;
      next.events.push({
        kind: 'elimination', seq: next.events.length + 1,
        message: player.name + ' 没有拆除卡，被炸弹猫淘汰，全部卡牌移出本局',
      });
    }
    expect([...resultRanks(next)]).toEqual([[HOST, 1], [IDS[2], 3], [IDS[1], 2]]);

    const plan = planAnimations(before, next);
    expect(plan.mode).toBe('incremental');
    const eliminated = plan.events.filter((event) => event.type === 'eliminate');
    expect(eliminated).toHaveLength(2);
    expect(eliminated.map((event) => event.sourcePlayerId)).toEqual([
      IDS[2], IDS[1],
    ]);
    expect(eliminated.every((event) => event.keySequence && !event.skippable)).toBe(true);
    expect(eliminated.every((event) => event.cards.length === 0)).toBe(true);

    const win = plan.events.find((event) => event.type === 'win');
    expect(win).toBeTruthy();
    expect(win!.sourcePlayerId).toBe(next.winnerPlayerId);
    expect(win!.keySequence).toBe(true);
    expect(win!.skippable).toBe(false);
  });

  it('适配层是纯函数：不推进游戏状态，重复入队不会重播', () => {
    const engine = findGame(3, (candidate) => candidate.snapshot().drawPile[0]?.type !== 'bomb');
    const drawer = currentPlayer(engine)!;
    const before = readonlyView(engine, drawer.id);
    engine.apply({ type: 'DRAW_CARD', playerId: drawer.id });
    const after = readonlyView(engine, drawer.id);
    const versionBefore = engine.snapshot().stateVersion;

    const plan = planAnimations(before, after);
    expect(engine.snapshot().stateVersion).toBe(versionBefore);
    expect(planAnimations(before, after).events).toEqual(plan.events);

    let now = 0;
    const queue = new AnimationQueue({ now: () => now });
    const accepted = queue.enqueue(plan.events);
    expect(accepted).toHaveLength(plan.events.length);
    expect(queue.enqueue(plan.events)).toHaveLength(0);
    now = 100_000;
    queue.update();
    expect(engine.snapshot().stateVersion).toBe(versionBefore);
  });
});

it.each([1, 2])('两人终局跨 %i 个版本时，胜方先看对手淘汰再看胜利，不重复播放', gap => {
  const before = readonlyView(createGame(2, 77), HOST);
  const next = structuredClone(before);
  next.stateVersion += gap;
  next.phase = 'finished';
  next.winnerPlayerId = HOST;
  next.players[1]!.alive = false;
  next.players[1]!.handCount = 0;
  const events = planAnimations(before, next).events;
  expect(events.map(e => [e.type, e.sourcePlayerId])).toEqual([['eliminate', IDS[1]], ['win', HOST]]);
  expect(planAnimations(next, next).events).toEqual([]);
  expect(planAnimations(null, next).events).toEqual([]);
});

it('两至五人开局都按自己的五张牌播放五次短音', () => {
  for (const seats of [2, 3, 4, 5]) {
    const { duration, cues } = openingDeal(Array(seats).fill({ handCount: 5 }));
    expect(cues).toHaveLength(5);
    cues.forEach((cue, i) => {
      expect(cue.sfx).toBe('deal');
      expect(cue.at * duration + 100).toBeCloseTo(320 + i * seats * 70);
    });
  }
});
