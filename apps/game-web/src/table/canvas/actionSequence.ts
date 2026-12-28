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
    const tx = x,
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
    // hit burst on target
    const hit = seg(p, 0.42, 0.62);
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
    // ×2 badge
    const bt = seg(p, 0.44, 0.62);
    if (bt > 0) {
      const sc = EASE.outBack(bt),
        ba = 1 - seg(p, 0.82, 0.96);
      if (ba > 0.01) {
        C.save();
        C.globalAlpha = ba;
        withLocal(C, tx, ty > 150 ? ty - 60 : ty + 66, 0, () => {
          C.scale(sc, sc);
          box(C, -52, -30, 104, 60, 16, '#c21f3f', '#ffd86b', 4);
          text(C, '×2', 0, 2, 40, gold, 96, 4);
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
  } else if (k === 'shuffle') {
    const merge = seg(p, 0, 0.15),
      riff = seg(p, 0.15, 0.7),
      close = seg(p, 0.7, 0.86),
      spin = seg(p, 0.84, 1);
    const backs = (dir: number) => {
      for (let i = 4; i >= 0; i--)
        withLocal(C, dir * i * 2, -i * 3, dir * 0.05, () => {
          box(C, -34, -44, 68, 88, 10, '#673ca7', gold, 2.5);
          if (i === 0) text(C, '✦', 0, 0, 34, gold);
        });
    };
    if (p < 0.7) {
      const sep = 80 * EASE.outCubic(merge);
      const ph = riff * 4,
        k1 = Math.floor(ph),
        f = EASE.inOutCubic(ph - k1);
      const swing = k1 % 2 ? 1 - f : f;
      withLocal(C, 530 - sep + 2 * sep * swing, 205, 0, () => backs(-1));
      withLocal(C, 530 + sep - 2 * sep * swing, 205, 0, () => backs(1));
    } else {
      const s = 1 + 0.06 * Math.sin(close * Math.PI);
      withLocal(C, 530, 205, 0, () => {
        C.scale(s, s);
        backs(1);
      });
    }
    if (spin > 0) {
      const al = Math.sin(spin * Math.PI);
      C.save();
      C.globalAlpha = al * 0.95;
      withLocal(C, 530, 116, spin * Math.PI * 2, () => {
        C.beginPath();
        C.arc(0, 0, 30, 0.4, 4.2);
        C.strokeStyle = gold;
        C.lineWidth = 6;
        C.lineCap = 'round';
        C.stroke();
        C.beginPath();
        C.moveTo(22, -22);
        C.lineTo(38, -6);
        C.lineTo(16, -2);
        C.closePath();
        C.fillStyle = gold;
        C.fill();
      });
      C.restore();
      C.save();
      C.globalAlpha = 0.32 * al;
      box(C, 496, 161, 68, 88, 10, '#fff6cf');
      C.restore();
    }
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
    // stamp slam
    const inT = seg(p, 0, 0.22);
    if (inT > 0) {
      const tt = EASE.inCubic(inT);
      const x = 900 + (530 - 900) * tt,
        y = 120 + (205 - 120) * tt;
      const sc = 1.7 - 0.7 * tt,
        rot = ((-18 + 10 * tt) * Math.PI) / 180;
      if (!env.lowFx && inT < 1) {
        for (let i = 3; i >= 1; i--) {
          const t2 = EASE.inCubic(seg(p - i * 0.03, 0, 0.22));
          if (t2 <= 0) continue;
          C.save();
          C.globalAlpha = 0.1 / i;
          withLocal(
            C,
            900 + (530 - 900) * t2,
            120 + (205 - 120) * t2,
            ((-18 + 10 * t2) * Math.PI) / 180,
            () => {
              const s2 = 1.7 - 0.7 * t2;
              C.scale(s2, s2);
              box(C, -146, -63, 292, 126, 12, null, col, 11);
              text(C, '休 想', 0, 0, 66, col, 264, 9);
            },
          );
          C.restore();
        }
      }
      const dec = 1 - seg(p, 0.22, 0.42);
      const ox = 7 * dec * Math.sin(p * 200),
        oy = 6 * dec * Math.cos(p * 240);
      withLocal(C, x + ox, y + oy, rot, () => {
        C.scale(sc, sc);
        C.save();
        C.globalAlpha = 0.22 * (1 - seg(p, 0.5, 0.95));
        C.fillStyle = '#000';
        box(C, -140, -58, 280, 126, 14, '#000');
        C.restore();
        drawSprite(C, env.atlas, 15, 0, 0, 138);
        box(C, -146, -63, 292, 126, 12, null, col, 11);
        text(C, '休 想', 0, 0, 66, col, 264, 9);
      });
      // chain nope: chromatic split
      if (!env.lowFx && depth > 1 && inT >= 1) {
        C.save();
        C.globalCompositeOperation = 'screen';
        for (const [dx, c] of [
          [-2 * depth, '#ff3b5c'],
          [2 * depth, '#39e6ff'],
        ] as const) {
          C.globalAlpha = 0.35;
          withLocal(C, 530 + ox + dx, 205 + oy, (-8 * Math.PI) / 180, () =>
            text(C, '休 想', 0, 0, 66, c, 264, 0),
          );
        }
        C.restore();
      }
    }
  } else if (k === 'seeFuture') {
    const sc = seg(p, 0, 0.15) * (1 - seg(p, 0.85, 1));
    if (sc > 0.002)
      box(
        C,
        -left / scale,
        -top / scale,
        layout.logicalWidth / scale,
        layout.logicalHeight / scale,
        0,
        'rgba(5,15,33,' + (0.62 * sc).toFixed(3) + ')',
      );
    const fut = meta.cards.filter((card) => card.visibility !== 'hidden');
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
        if (back > 0.5) {
          const fk = fut && fut[i + 1];
          if (fk?.key)
            drawTile(
              C,
              env.atlas,
              spriteIndexOf(fk.key.replace('cat:', '')),
              fk.label ?? '',
              0,
              0,
              d,
              '#dba8ff',
            );
          else drawCardBack(C, 0, 0, d, d);
        } else {
          box(C, -d / 2, -d / 2, d, d, d * 0.22, '#673ca7', '#dba8ff', 3);
          text(C, '✦', 0, 0, d * 0.5, gold);
        }
      });
      const rf = seg(p, 0.52 + delay, 0.68 + delay);
      if (rf > 0 && rf < 1) {
        C.save();
        C.globalAlpha = 0.7 * (1 - rf);
        C.beginPath();
        C.arc(gx, gy, d * 0.55 + 24 * rf, 0, Math.PI * 2);
        C.strokeStyle = '#dba8ff';
        C.lineWidth = 4;
        C.stroke();
        C.restore();
      }
    }
    const sp = seg(p, 0.55, 0.85);
    if (sp > 0 && sp < 1)
      for (let i = 0; i < 3; i++) {
        C.save();
        C.globalAlpha = 1 - sp;
        text(C, '✦', 530 + (i - 1) * 150 + 30, 150 - 26 * sp, 20, '#dba8ff');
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
