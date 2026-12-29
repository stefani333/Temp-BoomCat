import { insertion } from './insertion';
import { paintAction } from './actionSequence';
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
  drawDot,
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
import { box, drawCardBack, drawSprite, drawTile, text, withLocal } from './primitives';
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

export function paintEffect(meta: AnimMeta, progress: number, env: EffectEnv): void {
  const p = clamp01(progress);
  withCanvasState(env.ctx, () => {
    if (meta.cards.length && ['attack', 'skip', 'shuffle'].includes(meta.effect)) {
      paintPlay(p, env, meta);
      if (p >= .2 && p < .62) paintAction(seg(p, .2, .62), env, meta);
      return;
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
      case 'skip':
      case 'shuffle':
      case 'favor':
      case 'seeFuture':
      case 'nope':
        paintAction(p, env, meta);
        break;
      case 'give':
        paintTransfer(p, env, meta);
        break;
      case 'bomb':
      case 'defuse':
      case 'boom':
        paintBombSequence(p, env, meta);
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
  const source = env.seatOf(meta.sourcePlayerId);
  if (p < .46) {
    drawShockwave(ctx, { ...source, radius: 36 + 12 * EASE.outCubic(seg(p, 0, .46)),
      alpha: 1 - seg(p, .18, .46), color: PALETTE.gold, thickness: 4 });
  }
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
    if (meta.effect === 'shuffle' && p < .62) {
      ctx.globalAlpha *= 1 - seg(p, .284, .3932);
    }
    drawFlyingCard(env, meta, 0, 0, size, PALETTE.gold);
  });
  const captionStart = meta.effect === 'play' ? .18 : .62;
  if (p >= captionStart && p < .9) {
    ctx.globalAlpha = seg(p, captionStart, captionStart + .06) * (1 - seg(p, .78, .9));
    text(ctx, titledCard(meta).label, center.x, center.y + 116, 21, PALETTE.white, layout.logicalWidth * .71, 5);
  }
}

function paintTransfer(p: number, env: EffectEnv, meta: AnimMeta): void {
  const { ctx } = env;
  const recover = meta.type === 'recover';
  const returned = recover && meta.count === 3;
  const from = recover ? (returned ? env.layout.center : env.layout.discardPile) : env.seatOf(meta.sourcePlayerId);
  if (recover) {
    withCanvasState(ctx, () => {
      ctx.globalAlpha = 1 - seg(p, .75, 1);
      text(ctx, meta.params.labels[0] ?? '', env.layout.center.x, env.layout.center.y + 82, 23, PALETTE.gold, 320, 4);
    });
  }
  const mine = meta.targetPlayerId === env.scene.me.id && meta.cards[0]?.visibility === 'self';
  const to = mine && env.landing ? env.landing : env.seatOf(meta.targetPlayerId);
  if (!recover) {
    const { logicalWidth, logicalHeight } = env.layout;
    const lift = EASE.outCubic(seg(p, .15, .38));
    const flip = seg(p, .45, .65);
    const fly = EASE.inOutCubic(seg(p, .65, .96));
    const peak = Math.min(logicalHeight * .38, logicalWidth * .36);
    const margin = peak / 2 + 18;
    const hover = {
      x: Math.min(logicalWidth - margin, Math.max(margin, from.x)),
      y: from.y > margin + 68 ? from.y - margin - 48 : from.y + margin + 48,
    };
    const start = {
      x: from.x + (hover.x - from.x) * lift,
      y: from.y + (hover.y - from.y) * lift - 6 * Math.sin(lift * Math.PI + p * 14),
    };
    const pos = bezier(start, {
      x: (start.x + to.x) / 2, y: Math.max(margin, Math.min(start.y, to.y) - 96),
    }, to, fly);
    withLocal(ctx, from.x + 22, from.y - 20, -.24, () => {
      const pop = EASE.outBack(seg(p, 0, .15)) * (1 - fly);
      ctx.scale(pop, pop);
      for (const [width, color] of [[13, '#281923'], [9, '#ff7ea9']] as const) {
        ctx.beginPath();
        ctx.arc(0, 0, 10.5, 0, Math.PI * 2);
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.stroke();
      }
      for (let i = 0; i < 8; i++) {
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = ['#fff', '#ffe073', '#84f4db'][i % 3]!;
        ctx.fillRect(-2, -12, 4, 2);
      }
    });
    if (lift > 0 && fly < 1) withLocal(ctx, pos.x, pos.y, .2 * Math.sin(Math.PI * fly), () => {
      const size = (48 + (peak - 48) * lift) * (1 - fly) + 78 * fly;
      const half = size / 2;
      ctx.globalAlpha *= seg(p, .15, .2);
      ctx.scale(Math.max(.025, Math.abs(Math.cos(Math.PI * flip))), 1);
      box(ctx, -half - 4, -half - 4, size + 8, size + 8, size * .22, '#fff', PALETTE.ink, 3);
      const sprite = flip > .5 && (mine || meta.cards[0]?.visibility === 'public')
        ? titledCard(meta).sprite : null;
      if (sprite !== null) drawSprite(ctx, env.atlas, sprite, 0, 0, size);
      else {
        drawCardBack(ctx, 0, 0, size, size);
        if (flip > .5) text(ctx, '?', 0, 0, size * .45, '#fff', size, 4);
      }
      if (!env.lowFx && flip > .5 && flip < 1) {
        ctx.fillStyle = 'rgba(255,255,255,.35)';
        ctx.fillRect((size - 26) * (2 * flip - 1) - half, -size * .4, 26, size * .8);
      }
    });
    const arrival = seg(p, .87, 1);
    if (arrival > 0) drawShockwave(ctx, { ...to, radius: 24 + 36 * arrival,
      alpha: Math.sin(Math.PI * arrival), thickness: 4, color: '#fff' });
    return;
  }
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
      if (returned) {
        for (const dir of [-1, 1]) {
          const spread = 1 - u;
          withLocal(ctx, dir * 68 * spread, 8 * spread, dir * .2 * spread, () => {
            drawCardBack(ctx, 0, 0, size, size);
          });
        }
      }
      const sprite = mine ? titledCard(meta).sprite : null;
      if (sprite !== null) drawSprite(ctx, env.atlas, sprite, 0, 0, size, size * .24, PALETTE.gold);
      else drawCardBack(ctx, 0, 0, size, size);
    });
  }
  const land = seg(p, .76, 1);
  if (land > 0) drawShockwave(ctx, { ...to, radius: 16 + 42 * EASE.outCubic(land),
    alpha: .8 * (1 - land), thickness: 4, color: '#fff6cf' });
}

function flight(env: EffectEnv, to: Point, t: number, sprite: number | null, sparkle = false): void {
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
        if (sparkle) {
        drawStar(ctx, { ...trail, radius: 9 - i * 1.6, points: 4, color: PALETTE.white, alpha: .9 - .17 * i });
        return;
      }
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
  if (p >= 1) return;
  const { ctx, layout } = env;
  const pile = layout.drawPile;
  const elapsed = p * meta.duration;
  const remaining = meta.duration - elapsed;
  const beat = (elapsed % 70) / 70;
  if (elapsed < meta.count * 70) {
    const pulse = EASE.outBack(seg(beat, 0, .45)) * (1 - seg(beat, .45, 1));
    const stack = env.scene.piles.draw + meta.count - Math.max(0, Math.floor((elapsed - 320) / 70) + 1);
    const zoom = 1 + .14 * Math.sin(Math.PI * Math.min(1, p / .9));
    withLocal(ctx, pile.x, pile.y, -.045, () => {
      ctx.scale(zoom, zoom);
      drawCardBack(ctx, -.24 * (stack - 1), -.87 * (stack - 1), 90 + pulse * 5, 88 + pulse * 5);
    });
  }
  if (!env.lowFx && remaining < 260) {
    const u = 1 - remaining / 260;
    const x = (layout.logicalWidth + 400) * u - 200;
    const sheen = ctx.createLinearGradient(x, 0, x + 95, 35);
    sheen.addColorStop(0, 'rgba(255,240,180,0)');
    sheen.addColorStop(.5, 'rgba(255,240,180,.12)');
    sheen.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, layout.logicalWidth, layout.logicalHeight);
  }
  const players = env.scene.opponents.length + 1;
  for (let i = 0; i < meta.count; i++) {
    const t = (p * meta.duration - i * 70) / 320;
    if (t <= 0 || t >= 1) continue;
    const seat = i % players;
    const own = seat === 0 ? env.dealSlots?.[Math.floor(i / players)] : undefined;
    const target = seat === 0 ? own?.point ?? env.handCenter : env.seatOf(env.scene.opponents[seat - 1]?.id ?? null);
    if (t < .42) {
      const rng = createSeedRng(851 + i);
      const u = t / .42;
      for (let j = 0; j < (env.lowFx ? 1 : 3); j++) {
        const dx = (j % 2 ? -1 : 1) * (28 + rng() * 58);
        withLocal(ctx, pile.x + dx * u, pile.y - 32 - u * (32 + rng() * 40) + 24 * u * u, u * 3, () => {
          ctx.globalAlpha = 1 - u;
          box(ctx, -3, -3, 6, 6, 1, PALETTE.gold);
        });
      }
    }
    const lift = seat === 0 ? 6 * Math.sin(Math.PI * seg(t, .8, 1)) : 0;
    flight(env, { x: target.x, y: target.y - lift }, t, own?.sprite ?? null);
  }
  const intro = Math.min(820, meta.duration * .72);
  if (env.scene.turn.number === 1 && remaining < intro) paintTurn(1 - remaining / intro, env, meta);
}

function paintDraw(p: number, env: EffectEnv, meta: AnimMeta): void {
  if (p >= .9) return;
  const mine = meta.sourcePlayerId === env.scene.me.id && meta.cards[0]?.visibility === 'self';
  const target = mine && env.landing ? env.landing : env.seatOf(meta.sourcePlayerId);
  if (p > .72) {
    const hit = seg(p, .72, .9);
    drawShockwave(env.ctx, { ...target, radius: (mine ? 50 : 25) + 14 * hit,
      color: PALETTE.white, alpha: Math.sin(Math.PI * hit), thickness: 3 });
  }
  flight(env, target, p / .9, mine ? titledCard(meta).sprite : null, true);
}

function paintTurn(p: number, env: EffectEnv, meta: AnimMeta): void {
  const { ctx, layout } = env;
  if (env.scene.turn.number === 1 && (meta.effect === 'deal' || meta.type === 'turn')) {
    const { scene } = env;
    const cx = layout.logicalWidth / 2;
    const cy = layout.portrait ? 210 : 106;
    const alpha = seg(p, 0, .14) * (1 - seg(p, .82, 1));
    const avatar = scene.turn.mine ? avatarForSeat(scene.me.seat) : scene.opponents.find(op => op.current)?.avatarIndex;
    drawHalo(ctx, { x: cx, y: cy, radius: 248, color: '#ffac36', alpha: .65 * alpha });
    const rng = createSeedRng(723);
    for (let i = 0; i < (env.lowFx ? 8 : 24); i++) {
      const side = i % 2 ? -1 : 1;
      const x = cx + side * (106 + rng() * (cx - 110)) + 14 * Math.sin(p * 7 + i);
      withLocal(ctx, x, p * (cy + 150) - rng() * 100, i + p * 6, () => {
        ctx.globalAlpha = alpha;
        box(ctx, -3, -7, 6, 14, 1, i % 3 ? PALETTE.gold : '#ff6861');
      });
    }
    withLocal(ctx, cx, cy, 0, () => {
      ctx.globalAlpha = alpha;
      const scale = .6 + .4 * EASE.outBack(seg(p, 0, .34));
      ctx.scale(scale, scale);
      box(ctx, -137, -42, 274, 84, 22, '#53243a', PALETTE.gold, 5);
      if (avatar !== undefined) drawSprite(ctx, env.atlas, avatar, -87, 0, 72, 19, PALETTE.gold);
      Array.from('开局先手').forEach((char, i) => {
        const pop = EASE.outBack(seg(p, i * .055, .24 + i * .055));
        text(ctx, char, -12 + i * 34, -14 + 18 * (1 - pop), 29, PALETTE.gold, 32, 5);
      });
      ctx.globalAlpha *= seg(p, .18, .34);
      text(ctx, scene.turn.currentName, 39, 18, 21, PALETTE.white, 164);
    });
    return;
  }
  const mine = meta.params.mine;
  const enter = EASE.outCubic(seg(p, 0, .25));
  const exit = EASE.inCubic(seg(p, .76, 1));
  const width = mine ? layout.logicalWidth + 32 : Math.min(360, layout.logicalWidth - 32);
  const h = mine ? 76 : 46;
  const y = layout.portrait ? 300 : 268;
  const offset = env.lowFx ? 0 : (enter - 1 + exit) * 66;
  withLocal(ctx, layout.logicalWidth / 2 + offset, y, mine ? -.035 : 0, () => {
    ctx.globalAlpha = enter * (1 - exit);
    box(ctx, -width / 2, -h / 2 + 5, width, h, 12, PALETTE.ink);
    box(ctx, -width / 2, -h / 2, width, h, 12, mine ? '#ffebaa' : PALETTE.ink, PALETTE.gold, 3);
    if (mine) {
      for (let x = 124; x < width / 2 - 20; x += 26) {
        for (const side of [-1, 1]) {
          withLocal(ctx, x * side, 0, .34, () => box(ctx, -6, -34, 12, 68, 2, '#ffd467'));
        }
      }
      text(ctx, '轮到你出牌', 0, 0, 34, PALETTE.ink, Math.min(width - 48, 210));
    } else {
      text(ctx, `${env.scene.turn.currentName} 行动中`, 0, 0, 21, PALETTE.gold, width - 32);
    }
  });
}

function paintInsert(p: number, env: EffectEnv, meta: AnimMeta): void {
  const {ctx,layout}=env;
  const n = Math.max(0, env.scene.piles.draw - 1);
  const index = meta.params.mine ? meta.params.localInsertIndex : undefined;
  const scale = Math.min(layout.logicalWidth / (layout.portrait ? 490 : 1060), layout.logicalHeight / 510);
  const x = layout.logicalWidth / 2 - (layout.portrait ? 245 : 530) * scale;
  const y = layout.logicalHeight / 2 - 255 * scale;
  box(ctx,0,0,layout.logicalWidth,layout.logicalHeight,0,'#040f20');
  ctx.translate(x,y);
  ctx.scale(scale,scale);
  insertion(ctx,env.atlas,n,Math.min(n,index ?? Math.floor(n / 2)),p);
  const cx = layout.portrait ? 245 : 741;
  const cy = layout.portrait ? 515 : 220;
  if (!layout.portrait) box(ctx,464,28,554,454,30,'#10263bed','#507687',2);
  text(ctx,index === undefined ? '秘密放回' : '从牌顶数第 ' + (index + 1) + ' 张',cx,cy,32,PALETTE.gold);
  text(ctx,p > .84 ? '已放回牌堆' : '正在放回…',cx,cy+68,28,'#85ffcf');
}

function paintWin(p: number, env: EffectEnv, meta: AnimMeta): void {
  const { ctx, scene, layout, lowFx } = env;
  const { logicalWidth: w, logicalHeight: h } = layout;
  const cx = w / 2;
  const alpha = EASE.outCubic(seg(p, 0, .2));
  ctx.globalAlpha = alpha;
  const bg = ctx.createRadialGradient(cx, h * .45, 0, cx, h * .45, Math.hypot(w, h) * .6);
  bg.addColorStop(0, '#92232a');
  bg.addColorStop(.55, '#6e1414');
  bg.addColorStop(1, '#3a0b0b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  const rng = createSeedRng(129);
  for (let i = 0; i < (lowFx ? 6 : 24); i++) {
    const light = { x: rng() * w, y: rng() * h - p * 46, radius: 10 + rng() * 44,
      alpha: (.08 + rng() * .08) * alpha, color: PALETTE.gold };
    if (lowFx) drawDot(ctx, light);
    else drawHalo(ctx, light);
  }
  for (const layer of [0, 1]) {
    const step = lowFx ? 90 : 48;
    ctx.fillStyle = layer ? '#ffac32' : '#ed4921';
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = -step; x < w; x += step) {
      const tip = h - 76 + 32 * layer + 14 * Math.sin(x + p * 9);
      ctx.lineTo(x, h - 12);
      ctx.quadraticCurveTo(x + step * .55, h - 28, x + step * .65, tip);
      ctx.quadraticCurveTo(x + step * .96, tip + 21, x + step, h - 12);
    }
    ctx.lineTo(w, h);
    ctx.fill();
  }
  const unit = Math.min(w / 470, h / 500, 1.2);
  withLocal(ctx, cx, h * .48, 0, () => {
    ctx.scale(unit, unit);
    Array.from('WINNER').forEach((letter, i) => {
      const pop = EASE.outBack(seg(p, i * .033, .19 + i * .033));
      if (!pop) return;
      withLocal(ctx, (i - 2.5) * 65, -161 + (i - 2.5) ** 2 * 2, (i - 2.5) * .046, () => {
        ctx.scale(pop, pop);
        text(ctx, letter, 0, 0, 96, PALETTE.white, 68, 12);
      });
    });
    // 公开场景只提供冠军，不能用座次推断淘汰顺序。
    const rise = EASE.outBack(seg(p, .1, .56));
    ctx.translate(0, (1 - rise) * 320);
    ctx.lineWidth = 6;
    ctx.strokeStyle = PALETTE.ink;
    ctx.fillStyle = '#ffc93c';
    ctx.beginPath();
    ctx.moveTo(-78, 50);
    ctx.lineTo(78, 50);
    ctx.lineTo(78, 222);
    ctx.lineTo(0, 191);
    ctx.lineTo(-78, 222);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    box(ctx, -64, 61, 128, 119, 8, '#ed8827', '#fff1ae', 3);
    text(ctx, '1ST', 0, 139, 48, PALETTE.white, 104, 9);
    const avatar = meta.sourcePlayerId === scene.me.id ? avatarForSeat(scene.me.seat)
      : scene.opponents.find(op => op.id === meta.sourcePlayerId)?.avatarIndex;
    if (avatar !== undefined) {
      const size = 64 + 96 * EASE.outBack(seg(p, .23, .63));
      drawSprite(ctx, env.atlas, avatar, 0, 64 - size / 2, size, 32, PALETTE.gold);
    }
    box(ctx, -149, 48, 298, 52, 13, '#542135', PALETTE.gold, 5);
    text(ctx, scene.winnerName ? scene.winnerName + ' 获胜' : '对局结束', 0, 74, 26, PALETTE.white, 266);
  });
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
