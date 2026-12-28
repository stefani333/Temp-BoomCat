import { paintBombSequence } from './bombSequence';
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
  drawShockwave,
  drawStar,
  createSeedRng,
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
      case 'give':
        paintTransfer(p, env, meta);
        break;
      case 'favor':
        paintFavor(p, env, meta);
        break;
      case 'seeFuture':
        paintSeeFuture(p, env, meta);
        break;
      case 'bomb':
      case 'defuse':
      case 'boom':
        paintBombSequence(p, env, meta);
        break;
      case 'nope':
        paintNope(p, env, meta);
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
    const { ctx } = env;
    const glow = seg(p, .04, .24) * (1 - seg(p, .24, .3));
    if (glow > 0) drawShockwave(ctx, { ...center, radius: 92 + 10 * Math.sin(p * 34),
      alpha: .5 * glow, color: PALETTE.gold, thickness: 4 });
    const intro = EASE.outCubic(seg(p, 0, .16));
    if (p < .3) {
      for (let i = 0; i < n; i++) {
        const offset = (i - (n - 1) / 2) * spread;
        const card = meta.cards[i];
        withLocal(ctx, from.x + (center.x - from.x) * intro + offset * 80,
          from.y + (center.y - from.y) * intro + Math.abs(offset) * 10, offset * .17, () => {
            ctx.globalAlpha = 1 - seg(p, .24, .3);
            ctx.shadowColor = PALETTE.gold;
            ctx.shadowBlur = env.lowFx ? 0 : 18 * glow;
            drawFlyingCard(env, card ? { ...meta, cards: [card] } : meta, 0, 0, 80 + 24 * intro);
          });
      }
    }
    const fly = EASE.inOutCubic(seg(p, .24, .5));
    if (fly > 0 && fly < 1) {
      const arc = Math.sin(fly * Math.PI);
      withLocal(ctx, center.x + (goal.x - center.x) * fly,
        center.y + (goal.y - center.y) * fly - 42 * arc, .22 * arc, () => {
          ctx.shadowColor = PALETTE.gold;
          ctx.shadowBlur = env.lowFx ? 0 : 24 * arc;
          if (n > 2 && !env.lowFx) {
            for (let i = 2; i >= 1; i--) {
              ctx.globalAlpha = .5 / i;
              drawFlyingCard(env, meta, -i * 7, i * 5, 92, PALETTE.gold);
            }
          }
          ctx.globalAlpha = 1;
          drawFlyingCard(env, meta, 0, 0, 96 + 6 * fly, PALETTE.gold);
        });
    }
    const hit = n === 5 ? 0 : seg(p, .46, .7);
    if (hit > 0 && hit < 1) {
      const r = 26 + 56 * EASE.outCubic(hit);
      drawShockwave(ctx, { ...goal, radius: r - 10 * EASE.outCubic(hit), alpha: 1 - hit,
        color: '#fff6cf', thickness: 5 * (1 - hit) + 1 });
      if (env.flash) drawDot(ctx, { ...goal, radius: 46, color: '#ff4b5c', alpha: .28 * (1 - hit) });
      for (let i = 0; i < 8; i += env.lowFx ? 2 : 1) {
        const a = i * .785 + .2;
        drawStar(ctx, { x: goal.x + Math.cos(a) * r, y: goal.y + Math.sin(a) * r,
          radius: 8, points: 4, color: PALETTE.gold, alpha: 1 - hit });
      }
    }
    ctx.globalAlpha = seg(p, .16, .34) * (1 - seg(p, .86, 1));
    text(ctx, '×' + n + ' 组合', center.x, center.y + 85, 20, PALETTE.gold, 300, 5);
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

function paintTransfer(p: number, env: EffectEnv, meta: AnimMeta): void {
  const { ctx } = env;
  const from = env.seatOf(meta.sourcePlayerId);
  const mine = meta.targetPlayerId === env.scene.me.id && meta.cards[0]?.visibility === 'self';
  const to = mine && env.landing ? env.landing : env.seatOf(meta.targetPlayerId);
  const control = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - 86 };
  const t = seg(p, 0, .9);
  if (t < 1) {
    const u = EASE.outCubic(t);
    const arc = Math.sin(u * Math.PI);
    if (!env.lowFx) {
      for (let i = 3; i > 0; i--) {
        const trail = bezier(from, control, to, EASE.outCubic(Math.max(0, t - i * .04)));
        drawDot(ctx, { ...trail, radius: 5 - i, color: PALETTE.gold, alpha: .3 - .08 * i });
      }
    }
    const pos = bezier(from, control, to, u);
    withLocal(ctx, pos.x, pos.y, .3 * arc * Math.sign(to.x - from.x || 1), () => {
      ctx.shadowColor = PALETTE.gold;
      ctx.shadowBlur = env.lowFx ? 0 : 18 * arc;
      const size = 56 + 26 * u;
      const sprite = mine ? titledCard(meta).sprite : null;
      if (sprite !== null) drawSprite(ctx, env.atlas, sprite, 0, 0, size, size * .24, PALETTE.gold);
      else drawCardBack(ctx, 0, 0, size, size);
    });
  }
  const land = seg(p, .76, 1);
  if (land > 0) drawShockwave(ctx, { ...to, radius: 16 + 42 * EASE.outCubic(land),
    alpha: .8 * (1 - land), thickness: 4, color: '#fff6cf' });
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
