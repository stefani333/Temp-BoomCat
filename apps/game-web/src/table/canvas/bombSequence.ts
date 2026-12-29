import { EASE, seg } from '../../visual/animation';
import { PALETTE } from '../../visual/tokens';
import { box, line, text, drawSprite, withLocal } from './primitives';
import { avatarForSeat } from './scene';
import type { EffectEnv } from './effects';
import type { AnimMeta } from '../../visual/anim/meta';

const { gold, white, ink } = PALETTE;

// V8 art.disarm / fxCore, in the original 1060 × 510 stage coordinates.
export function paintBombSequence(p: number, env: EffectEnv, meta: AnimMeta): void {
  const C = env.ctx;
  const { layout } = env;
  const scale = Math.min(1, layout.logicalWidth / 730, layout.logicalHeight / 510);
  const left = layout.logicalWidth / 2 - 530 * scale;
  const top = layout.logicalHeight / 2 - 255 * scale;
  C.translate(left, top);
  C.scale(scale, scale);
  const origin = env.seatOf(meta.sourcePlayerId);
  const sx0 = (layout.drawPile.x - left) / scale;
  const sy0 = (layout.drawPile.y - top) / scale;
  const screen = (fill: string | CanvasGradient) =>
    box(C, -left / scale, -top / scale, layout.logicalWidth / scale, layout.logicalHeight / scale, 0, fill);
  const width = layout.logicalWidth / scale;
  const height = layout.logicalHeight / scale;
  const radius = Math.hypot(width, height) / 2;
  const player = env.scene.opponents.find(op => op.id === meta.sourcePlayerId);
  const name = player?.name ?? (meta.sourcePlayerId === env.scene.me.id ? env.scene.me.name : '玩家');

  function flames(amount: number) {
    if (amount <= 0) return;
    for (let side = 0; side < 4; side++) {
      const span = side % 2 ? height : width;
      const edge = -(side % 2 ? width : height) / 2;
      withLocal(C, 530, 255, side * Math.PI / 2, () => {
        C.globalAlpha *= amount;
        C.lineJoin = 'round';
        for (const depth of [1, 0.58]) {
          const step = env.lowFx ? 100 : 54;
          C.beginPath();
          C.moveTo(-span / 2, edge - 8);
          for (let x = -span / 2; x < span / 2; x += step) {
            const wave = Math.sin(x * 0.07 + side + (env.lowFx ? 0 : p * 26));
            const tip = edge + depth * amount * (74 + wave * 15);
            if (env.lowFx) C.quadraticCurveTo(x + step / 2, tip, x + step, edge + 22 * depth);
            else {
              C.lineTo(x + 18, edge + 32 * depth);
              C.quadraticCurveTo(x + 35, tip - 28, x + 38 + wave * 14, tip);
              C.lineTo(x + step, edge + 21 * depth);
            }
          }
          C.lineTo(span / 2 + step, edge - 8);
          C.closePath();
          C.fillStyle = depth === 1 ? '#ff7227' : '#ffcf46';
          C.strokeStyle = '#552034';
          C.lineWidth = 6;
          if (depth === 1) C.stroke();
          C.fill();
        }
      });
    }
  }

  function bombCard(x: number, y: number, size: number, angle: number, reveal = false) {
    withLocal(C, x, y, angle, () => {
      C.shadowBlur = env.lowFx ? 0 : 28;
      C.shadowColor = reveal ? '#180d0a' : '#ff731c';
      C.shadowOffsetY = reveal ? 12 : 0;
      const half = size / 2;
      box(C, -half, -half, size, size, size * 0.22, ink, reveal ? white : '#ffad37', 7);
      C.shadowBlur = C.shadowOffsetY = 0;
      drawSprite(C, env.atlas, 3, 0, 0, size - 5, size * 0.21, reveal ? white : gold);
    });
  }

  if (meta.effect === 'defuse') {
    const t = Math.min(1, Math.max(0, (p - 0.44) / 0.42)),
      mint = '#79ffdb';
    screen('#050f21ed');
    const g = C.createRadialGradient(530, 231, 0, 530, 231, 320);
    g.addColorStop(0, 'rgba(14,185,153,' + t * 0.65 + ')');
    g.addColorStop(1, '#06122a00');
    screen(g);
    screen('rgba(128,42,22,' + (1 - t) * 0.4 + ')');
    flames(1 - EASE.outCubic(t));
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
      if (t < 1) {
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
      }
      // 3) original shock ring + sparks
      C.save();
      C.globalAlpha = 1 - t;
      ring(530, 232, 12 + t * 230, mint, 7 - 6 * t);
      for (let i = 0; i < (env.lowFx ? 10 : 32); i++)
        withLocal(C, 530, 232, i * 2.4, () =>
          line(C, 0, 20 + ((i % 6) * 35 + 120) * t, 0, 37 + ((i % 6) * 35 + 120) * t, i % 2 ? gold : mint, 4),
        );
      C.restore();
    }
    if (t > 0.5) {
      const pop = EASE.outBack(seg(t, 0.5, 0.92));
      withLocal(C, 530, 410, -0.035, () => {
        C.scale(pop, pop);
        text(C, '拆除成功！', 0, 0, 54, gold, 420, 10);
      });
    } else text(C, t ? '引线已剪断' : '剪断引线', 530, 410, 37, white, 540, 6);
    return;
  }

  if (meta.effect === 'bomb') {
    const fly = EASE.outCubic(seg(p, 0, 0.32));
    const rise = EASE.outBack(seg(p, 0.12, 0.5));
    withLocal(C, 530, 255, 0, () => {
      C.scale(1.45, 1);
      C.globalAlpha *= fly;
      const shade = C.createRadialGradient(0, 0, 78, 0, 0, 300);
      shade.addColorStop(0, '#28160c33');
      shade.addColorStop(1, 'rgba(40,22,12,0.78)');
      box(C, -width / 2, -height / 2, width, height, 0, shade);
    });
    const ax = (origin.x - left) / scale;
    const ay = (origin.y - top) / scale;
    if (player || meta.sourcePlayerId === env.scene.me.id) {
      const d = 56 + 45 * rise;
      drawSprite(C, env.atlas, player?.avatarIndex ?? avatarForSeat(env.scene.me.seat),
        ax + (530 - ax) * fly, ay + (86 - ay) * fly, d, d / 2, gold);
    }
    bombCard(sx0 + (350 - sx0) * fly, sy0 + (284 - sy0) * fly - 42 * Math.sin(Math.PI * fly),
      142 + 96 * rise, -0.052 * fly, true);
    const lines = [name + ' 抽到了', '炸弹猫！'];
    lines.forEach((label, row) => {
      const chars = Array.from(label);
      const size = Math.min(row ? 76 : 44, 365 / chars.length);
      chars.forEach((char, i) => {
        const start = 0.26 + row * 0.24 + i / chars.length * 0.21;
        const t = seg(p, start, start + 0.13);
        if (!t) return;
        withLocal(C, 834 - (chars.length - i - 0.5) * size, 235 + row * 85, 0, () => {
          C.globalAlpha *= t;
          text(C, char, 0, 24 * (1 - EASE.outBack(t)), size, row ? gold : white, size, Math.min(10, size / 6));
        });
      });
    });
    return;
  }

  const amber = '#ffd84a';
  if (p < 0.08) {
    const r = 42 + 170 * EASE.outCubic(p / 0.08);
    withLocal(C, 530, 255, 0, () => {
      C.beginPath();
      for (let i = 0; i < 24; i++) {
        const a = i * Math.PI / 12;
        const length = i % 2 ? r * 0.53 : r;
        C.lineTo(length * Math.cos(a), length * Math.sin(a));
      }
      C.closePath();
      C.fillStyle = '#ff9e35';
      C.strokeStyle = amber;
      C.lineWidth = 10;
      C.stroke();
      C.fill();
      if (env.flash) box(C, -r / 4, -r / 4, r / 2, r / 2, r / 4, '#fff0ad');
      for (let i = 0; i < 16; i++)
        withLocal(C, 0, 0, i * Math.PI / 8, () => line(C, r + 12, 0, r + 80, 0, amber, 5));
    });
  } else if (p < 0.3) {
    const r = 122 + radius * EASE.inOutCubic(seg(p, 0.08, 0.3));
    C.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const x = 530 + Math.cos(a) * r * 0.55;
      const y = 255 + Math.sin(a) * r * 0.55;
      C.moveTo(x + r * 0.6, y);
      C.arc(x, y, r * 0.6, 0, Math.PI * 2);
    }
    C.strokeStyle = amber;
    C.lineWidth = 12;
    C.stroke();
    C.fillStyle = '#ff8a1e';
    C.fill();
  } else if (p < 0.42) {
    const t = seg(p, 0.3, 0.42);
    screen('#bf3023');
    const count = env.lowFx ? 12 : 24;
    for (let i = 0; i < count; i++)
      withLocal(C, 530, 255, i * 2 * Math.PI / count, () => {
        C.beginPath();
        C.moveTo(0, 0);
        C.lineTo(radius, 0);
        C.lineTo(radius, radius * Math.PI / count);
        C.fillStyle = '#ff892a';
        C.fill();
      });
    bombCard(530, 255, 144 + 112 * t, 0);
  } else {
    const settle = EASE.outBack(seg(p, 0.42, 0.58));
    const end = seg(p, 0.78, 0.92);
    C.globalAlpha *= 1 - seg(p, 0.94, 1);
    screen('#351c12cb');
    flames(seg(p, 0.42, 0.51) * (1 - end));
    if (end) screen('rgba(90,60,35,' + end * 0.55 + ')');
    bombCard(530 - 142 * settle, 255 - 37 * settle, 256 - 50 * settle, -0.1 * settle);
    withLocal(C, 676, 221, 0.11 * (1 - end), () => {
      const zoom = settle * (1 + 0.1 * Math.sin(end * Math.PI));
      C.scale(zoom, zoom);
      C.lineJoin = 'round';
      C.beginPath();
      C.moveTo(-86, -10);
      C.lineTo(-82, -99);
      C.lineTo(-33, -61);
      C.quadraticCurveTo(0, -72, 33, -61);
      C.lineTo(82, -99);
      C.lineTo(86, -10);
      C.bezierCurveTo(130, 117, -130, 117, -86, -10);
      C.closePath();
      C.fillStyle = '#191626';
      C.strokeStyle = white;
      C.lineWidth = 8;
      C.fill();
      C.stroke();
      for (const side of [-1, 1]) {
        for (const slope of [-1, 1])
          line(C, side * 38 - 13, -10 - slope * 13, side * 38 + 13, -10 + slope * 13, white, 8);
        for (let i = 0; i < (env.lowFx ? 1 : 3); i++) {
          C.beginPath();
          C.arc(side * (57 + i * 7), 27 - (i % 2) * 8, 2.5, 0, Math.PI * 2);
          C.fillStyle = white;
          C.fill();
        }
      }
      box(C, -36, 26, 72, 24, 10, white);
      for (let x = -18; x <= 18; x += 18) line(C, x, 26, x, 50, ink, 3);
    });
    const row = p < 0.78 ? 0 : 1;
    const label = meta.params.labels[row] || name + (row ? ' 已被淘汰' : ' 被炸飞了！');
    text(C, label, 530, 390, row ? 40 : 53, row ? white : gold, 570, 10);
  }
}
