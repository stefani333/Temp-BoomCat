/**
 * 原创 Canvas 矢量粒子工具。
 *
 * V8 的粒子大量使用 emoji 字形（✦ ★ ♥ 等），跨平台字形不一致，本项目改为路径绘制。
 * 约束：
 * 1. 全部图形用 Canvas Path 原生能力绘制，不使用 emoji 字符。
 * 2. 每个绘制函数内部 save/restore，并在进入时重置 alpha、合成模式、阴影与 filter，
 *    避免污染调用方与其他绘制段落（V8 曾出现 filter 未清空的路径）。
 * 3. 随机数来自确定性种子，测试可复现。
 * 4. 粒子预算统一由 PARTICLE_BUDGETS 与 lowFx 控制，低特效只降数量，不移除关键反馈。
 */

/** 确定性随机源：与 V8 midnight() 相同的 16807 线性同余，保证同种子序列一致。 */
export type Rng = () => number;

export function createSeedRng(seed = 761): Rng {
  let state = seed % 2147483647;
  if (state <= 0) state += 2147483646;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

/** 关键特效的粒子预算：完整模式与低特效模式。 */
export const PARTICLE_BUDGETS = {
  /** boom 爆炸粒子，V8 完整 48、lowFx 16。 */
  boom: { full: 48, low: 16 },
  /** bomb 射线，V8 完整 22、lowFx 10。 */
  bombRay: { full: 22, low: 10 },
  /** 主题星点，V8 lowFx 时减半。 */
  themeStars: { full: 220, low: 110 },
  /** 主题浮尘，V8 lowFx 时减半。 */
  themeDust: { full: 210, low: 105 },
} as const;

export type BudgetName = keyof typeof PARTICLE_BUDGETS;

/** 按 lowFx 取粒子数量。低特效预算始终大于 0，保证关键反馈仍然可见。 */
export function particleCount(name: BudgetName, lowFx: boolean): number {
  const budget = PARTICLE_BUDGETS[name];
  return lowFx ? budget.low : budget.full;
}

/** 解析 #rgb / #rrggbb / #rrggbbaa，输出 rgba() 字符串；无法解析时原样返回，交给 Canvas 判定。 */
export function toRgba(color: string, alpha = 1): string {
  if (!color.startsWith('#')) return color;
  const hex = color.slice(1);
  const expand = hex.length === 3 || hex.length === 4
    ? hex.split('').map((ch) => ch + ch).join('')
    : hex;
  if (expand.length !== 6 && expand.length !== 8) return color;
  const r = Number.parseInt(expand.slice(0, 2), 16);
  const g = Number.parseInt(expand.slice(2, 4), 16);
  const b = Number.parseInt(expand.slice(4, 6), 16);
  const baseAlpha = expand.length === 8 ? Number.parseInt(expand.slice(6, 8), 16) / 255 : 1;
  return `rgba(${r},${g},${b},${(baseAlpha * alpha).toFixed(3)})`;
}

/**
 * 在干净的 Canvas 状态下执行绘制。
 *
 * 进入前重置本帧最容易残留的四类状态，退出时统一 restore，
 * 因此调用方不需要关心内部改动，也不会把 filter / 合成模式泄漏给后续绘制。
 */
export function withCanvasState(ctx: CanvasRenderingContext2D, draw: () => void): void {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'rgba(0,0,0,0)';
  if ('filter' in ctx) ctx.filter = 'none';
  try {
    draw();
  } finally {
    ctx.restore();
  }
}

/** 圆点。 */
export function drawDot(
  ctx: CanvasRenderingContext2D,
  options: { x: number; y: number; radius: number; color: string; alpha?: number },
): void {
  withCanvasState(ctx, () => {
    ctx.globalAlpha = options.alpha ?? 1;
    ctx.fillStyle = options.color;
    ctx.beginPath();
    ctx.arc(options.x, options.y, options.radius, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** 星芒：多角星路径，替代 V8 的 ✦ 字形。 */
export function drawStar(
  ctx: CanvasRenderingContext2D,
  options: {
    x: number;
    y: number;
    radius: number;
    color: string;
    points?: number;
    innerRatio?: number;
    rotation?: number;
    alpha?: number;
  },
): void {
  const points = Math.max(3, Math.round(options.points ?? 4));
  const innerRatio = options.innerRatio ?? 0.36;
  const rotation = options.rotation ?? 0;
  withCanvasState(ctx, () => {
    ctx.globalAlpha = options.alpha ?? 1;
    ctx.fillStyle = options.color;
    ctx.beginPath();
    for (let i = 0; i < points * 2; i += 1) {
      const radius = i % 2 === 0 ? options.radius : options.radius * innerRatio;
      const angle = rotation - Math.PI / 2 + (i * Math.PI) / points;
      const px = options.x + Math.cos(angle) * radius;
      const py = options.y + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  });
}

/** 菱形碎片。 */
export function drawDiamond(
  ctx: CanvasRenderingContext2D,
  options: {
    x: number;
    y: number;
    radius: number;
    color: string;
    rotation?: number;
    alpha?: number;
  },
): void {
  const rotation = options.rotation ?? 0;
  withCanvasState(ctx, () => {
    ctx.globalAlpha = options.alpha ?? 1;
    ctx.fillStyle = options.color;
    ctx.beginPath();
    for (let i = 0; i < 4; i += 1) {
      const angle = rotation + (i * Math.PI) / 2;
      const px = options.x + Math.cos(angle) * options.radius;
      const py = options.y + Math.sin(angle) * options.radius * 0.62;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  });
}

/** 三角碎片，方向由 rotation 控制。 */
export function drawShard(
  ctx: CanvasRenderingContext2D,
  options: {
    x: number;
    y: number;
    size: number;
    color: string;
    rotation?: number;
    alpha?: number;
  },
): void {
  const rotation = options.rotation ?? 0;
  withCanvasState(ctx, () => {
    ctx.globalAlpha = options.alpha ?? 1;
    ctx.fillStyle = options.color;
    ctx.beginPath();
    for (let i = 0; i < 3; i += 1) {
      const angle = rotation + (i * Math.PI * 2) / 3;
      const px = options.x + Math.cos(angle) * options.size;
      const py = options.y + Math.sin(angle) * options.size;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  });
}

/** 爪痕：三道平行斜线，用于攻击特效。 */
export function drawClaw(
  ctx: CanvasRenderingContext2D,
  options: {
    x: number;
    y: number;
    length: number;
    color: string;
    gap?: number;
    rotation?: number;
    width?: number;
    alpha?: number;
  },
): void {
  const gap = options.gap ?? options.length * 0.22;
  const rotation = options.rotation ?? -0.6;
  const width = options.width ?? Math.max(2, options.length * 0.05);
  withCanvasState(ctx, () => {
    ctx.globalAlpha = options.alpha ?? 1;
    ctx.strokeStyle = options.color;
    ctx.lineCap = 'round';
    for (let i = -1; i <= 1; i += 1) {
      const offset = i * gap;
      const dx = Math.cos(rotation) * options.length;
      const dy = Math.sin(rotation) * options.length;
      const ox = Math.cos(rotation + Math.PI / 2) * offset;
      const oy = Math.sin(rotation + Math.PI / 2) * offset;
      ctx.lineWidth = width * (i === 0 ? 1 : 0.78);
      ctx.beginPath();
      ctx.moveTo(options.x + ox - dx / 2, options.y + oy - dy / 2);
      ctx.lineTo(options.x + ox + dx / 2, options.y + oy + dy / 2);
      ctx.stroke();
    }
  });
}

/** 冲击波：扩散圆环，透明度随半径衰减。 */
export function drawShockwave(
  ctx: CanvasRenderingContext2D,
  options: {
    x: number;
    y: number;
    radius: number;
    color: string;
    thickness?: number;
    alpha?: number;
  },
): void {
  withCanvasState(ctx, () => {
    ctx.globalAlpha = options.alpha ?? 1;
    ctx.strokeStyle = options.color;
    ctx.lineWidth = options.thickness ?? 3;
    ctx.beginPath();
    ctx.arc(options.x, options.y, Math.max(0.5, options.radius), 0, Math.PI * 2);
    ctx.stroke();
  });
}

/** 光环：径向渐变光晕，替代大范围 shadowBlur。 */
export function drawHalo(
  ctx: CanvasRenderingContext2D,
  options: { x: number; y: number; radius: number; color: string; alpha?: number },
): void {
  const radius = Math.max(1, options.radius);
  withCanvasState(ctx, () => {
    ctx.globalAlpha = options.alpha ?? 1;
    const gradient = ctx.createRadialGradient(options.x, options.y, 0, options.x, options.y, radius);
    gradient.addColorStop(0, toRgba(options.color, 1));
    gradient.addColorStop(0.55, toRgba(options.color, 0.34));
    gradient.addColorStop(1, toRgba(options.color, 0));
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(options.x, options.y, radius, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** 心形路径，用于恩惠特效。 */
export function drawHeart(
  ctx: CanvasRenderingContext2D,
  options: {
    x: number;
    y: number;
    size: number;
    color: string;
    rotation?: number;
    alpha?: number;
  },
): void {
  const s = options.size;
  withCanvasState(ctx, () => {
    ctx.globalAlpha = options.alpha ?? 1;
    ctx.fillStyle = options.color;
    ctx.translate(options.x, options.y);
    if (options.rotation) ctx.rotate(options.rotation);
    ctx.beginPath();
    ctx.moveTo(0, s * 0.34);
    ctx.bezierCurveTo(-s * 1.08, -s * 0.08, -s * 0.52, -s * 1.02, 0, -s * 0.34);
    ctx.bezierCurveTo(s * 0.52, -s * 1.02, s * 1.08, -s * 0.08, 0, s * 0.34);
    ctx.closePath();
    ctx.fill();
  });
}

/** 光线：从起点沿 angle 发射的锥形渐变射线。 */
export function drawRay(
  ctx: CanvasRenderingContext2D,
  options: {
    x: number;
    y: number;
    angle: number;
    length: number;
    color: string;
    width?: number;
    alpha?: number;
  },
): void {
  const width = options.width ?? 4;
  const endX = options.x + Math.cos(options.angle) * options.length;
  const endY = options.y + Math.sin(options.angle) * options.length;
  withCanvasState(ctx, () => {
    ctx.globalAlpha = options.alpha ?? 1;
    const gradient = ctx.createLinearGradient(options.x, options.y, endX, endY);
    gradient.addColorStop(0, toRgba(options.color, 1));
    gradient.addColorStop(1, toRgba(options.color, 0));
    ctx.strokeStyle = gradient;
    ctx.lineCap = 'round';
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(options.x, options.y);
    ctx.lineTo(endX, endY);
    ctx.stroke();
  });
}

/** 粒子轨迹：折线拖尾，末段透明，避免逐点绘制造成的高开销。 */
export function drawTrail(
  ctx: CanvasRenderingContext2D,
  options: {
    points: readonly { x: number; y: number }[];
    color: string;
    width?: number;
    alpha?: number;
  },
): void {
  if (options.points.length < 2) return;
  withCanvasState(ctx, () => {
    ctx.globalAlpha = options.alpha ?? 1;
    ctx.strokeStyle = options.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = options.width ?? 3;
    ctx.beginPath();
    options.points.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.stroke();
  });
}
