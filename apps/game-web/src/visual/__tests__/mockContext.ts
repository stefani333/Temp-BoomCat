import { vi } from 'vitest';

/** 记录状态的 Canvas 2D mock：只实现粒子工具实际调用到的方法。 */
export function createMockContext() {
  let stack: Record<string, unknown>[] = [];
  const state = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    shadowBlur: 0,
    shadowColor: 'rgba(0,0,0,0)',
    filter: 'none',
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
  };

  const ctx = {
    ...state,
    save: vi.fn(() => {
      stack.push({
        globalAlpha: ctx.globalAlpha,
        globalCompositeOperation: ctx.globalCompositeOperation,
        shadowBlur: ctx.shadowBlur,
        shadowColor: ctx.shadowColor,
        filter: ctx.filter,
        fillStyle: ctx.fillStyle,
        strokeStyle: ctx.strokeStyle,
        lineWidth: ctx.lineWidth,
      });
    }),
    restore: vi.fn(() => {
      const previous = stack.pop();
      if (!previous) return;
      Object.assign(ctx, previous);
    }),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    quadraticCurveTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    strokeText: vi.fn(),
    fillText: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    setTransform: vi.fn(),
    clip: vi.fn(),
    arcTo: vi.fn(),
    measureText: vi.fn(() => ({ width: 40 })),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  };

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    raw: ctx,
    get depth() {
      return stack.length;
    },
    reset() {
      stack = [];
    },
  };
}

export type MockContext = ReturnType<typeof createMockContext>;
