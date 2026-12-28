import { GameEngine, getGameView } from '@bombcat/game-core';
import { describe, expect, it } from 'vitest';
import { buildScene, groupHand } from '../canvas/scene';
import { computeLayout, handSlots, stageScale } from '../canvas/layout';

const HOST = 'player-a';
const GUEST = 'player-b';
const THIRD = 'player-c';

function createGame(count: 2 | 3): GameEngine {
  const engine = GameEngine.createRoom({
    targetPlayerCount: count,
    seed: 20260101,
    roomId: 'room-1',
    hostPlayerId: HOST,
    hostName: '甲',
    gameId: 'game-1',
  });
  engine.apply({ type: 'JOIN_ROOM', name: '乙', isBot: false, playerId: GUEST });
  if (count === 3) engine.apply({ type: 'JOIN_ROOM', name: '丙', isBot: false, playerId: THIRD });
  for (const id of [HOST, GUEST, THIRD].slice(0, count)) {
    engine.apply({ type: 'SET_READY', playerId: id, ready: true });
  }
  engine.apply({ type: 'START_GAME', playerId: HOST });
  return engine;
}

describe('牌桌画面数据', () => {
  it('同名牌归组，猫牌排在普通牌之后', () => {
    const hand = [
      { id: '1', type: 'cat', cat: 'burger' },
      { id: '2', type: 'attack' },
      { id: '3', type: 'cat', cat: 'burger' },
      { id: '4', type: 'defuse' },
    ] as never;
    const groups = groupHand(hand);
    expect(groups.map((group) => group.length)).toEqual([1, 1, 2]);
    expect(groups[2]?.every((card) => card.cat === 'burger')).toBe(true);
  });

  it('对手只有手牌数量，画面数据不包含任何对手手牌身份', () => {
    const engine = createGame(3);
    const view = getGameView(engine, HOST);
    const scene = buildScene(view, {});
    expect(scene.opponents.map((opponent) => opponent.name)).toEqual(['乙', '丙']);
    for (const opponent of scene.opponents) {
      expect(opponent).not.toHaveProperty('hand');
      expect(opponent).not.toHaveProperty('cards');
    }
    const serialized = JSON.stringify(scene);
    for (const player of engine.snapshot().players) {
      if (player.id === HOST) continue;
      for (const card of player.hand) expect(serialized).not.toContain(card.id);
    }
  });

  it('自己的手牌按 main 的完整名称输出，并带上短名', () => {
    const engine = createGame(2);
    const view = getGameView(engine, HOST);
    const scene = buildScene(view, { selectedIds: [view.myHand[0]!.id] });
    expect(scene.groups.reduce((sum, group) => sum + group.cards.length, 0)).toBe(view.myHand.length);
    for (const group of scene.groups) {
      expect(group.label.length).toBeGreaterThan(0);
      expect(group.shortLabel.length).toBeLessThanOrEqual(group.label.length);
    }
    expect(scene.groups.some((group) => group.selected === 1)).toBe(true);
    expect(scene.me.handCount).toBe(view.myHand.length);
  });

  it('乱序和空座按自己的真实座号环排，同席头像跨视角一致', () => {
    const engine = createGame(3);
    const view = getGameView(engine, GUEST);
    view.players.reverse();
    const scene = buildScene(view);
    expect(scene.me.id).toBe(GUEST);
    expect(scene.opponents.map(p => p.seat)).toEqual([3, 1]);
    const other = buildScene(getGameView(engine, HOST));
    expect(other.opponents.find(p => p.id === THIRD)?.avatarIndex).toBe(scene.opponents[0]?.avatarIndex);
    view.players = view.players.filter(p => p.id !== HOST);
    expect(buildScene(view).opponents.map(p => p.seat)).toEqual([3]);
    expect(buildScene(view, { isSpectator: true }).groups).toEqual([]);
  });

  it('观战者没有手牌，所有玩家都进入对手列表', () => {
    const engine = createGame(3);
    const view = getGameView(engine, 'player-x');
    const scene = buildScene(view, { isSpectator: true });
    expect(scene.me.spectator).toBe(true);
    expect(scene.groups).toHaveLength(0);
    expect(scene.opponents).toHaveLength(3);
  });

  it('选目标阶段只把可选对手 ID 下发给画布，不额外暴露手牌', () => {
    const engine = createGame(3);
    const view = getGameView(engine, HOST);
    const scene = buildScene(view, { targetIds: [GUEST] });
    expect(scene.targets).toEqual([GUEST]);
    expect(buildScene(view).targets).toEqual([]);
    expect(scene.opponents.every(opponent => !('cards' in opponent))).toBe(true);
  });
});

describe('牌桌布局', () => {
  it('横屏沿用 V8 座位坐标', () => {
    const layout = computeLayout(1440, 900, 3);
    expect(layout.portrait).toBe(false);
    expect(layout.logicalWidth).toBe(1060);
    expect(layout.seats).toEqual([{ x: 148, y: 177 }, { x: 530, y: 71 }, { x: 912, y: 177 }]);
    expect(layout.drawPile).toEqual({ x: 457, y: 220 });
    expect(layout.discardPile).toEqual({ x: 602, y: 220 });
  });

  it('竖屏按容器高度自适应逻辑高度并重排座位', () => {
    const short = computeLayout(390, 560, 2);
    expect(short.portrait).toBe(true);
    expect(short.logicalWidth).toBe(620);
    expect(short.logicalHeight).toBe(900);
    expect(short.seats).toHaveLength(2);
    expect(short.seats[0]?.y).toBeLessThan(short.drawPile.y);
    expect(short.handRowY.single).toBeGreaterThan(short.drawPile.y);

    const tall = computeLayout(390, 844, 2);
    expect(tall.portrait).toBe(true);
    expect(tall.logicalWidth).toBe(620);
    expect(tall.logicalHeight).toBe(Math.round((620 * 844) / 390));
    expect(tall.handRowY.single).toBe(tall.logicalHeight - 128);
    expect(tall.center.y).toBeGreaterThan(short.center.y);
  });

  it('手牌槽位居中且双行时使用更小的卡宽', () => {
    const landscape = computeLayout(1440, 900, 2);
    const single = handSlots(landscape, [5]);
    expect(single[0]).toHaveLength(5);
    expect(single[0]?.[2]?.x).toBe(530);
    expect(single[0]?.[0]?.w).toBeLessThanOrEqual(104);

    const double = handSlots(landscape, [6, 4]);
    expect(double).toHaveLength(2);
    expect(double[1]?.[0]?.y).toBe(449);
    expect(double[0]?.[0]?.w).toBeLessThanOrEqual(66);
  });

  it('舞台缩放限制在 0.2 到 3 之间，避免无限放大', () => {
    const layout = computeLayout(1060, 510, 2);
    expect(stageScale(layout, 1060, 510)).toBe(1);
    expect(stageScale(layout, 20000, 20000)).toBe(3);
    expect(stageScale(layout, 10, 10)).toBeGreaterThanOrEqual(0.2);
  });
});
