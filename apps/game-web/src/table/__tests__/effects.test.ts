import { GameEngine, getGameView } from '@bombcat/game-core';
import { describe, expect, it } from 'vitest';
import { createAnimMeta, type AnimMeta } from '../../visual/anim/meta';
import { createMockContext } from '../../visual/__tests__/mockContext';
import { paintEffect, type EffectEnv } from '../canvas/effects';
import { computeLayout, handSlots } from '../canvas/layout';
import { TableRenderer } from '../canvas/renderer';
import { buildScene } from '../canvas/scene';

const KINDS = [
  'deal', 'draw', 'play', 'turn', 'attack', 'skip', 'shuffle', 'favor', 'give', 'seeFuture',
  'bomb', 'boom', 'nope', 'defuse', 'insert', 'win', 'clear', 'tap',
] as const;

function metaFor(effect: (typeof KINDS)[number], overrides: Partial<Parameters<typeof createAnimMeta>[0]> = {}): AnimMeta {
  return createAnimMeta({
    type: effect === 'boom' ? 'eliminate' : effect === 'win' ? 'win' : 'play',
    gameId: 'game-1',
    stateVersion: 2,
    order: 0,
    effect,
    duration: 1000,
    cues: [],
    ...overrides,
  });
}

function createEnv(lowFx = false): { env: EffectEnv; mock: ReturnType<typeof createMockContext> } {
  const mock = createMockContext();
  const layout = computeLayout(1060, 510, 2);
  const env: EffectEnv = {
    ctx: mock.ctx,
    atlas: { a: null, b: null },
    layout,
    scene: {
      phase: 'playing',
      turn: { number: 2, remaining: 1, currentName: '乙', mine: false, canAct: false },
      me: { id: 'player-a', name: '甲', seat: 1, alive: true, handCount: 5, defuseCount: 1, spectator: false },
      opponents: [
        { id: 'player-b', name: '乙', seat: 2, alive: true, current: true, offline: false, handCount: 4, avatarIndex: 6 },
        { id: 'player-c', name: '丙', seat: 3, alive: false, current: false, offline: false, handCount: 0, avatarIndex: 7 },
      ],
      groups: [],
      piles: { draw: 20, discard: [] },
      pending: null,
      winnerName: '乙',
      selectedIds: [],
      targets: [],
    },
    lowFx,
    flash: true,
    seatOf: (playerId) => {
      const index = playerId === 'player-b' ? 0 : playerId === 'player-c' ? 1 : -1;
      return index >= 0 ? (layout.seats[index] ?? layout.center) : { x: 530, y: 296 };
    },
    handCenter: { x: 530, y: 296 },
  };
  return { env, mock };
}

describe('V8 特效绘制', () => {
  it('三人局第十五张仍在飞行，全部发完后不留飞牌', () => {
    const { env, mock } = createEnv();
    const meta = metaFor('deal', { type: 'deal', count: 15, duration: 1300 });
    paintEffect(meta, .95, env);
    expect(mock.raw.translate).toHaveBeenCalled();
    mock.raw.translate.mockClear();
    paintEffect(meta, 1, env);
    expect(mock.raw.translate).not.toHaveBeenCalled();
  });

  it('发牌按本人的实际槽位飞行，对手只出现牌背', () => {
    const { env, mock } = createEnv();
    env.dealSlots = [{ point: { x: 306, y: 406 }, sprite: 2 }];
    env.atlas = { a: {} as HTMLImageElement, b: null };
    const meta = metaFor('deal', { type: 'deal', count: 3, duration: 460 });
    paintEffect(meta, 240 / 460, env);
    expect(mock.raw.translate).toHaveBeenCalledWith(457 + (306 - 457) * (1 - .25 ** 3),
      213 + (406 - 213) * (1 - .25 ** 3) - 84 * Math.sin(.75 * Math.PI));
    expect(mock.raw.drawImage).toHaveBeenCalledTimes(1);
  });

  it('抽牌到达时停止绘制飞牌', () => {
    const { env, mock } = createEnv();
    const meta = metaFor('draw', { type: 'draw', sourcePlayerId: 'player-b' });
    paintEffect(meta, .89, env);
    expect(mock.raw.translate).toHaveBeenCalled();
    mock.raw.translate.mockClear();
    paintEffect(meta, .9, env);
    expect(mock.raw.translate).not.toHaveBeenCalled();
  });

  it('组合牌以不同位置展开，命中后画布状态恢复', () => {
    const { env, mock } = createEnv();
    const meta = metaFor('play', { params: { comboCount: 3 }, targetPlayerId: 'player-b' });
    paintEffect(meta, .16, env);
    expect(mock.raw.translate).toHaveBeenCalledWith(450, 215);
    expect(mock.raw.translate).toHaveBeenCalledWith(610, 215);
    paintEffect(meta, .56, env);
    expect(mock.depth).toBe(0);
  });

  it.each(KINDS)('%s 在进度 0、0.5、1 时绘制且不抛错', (kind) => {
    const { env, mock } = createEnv();
    for (const progress of [0, 0.5, 1]) {
      expect(() => paintEffect(metaFor(kind), progress, env)).not.toThrow();
      expect(mock.depth).toBe(0);
    }
  });

  it('未知特效回退普通出牌，不抛错', () => {
    const { env } = createEnv();
    const meta = metaFor('play', { effect: 'pause' as never });
    expect(() => paintEffect(meta, 0.5, env)).not.toThrow();
  });

  it('lowFx 降低爆炸粒子数量，但保留冲击波与关键反馈', () => {
    const full = createEnv(false);
    paintEffect(metaFor('boom'), 0.5, full.env);
    const low = createEnv(true);
    paintEffect(metaFor('boom'), 0.5, low.env);
    const fullArcs = full.mock.raw.arc.mock.calls.length;
    const lowArcs = low.mock.raw.arc.mock.calls.length;
    expect(lowArcs).toBeLessThan(fullArcs);
    expect(lowArcs).toBeGreaterThan(0);
    expect(low.mock.raw.stroke).toHaveBeenCalled();
  });

  it('flash 关闭时不绘制全屏白闪', () => {
    const { env, mock } = createEnv();
    env.flash = false;
    paintEffect(metaFor('boom'), 0.02, env);
    const whiteFlashes = mock.raw.fill.mock.calls.length;
    const flashing = createEnv();
    paintEffect(metaFor('boom'), 0.02, flashing.env);
    expect(whiteFlashes).toBeLessThan(flashing.mock.raw.fill.mock.calls.length);
  });

  it('预见未来没有授权牌面时只画卡背，不渲染任何牌名', () => {
    const { env, mock } = createEnv();
    paintEffect(metaFor('seeFuture', { cards: [] }), 0.6, env);
    const texts = mock.raw.fillText.mock.calls.map((call) => String(call[0]));
    expect(texts).not.toContain('仅你可见');
    expect(texts.some((value) => value.includes('猫咪'))).toBe(false);
  });
});

describe('渲染器命中检测', () => {
  function createRenderer() {
    const mock = createMockContext();
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => mock.ctx,
    } as unknown as HTMLCanvasElement;
    const renderer = new TableRenderer(canvas, { a: null, b: null });
    renderer.resize(1060, 510);
    return { renderer, mock };
  }

  it('相同尺寸保留背景缓存，旋转后才重算', () => {
    const { renderer } = createRenderer();
    expect(renderer.resize(1060, 510)).toBe(false);
    expect(renderer.resize(390, 566)).toBe(true);
    expect(renderer.resize(390, 566)).toBe(false);
    renderer.dispose();
  });

  it('抽牌堆与手牌都有稳定热区', () => {
    const engine = GameEngine.createRoom({
      targetPlayerCount: 2,
      seed: 20260101,
      roomId: 'room-1',
      hostPlayerId: 'player-a',
      hostName: '甲',
      gameId: 'game-1',
    });
    engine.apply({ type: 'JOIN_ROOM', name: '乙', isBot: false, playerId: 'player-b' });
    engine.apply({ type: 'SET_READY', playerId: 'player-a', ready: true });
    engine.apply({ type: 'SET_READY', playerId: 'player-b', ready: true });
    engine.apply({ type: 'START_GAME', playerId: 'player-a' });
    const view = getGameView(engine, 'player-a');
    const scene = buildScene(view, {});

    const { renderer } = createRenderer();
    renderer.setScene(scene);
    renderer.renderNow();

    const layout = computeLayout(1060, 510, scene.opponents.length);
    expect(renderer.hitTest(layout.drawPile.x, layout.drawPile.y)?.kind).toBe('draw');
    expect(renderer.hitTest(layout.discardPile.x, layout.discardPile.y)?.kind).toBe('discard');
    const rows = scene.groups.length > 7
      ? [scene.groups.filter((group) => !group.cards[0]?.cat), scene.groups.filter((group) => !!group.cards[0]?.cat)]
      : [scene.groups];
    const firstSlot = handSlots(layout, rows.map((row) => row.length))[0]?.[0];
    expect(firstSlot).toBeTruthy();
    expect(renderer.hitTest(firstSlot!.x, firstSlot!.y - 20)?.kind).toBe('card');
    expect(renderer.hitTest(5, 5)).toBeNull();
  });

  it('dispose 后停止帧循环并清空热区', () => {
    const { renderer } = createRenderer();
    renderer.dispose();
    expect(renderer.hitTest(530, 406)).toBeNull();
  });
});
