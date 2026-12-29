import { EASE, seg } from '../../visual/animation';
import { PALETTE } from '../../visual/tokens';
import { box, line, text, drawSprite, withLocal } from './primitives';
import type { AtlasImages } from './atlas';

// The viewer's private selection exists only in the local UI. Others see a neutral cut.
export function insertion(
  C: CanvasRenderingContext2D,
  atlas: AtlasImages,
  n: number,
  index: number,
  progress?: number,
) {
  const { gold, white } = PALETTE;
  const anim = progress !== undefined;
  const p = progress ?? 0;
  const slide = EASE.outCubic(Math.min(1, p / 0.58)),
    seal = EASE.inOutCubic(Math.min(1, Math.max(0, (p - 0.56) / 0.33)));
  const x = 328,
    step = Math.min(3, 120 / Math.max(n, 1)),
    gap = 111 * (1 - seal);
  const y = 251 + (index - n / 2) * step;
  box(C, 0, 0, 1060, 510, 0, '#040f20f5');
  const glow = C.createRadialGradient(287, 245, 10, 287, 245, 330);
  glow.addColorStop(0, '#16605fbb');
  glow.addColorStop(1, '#10273c00');
  box(C, 0, 0, 1060, 510, 0, glow);
  box(C, 68, 24, 334, 56, 24, '#06101d', '#426166', 2);
  // Animated playback may receive a neutral placeholder instead of a private index.
  text(C, anim ? '秘密放回猫咪炸弹' : '正在放回第 ' + (index + 1) + ' 张', 235, 52, 26, white);
  const squeeze = 1 - 0.04 * Math.sin(Math.PI * seg(p, 0.54, 0.88));
  const pulse = Math.sin(2 * Math.PI * seg(p, 0.48, 0.94)) ** 2;
  text(C, '放回后共 ' + (n + 1) + ' 张', 277, 452, 21, white);
  function layer(i: number, cy: number, face: boolean) {
    withLocal(C, x, cy, 0, () => {
      C.scale(squeeze, 0.48);
      box(C, -92, -93, 184, 186, 21, i % 2 ? '#9b7353' : '#f9deb3', '#251824', 2);
      if (face) {
        box(C, -92, -97, 184, 186, 21, '#233757', '#f7cb7d', 3);
        box(C, -82, -87, 164, 166, 15, null, '#b29260', 2);
        text(C, '✦', 0, -4, 75, gold);
      }
    });
  }

  for (let i = n; i > index; i--) layer(i, y + (i - index) * step + gap / 2, i === index + 1);
  if (!anim) {
    const spacing = 340 / Math.max(1, n);
    const stride = Math.max(1, Math.ceil(24 / spacing));
    const tick = (i: number) => n ? 65 + i * spacing : 235;
    for (let i = 0; i <= n; i++) {
      const selected = i === index;
      const color = selected ? gold : 'rgba(255,255,255,0.55)';
      line(C, tick(i), 387, tick(i), selected ? 401 : 394, color, selected ? 3 : 1);
      if (selected || (i % stride === 0 && Math.abs(i - index) >= stride))
        text(C, String(i + 1), tick(i), 413, selected ? 14 : 10, color);
    }
    const marker = tick(index);
    C.beginPath();
    C.moveTo(marker - 9, 367);
    C.lineTo(marker + 9, 367);
    C.lineTo(marker, 381);
    C.fillStyle = gold;
    C.fill();
    line(C, 196, y, 421, y, '#ffca6180', 3);
  }
  withLocal(C, 128 + (x - 128) * slide, y - Math.sin(slide * Math.PI) * 20, -0.12 * (1 - slide), () => {
    C.scale(squeeze, 0.99 - 0.51 * slide);
    C.shadowColor = '#ff7752';
    C.shadowBlur = 16;
    const size = (111 + 73 * slide) * (1 + 0.06 * Math.sin(seg(seal, 0.5, 0.62) * Math.PI));
    if (seal < 0.54) drawSprite(C, atlas, 3, 0, 0, size, 20, '#ffb56c');
    else {
      box(C, -92, -93, 184, 186, 20, '#233757', gold, 3);
      text(C, '✦', 0, 0, 75, gold);
    }
  });
  for (let i = index - 1; i >= 0; i--) layer(i, y + (i - index) * step - gap / 2, i === 0);
  if (pulse > 0) {
    withLocal(C, x, y, 0, () => {
      C.globalAlpha *= pulse;
      C.scale(squeeze, 0.48);
      box(C, -95, -96, 190, 192, 22, null, gold, 6);
    });
  }
}
