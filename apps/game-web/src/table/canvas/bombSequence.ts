import { EASE, seg } from '../../visual/animation';
import { PALETTE } from '../../visual/tokens';
import { box, line, text, drawSprite, withLocal } from './primitives';
import type { EffectEnv } from './effects';
import type { AnimMeta } from '../../visual/anim/meta';

const { gold, white, ink } = PALETTE;

// V8 art.disarm / fxCore, in the original 1060 × 510 stage coordinates.
export function paintBombSequence(p: number, env: EffectEnv, meta: AnimMeta): void {
  const C = env.ctx;
  const { layout } = env;
  const scale = Math.min(1, layout.logicalWidth / 850);
  const left = layout.logicalWidth / 2 - 530 * scale;
  const top = layout.logicalHeight / 2 - 255 * scale;
  C.translate(left, top);
  C.scale(scale, scale);
  const origin = env.seatOf(meta.sourcePlayerId);
  const sx0 = (layout.drawPile.x - left) / scale;
  const sy0 = (layout.drawPile.y - top) / scale;
  const screen = (fill: string | CanvasGradient) =>
    box(C, -left / scale, -top / scale, layout.logicalWidth / scale, layout.logicalHeight / scale, 0, fill);
  if (meta.effect === 'defuse') {
    const t = Math.min(1, Math.max(0, (p - 0.44) / 0.42)),
      mint = '#79ffdb';
    screen('#050f21ed');
    const g = C.createRadialGradient(530, 231, 0, 530, 231, 320);
    g.addColorStop(0, t ? '#0eb99991' : '#c63a5c91');
    g.addColorStop(1, '#06122a00');
    screen(g);
    const ring = (x: number, y: number, r: number, col: string, w: number) => {
      C.beginPath();
      C.arc(x, y, r, 0, Math.PI * 2);
      C.strokeStyle = col;
      C.lineWidth = w;
      C.stroke();
    };
    for (let i = 0; i < 60; i++)
      withLocal(C, 530, 226, (i * Math.PI) / 30 + p * 0.45, () =>
        line(C, 0, 138, 0, i % 5 ? 142 : 152, t ? mint : '#ff906b', i % 5 ? 1 : 3),
      );
    ring(530, 226, 130, '#ffffff45', 1);
    withLocal(C, 530, 226, 0, () => {
      const flip = Math.abs(Math.cos(Math.PI * t));
      C.scale(Math.max(0.01, flip), 1);
      drawSprite(C, env.atlas, t < 0.5 ? 3 : 2, 0, 0, 169, 45, t ? mint : '#ffa272');
    });
    C.save();
    C.globalAlpha = 1 - t;
    for (const dir of [-1, 1]) {
      const x = 530 + dir * 245 * t,
        y = 233 + dir * 74 * t;
      for (const [w, col] of [
        [16, '#300f27'],
        [10, '#ff4356'],
        [3, '#ffab84'],
      ] as const) {
        C.beginPath();
        C.moveTo(530 + dir * 334, 204);
        C.quadraticCurveTo(530 + dir * 174, 261, x, y);
        C.strokeStyle = col;
        C.lineWidth = w;
        C.stroke();
      }
    }
    const cut = Math.min(1, p / 0.44);
    withLocal(C, 530, 250 + 100 * (1 - cut), 0, () => {
      for (const d of [-1, 1])
        withLocal(C, 0, 0, d * (0.11 + 0.62 * (1 - cut)), () => {
          line(C, 0, 30, 0, -81, '#182747', 18);
          line(C, 0, 30, 0, -81, '#d3f6ff', 12);
          line(C, -3, 0, -3, -76, '#fff', 3);
          ring(0, 48, 18, '#14203b', 18);
          ring(0, 48, 18, '#ffcd57', 11);
        });
      box(C, -7, -7, 14, 14, 7, gold, ink, 2);
    });
    C.restore();
    if (t) {
      // 1) converging rays: flames sucked back into the card
      C.save();
      for (let i = 0; i < 18; i++) {
        const a = (i * Math.PI) / 9 + 0.35,
          r0 = 178 - 116 * EASE.inCubic(t);
        C.globalAlpha = 0.72 * (1 - t * 0.35);
        line(
          C,
          530 + Math.cos(a) * r0,
          226 + Math.sin(a) * r0,
          530 + Math.cos(a) * (r0 + 24),
          226 + Math.sin(a) * (r0 + 24),
          i % 2 ? mint : gold,
          4,
        );
      }
      C.restore();
      // 2) scan line sweeping the card face
      const sy = 140 + 162 * EASE.inOutCubic(t);
      C.save();
      const sg = C.createLinearGradient(0, sy - 16, 0, sy + 3);
      sg.addColorStop(0, '#ffffff00');
      sg.addColorStop(1, '#ffffffcc');
      C.fillStyle = sg;
      C.fillRect(444, sy - 16, 172, 19);
      C.fillStyle = '#ffffff';
      C.fillRect(444, sy, 172, 3);
      C.globalAlpha = 0.13 * t;
      box(C, 447, 143, 166, 166, 30, '#79ffdb');
      C.restore();
      // 3) original shock ring + sparks
      C.save();
      C.globalAlpha = 1 - t;
      ring(530, 232, 12 + t * 230, mint, 7 - 6 * t);
      for (let i = 0; i < (env.lowFx ? 10 : 32); i++)
        withLocal(C, 530, 232, i * 2.4, () =>
          line(C, 0, 20 + ((i % 6) * 35 + 120) * t, 0, 37 + ((i % 6) * 35 + 120) * t, i % 2 ? gold : mint, 4),
        );
      C.restore();
      for (let i = 0; i < (env.lowFx ? 5 : 14); i++)
        text(
          C,
          '✦',
          530 + Math.cos(i * 2.4) * (120 + t * 120),
          224 + Math.sin(i * 2.4) * (66 + t * 79),
          10 + (i % 4) * 5,
          i % 2 ? gold : mint,
        );
    }
    if (t) {
      const pop = EASE.outBack(seg(t, 0, .24));
      withLocal(C, 530, 420, -.045, () => {
        C.scale(.72 + .28 * pop, .72 + .28 * pop);
        box(C, -190, -42, 380, 84, 42, '#073934', mint, 5);
        text(C, '拆除成功！', 0, 0, 48, mint, 330);
      });
    } else text(C, '剪断引线', 530, 426, 37, white, 700, 5);
  } else if (meta.effect === 'bomb') {
    // drawn bomb: 0-18% the card is pulled out of the draw pile and flies to the centre
    if (p < 0.2) {
      const ft = EASE.outCubic(seg(p, 0, 0.2));
      const tx = sx0 + (530 - sx0) * ft,
        ty = sy0 + (214 - sy0) * ft - 26 * Math.sin(ft * Math.PI);
      for (let i = 2; i >= 1; i--) {
        const t2 = EASE.outCubic(seg(p - i * 0.022, 0, 0.2));
        C.save();
        C.globalAlpha = 0.14 / i;
        box(C, sx0 + (530 - sx0) * t2 - 40, sy0 + (214 - sy0) * t2 - 40, 80, 80, 20, gold);
        C.restore();
      }
      withLocal(C, tx, ty, (1 - ft) * 0.14, () => {
        C.shadowColor = '#ff5a3c';
        C.shadowBlur = 22 * ft;
        drawSprite(C, env.atlas, 3, 0, 0, 82 + 36 * ft, (82 + 36 * ft) * 0.24, gold);
        C.shadowBlur = 0;
      });
    }
    // 0-25%: dread beat — dark-red vignette, bomb card pops in, jitter
    const rise = EASE.outBack(seg(p, 0.17, 0.22));
    const vig = 0.55 * EASE.outCubic(seg(p, 0, 0.2)) * (1 - seg(p, 0.55, 0.95));
    if (vig > 0.002) {
      const g = C.createRadialGradient(530, 255, 90, 530, 255, 560);
      g.addColorStop(0, 'rgba(120,0,10,0)');
      g.addColorStop(0.55, 'rgba(120,0,10,' + (vig * 0.55).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(90,0,8,' + vig.toFixed(3) + ')');
      screen(g);
    }
    const shake = seg(p, 0.02, 0.25) * (1 - seg(p, 0.25, 0.32));
    const jx = shake * 2.4 * Math.sin(p * 260),
      jy = shake * 1.6 * Math.cos(p * 197);
    if (p >= 0.17 && p < 0.34) {
      const sz = 118 + 72 * rise + 5 * Math.sin(p * 90) * shake;
      withLocal(C, 530 + jx, 214 + jy, 0.03 * Math.sin(p * 150) * shake, () => {
        C.shadowColor = '#ff5a3c';
        C.shadowBlur = 28 * seg(p, 0, 0.25);
        drawSprite(C, env.atlas, 3, 0, 0, sz, sz * 0.24, gold);
        C.shadowBlur = 0;
      });
    }
    // 25-32%: white flash (~110ms)
    if (env.flash) {
      const fl = p < 0.25 ? 0 : p < 0.285 ? seg(p, 0.25, 0.285) : 1 - seg(p, 0.285, 0.32);
      if (fl > 0.002) screen('rgba(255,244,225,' + (0.88 * fl).toFixed(3) + ')');
    }
    // 32-100%: explosion rays + bomb pop + decaying shake
    if (p >= 0.32) {
      const q = seg(p, 0.32, 1);
      const dec = 1 - seg(p, 0.32, 0.52);
      const ox = 10 * dec * Math.sin(p * 190),
        oy = 7 * dec * Math.cos(p * 230);
      const rayA = (0.5 - 0.36 * seg(p, 0.6, 1)) * (1 - seg(p, 0.86, 1)) * (env.lowFx ? 0.38 : 1);
      C.save();
      C.translate(ox, oy);
      for (let i = 0; i < (env.lowFx ? 10 : 22); i++)
        withLocal(C, 530, 255, i * 0.286 + q * 2.2, () => {
          C.fillStyle = 'rgba(255,207,69,' + rayA.toFixed(3) + ')';
          C.beginPath();
          C.moveTo(0, 0);
          C.lineTo(640, 40);
          C.lineTo(640, 112);
          C.fill();
        });
      const ringT = seg(p, 0.32, 0.56);
      if (ringT < 1) {
        C.beginPath();
        C.arc(530, 220, 40 + 300 * EASE.outCubic(ringT), 0, Math.PI * 2);
        C.strokeStyle = 'rgba(255,225,150,' + (0.8 * (1 - ringT)).toFixed(3) + ')';
        C.lineWidth = 14 * (1 - ringT) + 1;
        C.stroke();
      }
      const pop = q < 0.25 ? 1 + 0.25 * EASE.outBack(q / 0.25) : 1.25 - 0.08 * seg(q, 0.25, 0.45);
      C.save();
      C.globalAlpha = 1 - seg(p, 0.6, 0.86);
      drawSprite(C, env.atlas, 3, 530, 202, 190 * pop, 46, gold);
      C.restore();
      C.restore();
    }
    // headline
    const txtA = seg(p, 0.36, 0.48) * (1 - seg(p, 0.86, 0.98));
    if (txtA > 0.01) {
      const ts = 0.7 + 0.3 * EASE.outBack(seg(p, 0.36, 0.5));
      C.save();
      C.globalAlpha = txtA;
      withLocal(C, 530, 330, 0, () => {
        C.scale(ts, ts);
        text(C, '炸弹来袭！', 0, 0, 53, gold, 800, 10);
      });
      C.restore();
    }
  } else {
    if (env.flash) {
      const fl = p < 0.07 ? (p < 0.035 ? seg(p, 0, 0.035) : 1 - seg(p, 0.035, 0.07)) : 0;
      if (fl > 0.002) screen('rgba(255,246,228,' + (0.92 * fl).toFixed(3) + ')');
    }
    const dec = env.lowFx ? 0 : 1 - seg(p, 0.08, 0.36);
    const ox = 14 * dec * Math.sin(p * 210),
      oy = 10 * dec * Math.cos(p * 260);
    C.save();
    C.translate(ox, oy);
    const vg = 0.62 * seg(p, 0.08, 0.2) * (1 - seg(p, 0.78, 1));
    if (vg > 0.002) {
      const g = C.createRadialGradient(530, 255, 60, 530, 255, 560);
      g.addColorStop(0, 'rgba(40,0,8,0)');
      g.addColorStop(1, 'rgba(110,0,12,' + vg.toFixed(3) + ')');
      screen(g);
    }
    // 8-45%: core burst
    const core = seg(p, 0.08, 0.3);
    if (core > 0 && core < 1) {
      const cr = 40 + 250 * EASE.outCubic(core);
      C.save();
      C.globalAlpha = (1 - core) * 0.9;
      const g2 = C.createRadialGradient(530, 255, 0, 530, 255, cr);
      g2.addColorStop(0, '#fff6cf');
      g2.addColorStop(0.4, '#ffb347');
      g2.addColorStop(1, 'rgba(255,90,40,0)');
      C.fillStyle = g2;
      C.beginPath();
      C.arc(530, 255, cr, 0, Math.PI * 2);
      C.fill();
      C.restore();
    }
    // 8-45%: 48 deterministic particles (spark / fur / card shard)
    if (p >= 0.08) {
      const t = (p - 0.08) * 1.55;
      let seed = 20240916;
      const rnd = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      for (let i = 0; i < (env.lowFx ? 16 : 48); i++) {
        const ang = rnd() * Math.PI * 2,
          sp = 300 + rnd() * 600,
          life = 0.55 + rnd() * 0.35;
        const sz = 5 + rnd() * 7,
          kind = i % 3,
          spin = rnd() * 6;
        if (t > life) continue;
        const px = 530 + Math.cos(ang) * sp * t,
          py = 255 + Math.sin(ang) * sp * t + 260 * t * t;
        C.save();
        C.globalAlpha = 1 - t / life;
        if (kind === 0) {
          C.fillStyle = '#ffd24a';
          C.beginPath();
          C.arc(px, py, sz * 0.6, 0, Math.PI * 2);
          C.fill();
        } else if (kind === 1)
          withLocal(C, px, py, spin + t * 6, () =>
            box(C, -sz, -sz * 0.6, sz * 2, sz * 1.2, sz * 0.4, '#1b1424'),
          );
        else
          withLocal(C, px, py, spin + t * 4, () =>
            box(C, -sz, -sz * 0.7, sz * 2, sz * 1.4, 3, '#fff3da', '#b89a6a', 1.5),
          );
        C.restore();
      }
    }
    C.restore();
    // the eliminated player's hand tumbles toward the discard pile
    const count = meta.count;
    if (count > 0) {
      for (let i = 0; i < Math.min(count, env.lowFx ? 3 : 8); i++) {
        const st2 = seg(p, 0.1 + i * 0.025, 0.42 + i * 0.025);
        if (st2 <= 0 || st2 >= 1) continue;
        const e2 = EASE.inOutCubic(st2);
        const sx0 = (origin.x - left) / scale + (((i % 2 ? 1 : -1) * (i + 1)) / 2) * 34,
          sy0 = (origin.y - top) / scale + (i % 3) * 8;
        const cx2 = (sx0 + 602) / 2 + 40 * (i % 2 ? 1 : -1),
          cy2 = Math.min(sy0, 220) - 70;
        const mt = 1 - e2;
        const px2 = mt * mt * sx0 + 2 * mt * e2 * cx2 + e2 * e2 * 602;
        const py2 = mt * mt * sy0 + 2 * mt * e2 * cy2 + e2 * e2 * 220;
        const dd = 78 - 30 * e2;
        C.save();
        C.globalAlpha = Math.min(1, (1 - st2) * 2.2);
        withLocal(C, px2, py2, (i % 2 ? 1 : -1) * e2 * 0.7, () => {
          C.shadowColor = '#ffd86b';
          C.shadowBlur = env.lowFx ? 0 : 12 * (1 - e2);
          {
            box(C, -dd / 2, -dd / 2, dd, dd, dd * 0.2, '#673ca7', gold, 2.5);
            text(C, '✦', 0, 0, dd * 0.42, gold);
          }
          C.shadowBlur = 0;
        });
        C.restore();
      }
      const rt = seg(p, 0.42, 0.62);
      if (rt > 0 && rt < 1) {
        C.save();
        C.globalAlpha = 0.7 * (1 - rt);
        C.beginPath();
        C.arc(602, 220, 20 + 44 * EASE.outCubic(rt), 0, Math.PI * 2);
        C.strokeStyle = '#fff6cf';
        C.lineWidth = 4;
        C.stroke();
        C.restore();
      }
    }
    const reveal = seg(p, .36, .55);
    if (reveal > 0) {
      C.globalAlpha = reveal * (1 - seg(p, .86, 1));
      screen('#310e20eb');
      const bottom = (layout.logicalHeight - top) / scale;
      const step = env.lowFx ? 90 : 46;
      for (let x = -left / scale; x < (layout.logicalWidth - left) / scale + step; x += step) {
        const h = 95 + 43 * Math.sin(x * .09 + (env.lowFx ? 0 : p * 24));
        withLocal(C, x, bottom, .24, () => {
          box(C, -step, -h, step * 1.6, h + step, step * .65, '#b92d3e');
          box(C, -step, -h * .56, step * 1.5, h + step, step * .5, '#ff963e');
        });
      }
      const player = meta.sourcePlayerId === env.scene.me.id ? env.scene.me
        : env.scene.opponents.find(op => op.id === meta.sourcePlayerId);
      withLocal(C, 530, 232, -.08, () => {
        const zoom = 1.35 - .35 * EASE.outBack(reveal);
        C.scale(zoom, zoom);
        text(C, '淘汰出局', 0, 0, 86, '#ff634e', 490, 14);
      });
      if (player) text(C, player.name, 530, 334, 40, gold, 560, 8);
    }
  }
}
