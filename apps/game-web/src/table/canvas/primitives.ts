/**
 * Canvas 绘制原语，语义与 V8 的 path/box/text/line/local/sprite/tile 对齐。
 * 所有函数只使用传入的 ctx，不持有全局状态。
 */

import { PALETTE } from '../../visual/tokens';
import type { AtlasImages } from './atlas';

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function box(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill?: string | CanvasGradient | null,
  border?: string | null,
  borderWidth = 3,
): void {
  roundRect(ctx, x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = borderWidth;
    ctx.stroke();
  }
}

export function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  size = 18,
  color: string = PALETTE.white,
  maxWidth = 1010,
  outline = 0,
): void {
  ctx.font = `bold ${size}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if (outline) {
    ctx.lineWidth = outline;
    ctx.strokeStyle = PALETTE.ink;
    ctx.strokeText(value, x, y, maxWidth);
  }
  ctx.fillStyle = color;
  ctx.fillText(value, x, y, maxWidth);
}

export function line(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  u: number,
  v: number,
  color: string,
  width: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(u, v);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.stroke();
}

export function withLocal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  draw: () => void,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  draw();
  ctx.restore();
}

/** 从 3×3 图集裁切精灵；图集未就绪时画占位底，保证布局稳定。 */
export function drawSprite(
  ctx: CanvasRenderingContext2D,
  atlas: AtlasImages,
  id: number,
  x: number,
  y: number,
  d: number,
  r = d * 0.25,
  tint: string = PALETTE.white,
): void {
  const image = id < 9 ? atlas.a : atlas.b;
  const half = d / 2;
  ctx.save();
  roundRect(ctx, x - half, y - half, d, d, r);
  ctx.clip();
  if (image) {
    const index = ((id % 9) + 9) % 9;
    const s = image.width / 3;
    const u = (index % 3) * s;
    const v = Math.floor(index / 3) * s;
    const pad = 6;
    try {
      ctx.drawImage(image, u + pad, v + pad, s - pad * 2, s - pad * 2, x - half, y - half, d, d);
    } catch {
      // 图集尚未解码完成时忽略，下一帧重试
    }
  } else {
    const gradient = ctx.createLinearGradient(x - half, y - half, x + half, y + half);
    gradient.addColorStop(0, '#2c3f66');
    gradient.addColorStop(1, '#151d33');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - half, y - half, d, d);
  }
  ctx.restore();
  box(ctx, x - half, y - half, d, d, r, null, PALETTE.ink, 7);
  box(ctx, x - half, y - half, d, d, r, null, tint, 3);
}

/** 卡面：精灵 + 底部名称条，对应 V8 tile()。 */
export function drawTile(
  ctx: CanvasRenderingContext2D,
  atlas: AtlasImages,
  spriteIndex: number | null,
  label: string,
  x: number,
  y: number,
  d: number,
  tint: string = PALETTE.white,
): void {
  if (spriteIndex === null) {
    box(ctx, x - d * 0.46, y - d * 0.36, d * 0.92, d * 0.72, d * 0.16, '#24304f', PALETTE.ink, 3);
    text(ctx, label, x, y - d * 0.05, Math.max(10, d * 0.16), PALETTE.white, d * 0.84);
    return;
  }
  drawSprite(ctx, atlas, spriteIndex, x, y, d, d * 0.24, tint);
  const plateY = y + d * 0.31;
  box(ctx, x - d * 0.46, plateY, d * 0.92, 25, 11, tint, PALETTE.ink, 2);
  text(ctx, label, x, plateY + 12, 16, PALETTE.ink, d * 0.82);
}

/** 卡背，用于隐藏信息场景。 */
export function drawCardBack(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  box(ctx, x - w / 2, y - h / 2, w, h, 13, PALETTE.cardBackFill, PALETTE.cardBackBorder, 2);
  box(ctx, x - w / 2 + 6, y - h / 2 + 6, w - 12, h - 12, 9, null, PALETTE.cardBackInner, 1);
  withLocal(ctx, x, y, 0, () => {
    const unit = Math.min(w, h) / 86;
    ctx.scale(unit, unit);
    ctx.beginPath();
    for (let j = 0; j < 8; j++) {
      const r = j % 2 ? 7 : 15;
      const angle = j * Math.PI / 4;
      ctx.lineTo(r * Math.cos(angle), r * Math.sin(angle));
    }
    ctx.closePath();
    ctx.fillStyle = PALETTE.gold;
    ctx.fill();
    for (let i = 0; i < 16; i += 1) {
      withLocal(ctx, 0, 0, (i * Math.PI) / 8, () => {
        line(ctx, 0, 20, 0, i % 2 ? 24 : 30, PALETTE.cardBackGlyph, 1.3);
      });
    }
  });
}
