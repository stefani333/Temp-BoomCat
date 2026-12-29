import { EASE, seg } from '../../visual/animation';
import { PALETTE } from '../../visual/tokens';
import { box, line, text, drawSprite, drawTile, drawCardBack, withLocal } from './primitives';
import { spriteIndexOf } from './atlas';
import type { EffectEnv } from './effects';
import type { AnimMeta } from '../../visual/anim/meta';

// V8 fxCore uses a 1060 × 510 stage. Map real seats back into that coordinate system.
export function paintAction(p: number, env: EffectEnv, meta: AnimMeta): void {
  const { ctx: C, layout } = env;
  const { gold, ink } = PALETTE;
  const k = meta.effect;
  const scale = Math.min(1, layout.logicalWidth / 650);
  const left = layout.center.x - 530 * scale,
    top = layout.center.y - 205 * scale;
  C.translate(left, top);
  C.scale(scale, scale);
  const seat = env.seatOf(meta.targetPlayerId ?? meta.sourcePlayerId);
  const x = (seat.x - left) / scale,
    y = (seat.y - top) / scale;
  function paw(x: number, y: number, angle: number, k: number) {
    withLocal(C, x, y, angle, () => {
      C.scale(k, k);
      box(C, -46, -21, 92, 134, 42, '#fff4d7', ink, 6);
      for (let i = -1; i <= 1; i++) {
        box(C, i * 31 - 19, i === 0 ? -66 : -49, 38, 55, 19, '#fff4d7', ink, 4);
        box(C, i * 31 - 10, i === 0 ? -56 : -39, 20, 25, 10, '#ff90a0');
      }
      box(C, -29, -6, 58, 43, 20, '#f77995');
    });
  }
  if (k === 'skip') {
    paw(646, 206, Math.sin(p * 19) * 0.61, 1.22);
    text(C, '拜拜～', 774, 150, 34, gold, 200, 8);
    // cyan SKIP bar sweeps across the skipped player's avatar
    const sw = seg(p, 0.1, 0.45);
    if (sw > 0 && sw < 1) {
      const w = 168 * EASE.inOutCubic(sw),
        al = Math.sin(sw * Math.PI);
      C.save();
      C.globalAlpha = 0.35 + 0.5 * al;
      box(C, x - w / 2, y - 19, w, 38, 14, '#5ef2ff');
      C.restore();
      if (w > 92) {
        C.save();
        C.globalAlpha = al;
        text(C, 'SKIP', x, y + 1, 22, '#06202b', 140, 0);
        C.restore();
      }
    }
    // cyan pulse on the target
    const pu = seg(p, 0.45, 0.72);
    if (pu > 0 && pu < 1) {
      C.save();
      C.globalAlpha = 0.28 * (1 - pu);
      C.beginPath();
      C.arc(x, y, 40 + 62 * EASE.outCubic(pu), 0, Math.PI * 2);
      C.fillStyle = '#5ef2ff';
      C.fill();
      C.restore();
    }
  } else if (k === 'attack') {
    const impact = seg(p, .42, .62);
    const shake = env.lowFx ? 0 : 6 * (1 - impact) * Math.sin(impact * 6 * Math.PI);
    const tx = x + shake,
      ty = y;
    const dx = tx - 530,
      dy = ty - 300,
      len = Math.hypot(dx, dy) || 1;
    const ux = dx / len,
      uy = dy / len,
      px = -uy,
      py = ux;
    // caster direction hint
    const dh = seg(p, 0, 0.2);
    if (dh > 0 && dh < 1) {
      C.save();
      C.globalAlpha = Math.sin(dh * Math.PI);
      withLocal(C, 530, 450, Math.atan2(ty - 450, tx - 530) + Math.PI / 2, () => {
        C.beginPath();
        C.moveTo(0, -26);
        C.lineTo(16, 8);
        C.lineTo(-16, 8);
        C.closePath();
        C.fillStyle = '#fc416a';
        C.fill();
      });
      C.restore();
    }
    // three claws sweeping toward the target
    C.save();
    C.globalAlpha *= seg(p, .05, .12) * (1 - seg(p, .46, .62));
    const ct = EASE.outCubic(seg(p, 0.05, 0.5));
    for (let i = -1; i <= 1; i++) {
      const ox = px * i * 30,
        oy = py * i * 30;
      const x0 = 530 + ox + ux * 44,
        y0 = 300 + oy + uy * 44;
      const x1 = x0 + ux * len * 0.84 * ct,
        y1 = y0 + uy * len * 0.84 * ct;
      line(C, x0, y0, x1, y1, '#3a0a1c', 20);
      line(C, x0, y0, x1, y1, '#fc416a', 12);
      line(C, x0, y0, x1, y1, '#fff', 4);
    }
    C.restore();
    const hit = impact;
    if (hit > 0 && hit < 1) {
      C.save();
      C.globalAlpha = (1 - hit) * 0.9;
      C.beginPath();
      C.arc(tx, ty, 30 + 44 * EASE.outCubic(hit), 0, Math.PI * 2);
      C.strokeStyle = '#fc416a';
      C.lineWidth = 6 * (1 - hit) + 1;
      C.stroke();
      for (let i = 0; i < 4; i++) {
        const a = i * 1.57 + 0.6,
          r0 = 24 + 34 * hit;
        line(
          C,
          tx + Math.cos(a) * r0,
          ty + Math.sin(a) * r0,
          tx + Math.cos(a) * (r0 + 16),
          ty + Math.sin(a) * (r0 + 16),
          '#ffd86b',
          4,
        );
      }
      C.restore();
    }
    // 连击徽章让位给回合提示。
    const bt = seg(p, 0.44, 0.62);
    if (bt > 0) {
      const sc = EASE.outBack(bt),
        ba = 1 - seg(p, .6, .7);
      if (ba > 0.01) {
        C.save();
        C.globalAlpha = ba;
        withLocal(C, tx, ty > 150 ? ty - 60 : ty + 66, 0, () => {
          C.scale(sc, sc);
          box(C, -52, -30, 104, 60, 16, '#c21f3f', '#ffd86b', 4);
          text(C, `×${Math.max(2, meta.params.comboCount)}`, 0, 2, 40, gold, 96, 4);
          for (let i = 0; i < 2; i++) {
            const dt = seg(p, 0.46 + i * 0.05, 0.62 + i * 0.05);
            if (dt <= 0) continue;
            C.save();
            C.globalAlpha = dt;
            C.beginPath();
            C.arc((i - 0.5) * 24, 40, 7 * EASE.outBack(dt), 0, Math.PI * 2);
            C.fillStyle = '#ff3b5c';
            C.fill();
            C.strokeStyle = '#ffd86b';
            C.lineWidth = 2;
            C.stroke();
            C.restore();
          }
        });
        C.restore();
      }
    }
    const redirect = seg(p, .62, 1);
    if (redirect > 0 && meta.targetPlayerId) {
      const name = meta.targetPlayerId === env.scene.me.id ? '你'
        : env.scene.opponents.find(player => player.id === meta.targetPlayerId)?.name;
      const anchor = Math.max(108, Math.min(layout.logicalWidth - 108, seat.x));
      if (name) withLocal(C, (anchor - left) / scale, y + (seat.y > 90 ? -64 : 68), 0, () => {
        const pop = EASE.outBack(seg(redirect, 0, .32));
        C.scale(pop, pop);
        C.globalAlpha *= 1 - seg(redirect, .78, 1);
        box(C, -94, -19, 188, 38, 15, '#141210', gold, 2);
        text(C, '回合转给 ' + name, 0, 1, 18, '#fff', 166);
      });
    }
  } else if (k === 'shuffle') {
    const px = (layout.drawPile.x - left) / scale;
    const py = (layout.drawPile.y - top) / scale;
    const squash = Math.sin(Math.PI * seg(p, .12, .32)) * .06;
    if (squash > .001) withLocal(C, px, py, 0, () => {
      C.scale((1 + squash) / scale, (1 - squash) / scale);
      drawCardBack(C, 0, 0, 90, 88);
    });
    const grow = EASE.outBack(seg(p, .2, .55));
    const drift = seg(p, .55, 1);
    const size = .2 + 2.3 * grow - 1.9 * EASE.inCubic(drift);
    if (grow > 0) withLocal(C, px, py - 20 - 24 * drift, .06 * Math.sin(p * 16), () => {
      C.globalAlpha *= seg(p, .2, .25) * (1 - drift * drift);
      C.scale(size / 2, size / 2);
      // 先铺整圈轮廓，再统一填白，避免相交处出现黑线。
      const lobes = [[-59, 4, 32], [-39, -24, 29], [-5, -35, 37], [36, -24, 30],
        [58, 5, 32], [35, 28, 29], [-4, 26, 38], [-41, 24, 28]] as const;
      for (const [color, offset, extra] of [['#493e39', 7, 6], ['#141210', 0, 6], ['#fff', 0, 0]] as const) {
        C.fillStyle = color;
        C.beginPath();
        for (const [cx, cy, radius] of lobes) {
          const r = radius + extra + 3 * Math.sin(p * 19 + cx);
          C.moveTo(cx + r, cy + offset);
          C.arc(cx, cy + offset, r, 0, Math.PI * 2);
        }
        C.fill();
      }
      if (!env.lowFx) for (const i of [-1, 0, 1]) {
        const angle = p * 7 + i * 2;
        C.beginPath();
        C.arc(i * 43, i ? 8 : -22, 17, angle, angle + 1.9);
        C.lineCap = 'round';
        C.lineWidth = 4;
        C.strokeStyle = '#d6d1ce';
        C.stroke();
      }
    });
  } else if (k === 'favor') {
    // golden beam from caster (bottom) to target
    const bt = EASE.outCubic(seg(p, 0, 0.25));
    if (bt > 0) {
      const sx0 = 530,
        sy0 = 438,
        cxp = (sx0 + x) / 2,
        cyp = Math.min(sy0, y) - 80;
      const steps = 24,
        n = Math.max(1, Math.round(steps * bt));
      let lx = sx0,
        ly = sy0;
      for (let i = 1; i <= n; i++) {
        const t = i / steps,
          mt = 1 - t;
        const bx = mt * mt * sx0 + 2 * mt * t * cxp + t * t * x,
          by = mt * mt * sy0 + 2 * mt * t * cyp + t * t * y;
        line(C, lx, ly, bx, by, '#ffb347', 10 - 4 * bt);
        line(C, lx, ly, bx, by, '#fff6cf', 3.5);
        lx = bx;
        ly = by;
      }
      for (let i = 0; i < 10; i++) {
        const t = (i / 10 + bt * 0.6) % 1,
          mt = 1 - t;
        const bx = mt * mt * sx0 + 2 * mt * t * cxp + t * t * x,
          by = mt * mt * sy0 + 2 * mt * t * cyp + t * t * y;
        C.save();
        C.globalAlpha = 0.8;
        C.beginPath();
        C.arc(bx, by, 3, 0, Math.PI * 2);
        C.fillStyle = '#ffe9a8';
        C.fill();
        C.restore();
      }
    }
    // heart burst at target
    const hb = seg(p, 0.25, 0.7);
    if (hb > 0 && hb < 1) {
      for (let i = 0; i < 12; i += env.lowFx ? 2 : 1) {
        const a = i * 0.524 + 0.3,
          r = 20 + 92 * EASE.outCubic(hb);
        C.save();
        C.globalAlpha = 1 - hb;
        text(C, '♥', x + Math.cos(a) * r, y + Math.sin(a) * r * 0.8, 20 + (i % 3) * 5, '#ff7ea9');
        C.restore();
      }
    }
    withLocal(C, 530, 212, Math.sin(p * 18) * 0.06 * seg(p, 0.45, 0.8), () => {
      drawSprite(C, env.atlas, 14, 0, 0, 140);
    });
    paw(433, 280, -0.8, 0.56);
    paw(624, 280, 0.8, 0.56);
  } else if (k === 'nope') {
    const depth = Math.min(3, Math.max(1, meta.params.counterDepth || 1));
    const col = ['#ff3045', '#a855f7', '#ff9f0a'][depth - 1]!;
    // the cancelled card underneath, greyed + red slash
    if (p > 0.05) {
      const outC = EASE.inCubic(seg(p, 0.62, 0.9));
      const ck = meta.params.cancelledKey;
      C.save();
      C.globalAlpha = seg(p, 0.05, 0.16) * (1 - 0.85 * outC);
      withLocal(C, 530, 212, 0, () => {
        const cs = 1 - 0.3 * outC;
        C.scale(cs, cs);
        if (ck) {
          C.save();
          C.filter = 'grayscale(1) brightness(0.58)';
          drawTile(C, env.atlas, spriteIndexOf(ck), meta.params.labels[0] ?? '', 0, 0, 158, '#9aa0ae');
          C.restore();
          C.save();
          C.globalAlpha = 0.34;
          box(C, -79, -79, 158, 158, 22, '#1b1f2c');
          C.restore();
        } else {
          box(C, -78, -78, 156, 156, 26, '#3a3f4d', '#8a8f9c', 3);
          text(C, '?', 0, 2, 70, '#8a8f9c');
        }
        const sl = seg(p, 0.24, 0.42);
        if (sl > 0) {
          C.beginPath();
          C.moveTo(-70, -70);
          C.lineTo(-70 + 140 * sl, -70 + 140 * sl);
          C.strokeStyle = '#ff3045';
          C.lineWidth = 12;
          C.lineCap = 'round';
          C.stroke();
        }
      });
      C.restore();
    }
    // shockwave on impact
    const sw = seg(p, 0.22, 0.5);
    if (p >= 0.22 && sw < 1) {
      C.save();
      C.globalAlpha = 0.85 * (1 - sw);
      C.beginPath();
      C.arc(530, 205, 20 + 220 * EASE.outCubic(sw), 0, Math.PI * 2);
      C.strokeStyle = col;
      C.lineWidth = 12 * (1 - sw) + 1;
      C.stroke();
      C.restore();
    }
    // 猫爪按下反制牌，触桌后收回，留下连锁层数。
    const slam = EASE.inCubic(seg(p, 0, .22));
    const lift = EASE.inCubic(seg(p, .29, .54));
    C.globalAlpha = seg(p, 0, .1) * (1 - seg(p, .82, 1));
    withLocal(C, 530 + 240 * (1 - slam), 205 - 260 * (1 - slam), -.14, () => {
      const size = 164 + 52 * (1 - slam);
      drawSprite(C, env.atlas, 15, 0, 0, size, 18, col);
      if (lift < 1) {
        withLocal(C, 390 * lift, -320 * lift, .72, () => {
          box(C, -65, -750, 130, 742, 40, '#955bb9', PALETTE.ink, 7);
          box(C, -91, -100, 182, 142, 68, '#cb93ed', PALETTE.ink, 7);
          for (const i of [-1, 0, 1]) {
            box(C, i * 51 - 28, -27, 56, i ? 68 : 78, 28, '#f4c7ec', PALETTE.ink, 5);
          }
        });
      }
    });
    if (p >= .22) {
      const pop = env.lowFx ? 1 : EASE.outBack(seg(p, .22, .36));
      withLocal(C, 530, 338, -.08, () => {
        C.scale(pop, pop);
        text(C, '休想！', 0, 0, 78, '#ff4858', 340, 12);
        if (depth > 1) {
          box(C, -94, 50, 188, 46, 23, PALETTE.ink, col, 3);
          text(C, `连锁 ×${meta.params.counterDepth}`, 0, 73, 28, PALETTE.white, 162);
        }
      });
    }
  } else if (k === 'seeFuture') {
    const sc = seg(p, 0, 0.15) * (1 - seg(p, 0.85, 1));
    if (sc > .002) {
      const radius = Math.hypot(layout.logicalWidth, layout.logicalHeight) / (2 * scale);
      const shade = C.createRadialGradient(530, 205, 0, 530, 205, radius);
      shade.addColorStop(0, 'rgba(40,22,12,0.24)');
      shade.addColorStop(1, 'rgba(40,22,12,0.7)');
      C.save();
      C.globalAlpha *= sc;
      C.fillStyle = shade;
      C.fillRect(-left / scale, -top / scale, layout.logicalWidth / scale, layout.logicalHeight / scale);
      C.restore();
    }
    const fut = meta.sourcePlayerId === env.scene.me.id ? meta.cards : [];
    const close = EASE.inCubic(seg(p, 0.86, 1));
    for (let i = -1; i <= 1; i++) {
      if (fut.length && i + 1 >= fut.length) continue;
      const delay = (i + 1) * 0.075;
      const ft = EASE.outCubic(seg(p, 0.08 + delay, 0.36 + delay));
      if (ft <= 0) continue;
      const gx = 530 + i * 150,
        gy = 205 + Math.abs(i) * 8;
      const bx = 530 + (gx - 530) * ft,
        by = 205 + (gy - 205) * ft;
      const back = seg(p, 0.36 + delay, 0.52 + delay);
      const flip = Math.abs(Math.cos(Math.PI * back));
      const cx2 = bx + (530 - bx) * close,
        cy2 = by + (205 - by) * close;
      const d = 104 * (1 - 0.6 * close);
      withLocal(C, cx2, cy2, i * 0.05 * (1 - close), () => {
        C.scale(Math.max(0.05, flip), 1);
        const card = fut[i + 1];
        if (back > .5 && card?.visibility === 'self' && card.key) {
          const sprite = spriteIndexOf(card.key.replace('cat:', ''));
          if (sprite !== null) drawSprite(C, env.atlas, sprite, 0, 0, d);
          else drawCardBack(C, 0, 0, d, d);
          if (back === 1 && !close && card.label) text(C, card.label, 0, d / 2 + 14, 14, '#fff3da', 130, 3);
        } else drawCardBack(C, 0, 0, d, d);
        if (!env.lowFx) paintSheen(C, d, seg(back, .5, 1));
      });
    }
    const pulse = seg(p, .67, .86);
    if (pulse > 0 && pulse < 1) {
      C.save();
      C.globalAlpha *= .7 * (1 - pulse);
      C.beginPath();
      C.arc(530, 205, 60 + 90 * EASE.outCubic(pulse), 0, Math.PI * 2);
      C.strokeStyle = '#fff';
      C.lineWidth = 4;
      C.stroke();
      C.restore();
    }
    // "only you can see this" badge
    const bd = seg(p, 0.5, 0.64) * (1 - seg(p, 0.84, 0.96));
    if (fut.length && bd > 0.01) {
      C.save();
      C.globalAlpha = bd;
      box(C, 478, 120, 104, 26, 13, 'rgba(60,30,92,0.9)', '#dba8ff', 1.5);
      text(C, '仅你可见', 530, 133, 14, '#f0e0ff', 92);
      C.restore();
    }
  }
}

function paintSheen(ctx: CanvasRenderingContext2D, size: number, t: number): void {
  if (t <= 0 || t >= 1) return;
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, size * .48, 0, Math.PI * 2);
  ctx.clip();
  ctx.rotate(.32);
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.fillRect((size + 26) * t - size / 2 - 26, -size / 2, 26, size);
  ctx.restore();
}
