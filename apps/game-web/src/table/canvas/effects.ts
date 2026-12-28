/**
 * V8 特效的 Canvas 绘制。
 *
 * 每种特效只读取 AnimMeta 的公开字段与进度 p，不读取任何引擎状态；
 * 隐藏信息场景（预见未来、偷牌、交牌）在 AnimMeta 中 cards 为空，
 * 这里只会画卡背，因此绘制层不可能泄露牌面。
 */

import type { AnimMeta } from '../../visual/anim/meta';
import { EASE, clamp01, seg } from '../../visual/animation';
import {
  drawClaw,
  drawDot,
  drawHeart,
  drawHalo,
  drawRay,
  drawShard,
  drawShockwave,
  drawStar,
  createSeedRng,
  particleCount,
  withCanvasState,
} from '../../visual/particles';
import { PALETTE } from '../../visual/tokens';
import type { AtlasImages } from './atlas';
import { spriteIndexOf } from './atlas';
import type { Point, TableLayout } from './layout';
import { box, drawCardBack, drawSprite, drawTile, line, text, withLocal } from './primitives';
import { avatarForSeat, type TableScene } from './scene';

export interface EffectEnv {
  ctx: CanvasRenderingContext2D;
  atlas: AtlasImages;
  layout: TableLayout;
  scene: TableScene;
  lowFx: boolean;
  flash: boolean;
  seatOf: (playerId: string | null) => Point;
  handCenter: Point;
  launch?: Point;
  landing?: Point;
  dealSlots?: readonly { point: Point; sprite: number | null }[];
}

function bezier(from: Point, control: Point, to: Point, t: number): Point {
  const k = 1 - t;
  return {
    x: k * k * from.x + 2 * k * t * control.x + t * t * to.x,
    y: k * k * from.y + 2 * k * t * control.y + t * t * to.y,
  };
}

function titledCard(meta: AnimMeta): { sprite: number | null; label: string } {
  const card = meta.cards[0];
  const label = card?.label ?? meta.params.labels[0] ?? '卡牌';
  return { sprite: card?.key ? spriteIndexOf(card.key.startsWith('cat:') ? card.key.slice(4) : card.key) : null, label };
}

/** 绘制飞行中的卡牌：有牌面画牌面，无牌面画卡背。 */
function drawFlyingCard(
  env: EffectEnv,
  meta: AnimMeta,
  x: number,
  y: number,
  d: number,
  tint: string = PALETTE.white,
): void {
  const { ctx } = env;
  if (meta.cards.length === 0) {
    drawCardBack(ctx, x, y, d, d * 0.96);
    return;
  }
  const { sprite, label } = titledCard(meta);
  drawTile(ctx, env.atlas, sprite, label, x, y, d, tint);
}

function drawLabelChip(env: EffectEnv, label: string, x: number, y: number, color: string = PALETTE.white): void {
  const width = Math.min(240, Math.max(90, label.length * 18 + 32));
  box(env.ctx, x - width / 2, y - 16, width, 32, 16, 'rgba(12,25,46,0.78)', color, 1.5);
  text(env.ctx, label, x, y + 1, 16, color, width - 16);
}

export function paintEffect(meta: AnimMeta, progress: number, env: EffectEnv): void {
  const p = clamp01(progress);
  withCanvasState(env.ctx, () => {
    if (meta.cards.length && ['attack', 'skip', 'shuffle'].includes(meta.effect)) {
      paintPlay(p, env, meta);
      if (p < .24) return;
    }
    switch (meta.effect) {
      case 'deal':
        paintDeal(p, env, meta);
        break;
      case 'draw':
        paintDraw(p, env, meta);
        break;
      case 'turn':
        paintTurn(p, env, meta);
        break;
      case 'attack':
        paintAttack(p, env, meta);
        break;
      case 'skip':
        paintSkip(p, env, meta);
        break;
      case 'shuffle':
        paintShuffle(p, env);
        break;
      case 'give': {
        const from = env.seatOf(meta.sourcePlayerId);
        const to = env.landing ?? env.seatOf(meta.targetPlayerId);
        const point = bezier(from, env.layout.center, to, EASE.inOutCubic(progress));
        drawFlyingCard(env, meta, point.x, point.y, 66);
        break;
      }
      case 'favor':
        paintFavor(p, env, meta);
        break;
      case 'seeFuture':
        paintSeeFuture(p, env, meta);
        break;
      case 'bomb':
        paintBomb(p, env, meta);
        break;
      case 'boom':
        paintBoom(p, env, meta);
        break;
      case 'nope':
        paintNope(p, env, meta);
        break;
      case 'defuse':
        paintDefuse(p, env, meta);
        break;
      case 'insert':
        paintInsert(p, env, meta);
        break;
      case 'win':
        paintWin(p, env, meta);
        break;
      case 'clear':
        paintClear(p, env);
        break;
      case 'tap':
        paintTap(p, env);
        break;
      default:
        paintPlay(p, env, meta);
    }
  });
}

function paintPlay(p: number, env: EffectEnv, meta: AnimMeta): void {
  const from = env.launch ?? env.seatOf(meta.sourcePlayerId);
  const center = env.layout.center;
  if (meta.params.comboCount > 1) {
    const n = Math.min(5, meta.params.comboCount);
    const spread = EASE.outBack(seg(p, 0, .16)) * (1 - seg(p, .16, .26));
    const goal = meta.targetPlayerId ? env.seatOf(meta.targetPlayerId) : center;
    const fly = EASE.inOutCubic(seg(p, .26, .54));
    const pos = bezier(center, { x: (center.x + goal.x) / 2, y: center.y - 110 }, goal, fly);
    const intro = EASE.outCubic(seg(p, 0, .16));
    for (let i = 0; i < n; i++) {
      const offset = (i - (n - 1) / 2) * spread;
      const card = meta.cards[i];
      withLocal(env.ctx, from.x + (pos.x - from.x) * intro + offset * 80,
        from.y + (pos.y - from.y) * intro + Math.abs(offset) * 10, offset * .17, () => {
          env.ctx.globalAlpha = 1 - seg(p, .55, .7);
          drawFlyingCard(env, card ? { ...meta, cards: [card] } : meta, 0, 0, 80 + 24 * fly);
        });
    }
    const burst = seg(p, .5, .8);
    if (burst > 0) drawShockwave(env.ctx, { ...goal, radius: 16 + burst * 110,
      alpha: 1 - burst, color: PALETTE.gold, thickness: 5 });
    drawLabelChip(env, '×' + n + ' 组合', center.x, center.y + 78, PALETTE.gold);
    return;
  }
  const { ctx, layout } = env;
  const shade = .35 * (p < .78 ? EASE.outCubic(seg(p, 0, .2)) : 1 - EASE.outCubic(seg(p, .78, .92)));
  box(ctx, 0, 0, layout.logicalWidth, layout.logicalHeight, 0, `rgba(5,15,33,${shade})`);
  const enter = EASE.outCubic(seg(p, 0, .2));
  const out = EASE.inCubic(seg(p, .78, 1));
  const beat = .035 * Math.sin(Math.PI * seg(p, .2, .326)) + .07 * Math.sin(Math.PI * seg(p, .62, .78));
  const size = (104 + 78 * enter) * (1 + beat) * (1 - .55 * out);
  const approach = (t: number) => ({
    x: from.x + (center.x - from.x) * t,
    y: from.y + (center.y - from.y) * t - 28 * Math.sin(t * Math.PI),
  });
  if (!env.lowFx && p < .2) {
    for (let i = 2; i >= 1; i--) {
      const ghost = approach(EASE.outCubic(seg(p - .02 * i, 0, .2)));
      withCanvasState(ctx, () => {
        ctx.globalAlpha = .12 / i;
        box(ctx, ghost.x - size / 2, ghost.y - size / 2, size, size, size * .24, PALETTE.gold);
      });
    }
  }
  const pos = approach(enter);
  const x = pos.x + (layout.discardPile.x - center.x) * out;
  const y = pos.y + (layout.discardPile.y - center.y) * out - 20 * Math.sin(out * Math.PI);
  withLocal(ctx, x, y, (1 - enter) * .12 + out * .35, () => {
    ctx.globalAlpha = 1 - .85 * out;
    ctx.shadowColor = PALETTE.gold;
    ctx.shadowBlur = env.lowFx ? 0 : 22 * enter * (1 - out);
    drawFlyingCard(env, meta, 0, 0, size, PALETTE.gold);
  });
  if (p >= .62 && p < .9) {
    ctx.globalAlpha = 1 - seg(p, .78, .9);
    text(ctx, titledCard(meta).label, center.x, center.y + 116, 34, PALETTE.gold, layout.logicalWidth * .71, 9);
  }
}

function flight(env: EffectEnv, to: Point, t: number, sprite: number | null): void {
  const { ctx, layout } = env;
  const from = layout.drawPile;
  const at = (time: number) => {
    const u = EASE.outCubic(time);
    return {
      x: from.x + (to.x - from.x) * u,
      y: from.y - 7 + (to.y - from.y + 7) * u - 84 * Math.sin(time * Math.PI),
    };
  };
  if (!env.lowFx && t > .12) {
    for (let i = 1; i <= 3 && t > i * .075; i++) {
      const trail = at(t - i * .075);
      withCanvasState(ctx, () => {
        ctx.globalAlpha = .34 - .09 * i;
        box(ctx, trail.x - 4 + i, trail.y - 4 + i, 9 - i * 1.6, 9 - i * 1.6, 3, PALETTE.gold);
      });
    }
  }
  const pos = at(t);
  withLocal(ctx, pos.x, pos.y, .28 * Math.sin(t * Math.PI) * Math.sign(to.x - from.x), () => {
    const size = (82 + (sprite === null ? -34 : 28) * EASE.outCubic(t)) *
      (1 + .06 * Math.sin(Math.PI * seg(t, .8, 1)));
    if (sprite !== null && t > .5) drawSprite(ctx, env.atlas, sprite, 0, 0, size, 16, PALETTE.gold);
    else {
      box(ctx, -size / 2, -size / 2, size, size, 11, '#673ca7', PALETTE.gold, 3);
      text(ctx, '✦', 0, 0, size * .55, PALETTE.gold);
    }
  });
}

function paintDeal(p: number, env: EffectEnv, meta: AnimMeta): void {
  const players = env.scene.opponents.length + 1;
  for (let i = 0; i < meta.count; i++) {
    const t = (p * meta.duration - i * 70) / 320;
    if (t <= 0 || t >= 1) continue;
    const seat = i % players;
    const own = seat === 0 ? env.dealSlots?.[Math.floor(i / players)] : undefined;
    const target = seat === 0 ? own?.point ?? env.handCenter : env.seatOf(env.scene.opponents[seat - 1]?.id ?? null);
    flight(env, target, t, own?.sprite ?? null);
  }
}

function paintDraw(p: number, env: EffectEnv, meta: AnimMeta): void {
  if (p >= .9) return;
  const mine = meta.sourcePlayerId === env.scene.me.id && meta.cards[0]?.visibility === 'self';
  const target = mine && env.landing ? env.landing : env.seatOf(meta.sourcePlayerId);
  flight(env, target, p / .9, mine ? titledCard(meta).sprite : null);
}

function paintTurn(p: number, env: EffectEnv, meta: AnimMeta): void {
  const open = EASE.outCubic(seg(p, 0, 0.28));
  const close = EASE.inCubic(seg(p, 0.78, 1));
  const width = 540 * open * (1 - close);
  if (width < 2) return;
  const y = env.layout.portrait ? 300 : 268;
  const cx = env.layout.logicalWidth / 2;
  box(env.ctx, cx - width / 2, y - 26, width, 52, 26, 'rgba(17,32,54,0.92)', PALETTE.gold, 2);
  env.ctx.globalAlpha = open * (1 - close);
  const name = meta.params.mine ? '轮到你出牌' : `${env.scene.turn.currentName} 行动中`;
  text(env.ctx, name, cx, y, 22, PALETTE.gold, Math.max(40, width - 30));
  env.ctx.globalAlpha = 1;
}

function paintAttack(p: number, env: EffectEnv, meta: AnimMeta): void {
  const from = env.seatOf(meta.sourcePlayerId);
  const to = env.seatOf(meta.targetPlayerId);
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const reach = Math.hypot(to.x - from.x, to.y - from.y);
  const sweep = EASE.outCubic(seg(p, 0.1, 0.52));
  const hit = seg(p, 0.5, 0.66);
  line(env.ctx, from.x, from.y, from.x + Math.cos(angle) * reach * 0.5, from.y + Math.sin(angle) * reach * 0.5, PALETTE.gold, 2);
  const cx = from.x + Math.cos(angle) * reach * sweep;
  const cy = from.y + Math.sin(angle) * reach * sweep;
  const clawLength = 120 * (0.4 + 0.6 * sweep);
  drawClaw(env.ctx, { x: cx, y: cy, length: clawLength, color: '#ff9aa6', rotation: angle, gap: 22 * sweep, alpha: 1 - seg(p, 0.62, 0.9) });
  if (hit > 0) {
    drawHalo(env.ctx, { x: to.x, y: to.y, radius: 60 * hit, color: '#ff3b5c', alpha: 0.6 * (1 - hit) });
    drawShockwave(env.ctx, { x: to.x, y: to.y, radius: 20 + 46 * hit, color: PALETTE.gold, thickness: 3, alpha: 1 - hit });
    withLocal(env.ctx, to.x + 46, to.y - 34, 0, () => {
      box(env.ctx, -26, -16, 52, 32, 16, PALETTE.turnBadgeFill, PALETTE.gold, 2);
      text(env.ctx, '×2', 0, 1, 18, PALETTE.white, 46);
    });
  }
}

function paintSkip(p: number, env: EffectEnv, meta: AnimMeta): void {
  const to = env.seatOf(meta.targetPlayerId);
  const sweep = EASE.outCubic(seg(p, 0.16, 0.64));
  env.ctx.globalAlpha = 0.85 * (1 - seg(p, 0.72, 1));
  box(env.ctx, to.x - 64 - 70 + 140 * sweep, to.y - 15, 128, 30, 15, '#2fd6c4');
  env.ctx.globalAlpha = 1;
  if (sweep > 0.2) {
    text(env.ctx, 'SKIP', to.x, to.y - 1, 20, PALETTE.ink, 110);
    drawShockwave(env.ctx, {
      x: to.x,
      y: to.y,
      radius: 34 + 30 * sweep,
      color: '#76ffe2',
      thickness: 2,
      alpha: 1 - seg(p, 0.6, 1),
    });
  }
  drawLabelChip(env, '跳过', env.layout.logicalWidth - 140, 40, '#76ffe2');
}

function paintShuffle(p: number, env: EffectEnv): void {
  const c = env.layout.center;
  const split = seg(p, 0, 0.3);
  const interleave = seg(p, 0.28, 0.62);
  const merge = seg(p, 0.6, 0.82);
  const dx = 54 * split * (1 - merge * 0.6);
  for (let i = 0; i < 4; i += 1) {
    const offset = i < 2 ? -dx : dx;
    const y = c.y - 24 + i * 16 + Math.sin(Math.PI * interleave) * (i % 2 ? 18 : -18) * (i < 2 ? 1 : -1);
    box(env.ctx, c.x + offset - 38, y - 12, 76, 22, 8, '#233a5a', PALETTE.cardEdge[i % 3] ?? PALETTE.white, 1.5);
  }
  const spin = p * Math.PI * 2;
  env.ctx.globalAlpha = 0.9 * (1 - seg(p, 0.85, 1));
  withLocal(env.ctx, c.x, c.y - 66, spin, () => {
    env.ctx.beginPath();
    env.ctx.arc(0, 0, 20, 0.2, Math.PI * 1.5);
    env.ctx.strokeStyle = PALETTE.gold;
    env.ctx.lineWidth = 4;
    env.ctx.stroke();
    line(env.ctx, 16, -14, 26, -4, PALETTE.gold, 4);
  });
  env.ctx.globalAlpha = 1;
}

function paintFavor(p: number, env: EffectEnv, meta: AnimMeta): void {
  const from = env.seatOf(meta.sourcePlayerId);
  const to = env.seatOf(meta.targetPlayerId);
  const control = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - 90 };
  const t = EASE.outCubic(seg(p, 0.08, 0.56));
  const steps = env.lowFx ? 8 : 16;
  env.ctx.globalAlpha = 0.9;
  for (let i = 0; i <= steps; i += 1) {
    const q = (i / steps) * t;
    const point = bezier(from, control, to, q);
    drawDot(env.ctx, { x: point.x, y: point.y, radius: 3.5, color: PALETTE.gold, alpha: 0.5 });
  }
  env.ctx.globalAlpha = 1;
  const head = bezier(from, control, to, t);
  drawStar(env.ctx, { x: head.x, y: head.y, radius: 10, color: PALETTE.goldSoft, points: 4 });
  const burst = seg(p, 0.62, 0.86);
  if (burst > 0) {
    const rng = createSeedRng(31);
    const hearts = env.lowFx ? 4 : 9;
    for (let i = 0; i < hearts; i += 1) {
      const angle = rng() * Math.PI * 2;
      const radius = 16 + 52 * burst;
      drawHeart(env.ctx, {
        x: to.x + Math.cos(angle) * radius,
        y: to.y + Math.sin(angle) * radius * 0.7,
        size: 7 + rng() * 5,
        color: '#ff8ea6',
        rotation: angle,
        alpha: 1 - burst,
      });
    }
  }
}

function paintSeeFuture(p: number, env: EffectEnv, meta: AnimMeta): void {
  const dim = Math.min(1, seg(p, 0, 0.18)) * (1 - seg(p, 0.88, 1));
  box(env.ctx, 0, 0, env.layout.logicalWidth, env.layout.logicalHeight, 0, `rgba(6,9,26,${(0.62 * dim).toFixed(3)})`);
  const c = env.layout.center;
  const count = meta.cards.length > 0 ? meta.cards.length : 3;
  const gap = env.layout.portrait ? 118 : 132;
  const reveal = seg(p, 0.18, 0.62);
  for (let i = 0; i < count; i += 1) {
    const appear = clamp01((reveal - i * 0.12) / 0.7);
    if (appear <= 0) continue;
    const x = c.x + (i - (count - 1) / 2) * gap;
    const y = c.y - 30 + (1 - EASE.outCubic(appear)) * 50;
    const card = meta.cards[i];
    const d = 92;
    if (card) {
      drawTile(env.ctx, env.atlas, spriteIndexOf(card.key?.replace('cat:', '') ?? ''), card.label ?? '', x, y, d, PALETTE.gold);
    } else {
      drawCardBack(env.ctx, x, y, d, d * 0.96);
    }
  }
  if (meta.cards.length > 0 && reveal > 0.4) {
    drawLabelChip(env, '仅你可见', c.x, c.y + 92, '#b79cff');
  }
  const rng = createSeedRng(53);
  const stars = env.lowFx ? 6 : 14;
  for (let i = 0; i < stars; i += 1) {
    const angle = rng() * Math.PI * 2;
    const radius = 90 + rng() * 120;
    drawStar(env.ctx, {
      x: c.x + Math.cos(angle) * radius,
      y: c.y + Math.sin(angle) * radius * 0.6,
      radius: 3 + rng() * 3,
      color: '#c2a6ff',
      alpha: 0.6 * (1 - seg(p, 0.7, 1)),
    });
  }
}

function paintBomb(p: number, env: EffectEnv, meta: AnimMeta): void {
  const from = env.layout.drawPile;
  const center = env.layout.center;
  const t = EASE.outCubic(seg(p, 0, 0.2));
  const pos = bezier(from, { x: from.x, y: from.y - 80 }, center, t);
  const shade = env.ctx.createRadialGradient(center.x, center.y, 65, center.x, center.y, 560);
  shade.addColorStop(0, '#55001100');
  shade.addColorStop(1, '#920024dd');
  box(env.ctx, 0, 0, env.layout.logicalWidth, env.layout.logicalHeight, 0, shade);
  if (env.flash && p >= .25 && p < .32) {
    box(env.ctx, 0, 0, env.layout.logicalWidth, env.layout.logicalHeight, 0, 'rgba(255,243,206,.68)');
  }
  const shake = seg(p, 0.02, 0.25);
  const jitter = shake * (1 - seg(p, 0.9, 1)) * 4;
  withLocal(env.ctx, pos.x + Math.sin(p * 80) * jitter, pos.y + Math.cos(p * 74) * jitter, 0, () => {
    drawFlyingCard(env, meta, 0, 0, 118 + 72 * t, '#ff9aa6');
  });
  if (shake > 0) {
    drawShockwave(env.ctx, {
      x: center.x,
      y: center.y,
      radius: 46 + 26 * shake,
      color: '#ff6b7f',
      thickness: 2 + 1.5 * shake,
      alpha: 0.5 * (1 - seg(p, 0.8, 1)),
    });
    drawLabelChip(env, '炸弹猫', center.x, center.y + 84, '#ff9aa6');
  }
}

function paintBoom(p: number, env: EffectEnv, meta: AnimMeta): void {
  const c = env.layout.center;
  const isEliminate = meta.type === 'eliminate';
  const rng = createSeedRng(17);
  if (env.flash) {
    const flashAlpha = 1 - seg(p, 0, 0.085);
    if (flashAlpha > 0.01) {
      box(env.ctx, 0, 0, env.layout.logicalWidth, env.layout.logicalHeight, 0, `rgba(255,246,220,${(0.72 * flashAlpha).toFixed(3)})`);
    }
  }
  const rays = particleCount('bombRay', env.lowFx);
  const rayProgress = EASE.outExpo(seg(p, 0.02, 0.5));
  for (let i = 0; i < rays; i += 1) {
    const angle = (i / rays) * Math.PI * 2 + 0.3;
    drawRay(env.ctx, {
      x: c.x,
      y: c.y,
      angle,
      length: 40 + 240 * rayProgress,
      color: i % 3 === 0 ? '#ffd86b' : '#ff8a6b',
      width: 3 + (i % 4),
      alpha: 0.85 * (1 - seg(p, 0.5, 0.95)),
    });
  }
  const particles = particleCount('boom', env.lowFx);
  const burst = EASE.outCubic(seg(p, 0.05, 0.8));
  for (let i = 0; i < particles; i += 1) {
    const angle = rng() * Math.PI * 2;
    const speed = 60 + rng() * 190;
    const radius = 12 + speed * burst;
    const x = c.x + Math.cos(angle) * radius;
    const y = c.y + Math.sin(angle) * radius * 0.78;
    const alpha = 1 - seg(p, 0.55, 1);
    if (i % 5 === 0) drawStar(env.ctx, { x, y, radius: 5 + rng() * 5, color: '#ffd86b', alpha, rotation: angle });
    else if (i % 3 === 0) drawShard(env.ctx, { x, y, size: 4 + rng() * 5, color: '#ff8a6b', rotation: angle, alpha });
    else drawDot(env.ctx, { x, y, radius: 2 + rng() * 4, color: '#ffd86b', alpha });
  }
  drawShockwave(env.ctx, {
    x: c.x,
    y: c.y,
    radius: 30 + 190 * burst,
    color: PALETTE.gold,
    thickness: 4 * (1 - burst) + 1,
    alpha: 1 - burst,
  });
  if (isEliminate) {
    const origin = env.seatOf(meta.sourcePlayerId);
    const count = Math.min(env.lowFx ? 3 : 8, meta.count);
    for (let i = 0; i < count; i++) {
      const t = seg(p, 0.36 + i * 0.035, 0.74 + i * 0.035);
      if (t <= 0 || t >= 1) continue;
      const pos = bezier(origin, c, env.layout.discardPile, EASE.inOutCubic(t));
      withLocal(env.ctx, pos.x, pos.y, t * Math.PI, () => {
        env.ctx.globalAlpha = 1 - seg(t, 0.7, 1);
        drawCardBack(env.ctx, 0, 0, 40, 44);
      });
    }
    const stamp = EASE.outBack(seg(p, 0.45, 0.75));
    if (stamp > 0) {
      const target = env.seatOf(meta.sourcePlayerId);
      const scale = 1.8 - 0.8 * stamp;
      withLocal(env.ctx, target.x, target.y + 36, -0.12, () => {
        env.ctx.scale(scale, scale);
        env.ctx.globalAlpha = Math.min(1, stamp * 1.4);
        box(env.ctx, -38, -18, 76, 36, 8, PALETTE.deadStampFill, PALETTE.gold, 2);
        text(env.ctx, '淘汰', 0, 1, 20, PALETTE.white, 70);
      });
    }
  }
}

function paintNope(p: number, env: EffectEnv, meta: AnimMeta): void {
  const c = env.layout.center;
  const appear = EASE.outBack(seg(p, 0.06, 0.4));
  if (appear <= 0) return;
  const d = 96 * appear;
  env.ctx.globalAlpha = 0.9;
  if (meta.cards.length > 0) drawFlyingCard(env, meta, c.x, c.y - 20, d, '#9a8fa8');
  else drawCardBack(env.ctx, c.x, c.y - 20, d, d * 0.96);
  env.ctx.globalAlpha = 1;
  const slash = seg(p, 0.34, 0.62);
  if (slash > 0) {
    line(env.ctx, c.x - 54, c.y - 66, c.x - 54 + 108 * slash, c.y - 66 + 92 * slash, '#ff3b5c', 7);
  }
  if (slash > 0.5) {
    const hit = seg(p, .48, .85);
    drawShockwave(env.ctx, { ...c, radius: 45 + hit * 76, thickness: 5, color: '#ff4974', alpha: 1 - hit });
    drawLabelChip(env, '休想', c.x, c.y + 62 - 45 * (1 - EASE.outBack(seg(p,.48,.7))), '#ff8ea6');
  }
}

function paintDefuse(p: number, env: EffectEnv, meta: AnimMeta): void {
  const c = env.layout.center;
  const d = 96;
  drawFlyingCard(env, meta, c.x, c.y, d, '#84efc5');
  const scan = seg(p, 0.1, 0.52);
  for (let i = 0; i < (env.lowFx ? 8 : 24); i++) {
    const angle = i * 2.4;
    const r = 36 + (1 - scan) * (105 + i % 4 * 20);
    drawDot(env.ctx, { x: c.x + Math.cos(angle) * r, y: c.y + Math.sin(angle) * r,
      radius: 4, color: '#ffe79c', alpha: 1 - scan });
  }
  const pulse = seg(p, .46, .8);
  if (pulse > 0) drawShockwave(env.ctx, { ...c, radius: 36 + 122 * pulse,
    color: '#84efc5', thickness: 5, alpha: 1 - pulse });
  if (scan > 0) {
    const y = c.y - d * 0.5 + d * scan;
    line(env.ctx, c.x - d * 0.52, y, c.x + d * 0.52, y, '#84efc5', 3);
    drawHalo(env.ctx, { x: c.x, y, radius: 40, color: '#84efc5', alpha: 0.35 * (1 - scan) });
  }
  const stamp = EASE.outBack(seg(p, 0.54, 0.74));
  if (stamp > 0) {
    withLocal(env.ctx, c.x, c.y + 54, -0.08, () => {
      env.ctx.scale(stamp, stamp);
      box(env.ctx, -62, -18, 124, 36, 9, PALETTE.safeFill, '#84efc5', 2);
      text(env.ctx, 'DEFUSED', 0, 1, 19, PALETTE.white, 112);
    });
  }
}

function paintInsert(p: number, env: EffectEnv, meta: AnimMeta): void {
  const c = env.layout.center;
  const pile = env.layout.drawPile;
  const t = EASE.inOutCubic(seg(p, 0.08, 0.72));
  const gap = Math.sin(Math.PI * t) * 32;
  for (let i = 0; i < 8; i++) {
    drawCardBack(env.ctx, pile.x + (i < 4 ? -gap : gap), pile.y - i * 3 - (i >= 4 ? gap : 0), 86, 82);
  }
  const pos = bezier(c, { x: c.x, y: c.y - 90 }, pile, t);
  env.ctx.globalAlpha = 0.95 * (1 - seg(p, 0.82, 1));
  drawFlyingCard(env, meta, pos.x, pos.y, 80, PALETTE.gold);
  env.ctx.globalAlpha = 1;
  if (t > 0.6) drawLabelChip(env, '秘密放回', pile.x, pile.y + 92, PALETTE.gold);
}

function paintWin(p: number, env: EffectEnv, meta: AnimMeta): void {
  const ease = EASE.outCubic(seg(p, 0, 0.5));
  box(env.ctx, 0, 0, env.layout.logicalWidth, env.layout.logicalHeight, 0, `rgba(5,15,33,${(0.9 * ease).toFixed(3)})`);
  const from = env.seatOf(meta.sourcePlayerId);
  const cx = env.layout.logicalWidth / 2;
  const cy = env.layout.portrait ? 330 : 205;
  const x = from.x + (cx - from.x) * ease;
  const y = from.y + (cy - from.y) * ease;
  const d = 74 + 76 * ease;
  const avatarId = env.scene.opponents.find((op) => op.id === meta.sourcePlayerId)?.avatarIndex ?? avatarForSeat(env.scene.me.seat);
  drawHalo(env.ctx, { x, y, radius: d * 0.9, color: PALETTE.goldGlow, alpha: 0.55 * ease });
  drawSprite(env.ctx, env.atlas, avatarId, x, y, d, d * 0.5, PALETTE.gold);
  box(env.ctx, cx - 96, cy + 58, 192, 34, 17, 'rgba(255,216,107,0.16)');
  const word = 'WINNER';
  for (let i = 0; i < word.length; i += 1) {
    const lt = seg(p, 0.15 + i * 0.06, 0.34 + i * 0.06);
    if (lt <= 0) continue;
    const scale = EASE.outBack(lt);
    withLocal(env.ctx, cx - 105 + i * 42, cy + 130, 0, () => {
      env.ctx.scale(scale, scale);
      text(env.ctx, word[i] ?? '', 0, 0, 46, PALETTE.gold, 60, 9);
    });
  }
  const name = env.scene.winnerName ?? '对局结束';
  text(env.ctx, name ? `${name} 获胜` : '对局结束', cx, cy + 176, 22, PALETTE.white, 500, 5);
}

function paintClear(p: number, env: EffectEnv): void {
  const c = env.layout.center;
  const rng = createSeedRng(23);
  const stars = env.lowFx ? 5 : 12;
  for (let i = 0; i < stars; i += 1) {
    const x = c.x + (rng() - 0.5) * 360;
    const baseY = c.y + (rng() - 0.5) * 120;
    drawStar(env.ctx, {
      x,
      y: baseY - 40 * p,
      radius: 3 + rng() * 4,
      color: PALETTE.goldSoft,
      alpha: 0.7 * (1 - p),
    });
  }
}

function paintTap(p: number, env: EffectEnv): void {
  const c = env.handCenter;
  drawShockwave(env.ctx, { x: c.x, y: c.y - 40, radius: 10 + 50 * p, color: PALETTE.goldSoft, thickness: 2, alpha: 1 - p });
}
