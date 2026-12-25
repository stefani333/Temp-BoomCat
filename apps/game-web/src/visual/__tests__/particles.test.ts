import { describe, expect, it, vi } from 'vitest';
import {
  PARTICLE_BUDGETS,
  createSeedRng,
  drawClaw,
  drawDiamond,
  drawDot,
  drawHalo,
  drawHeart,
  drawRay,
  drawShard,
  drawShockwave,
  drawStar,
  drawTrail,
  particleCount,
  toRgba,
  withCanvasState,
} from '../particles';
import { createMockContext } from './mockContext';

describe('确定性随机种子', () => {
  it('同种子产生同序列，落在 [0,1)', () => {
    const a = createSeedRng(761);
    const b = createSeedRng(761);
    const first = [a(), a(), a(), a()];
    const second = [b(), b(), b(), b()];
    expect(first).toEqual(second);
    expect(createSeedRng(761)()).not.toBe(createSeedRng(762)());
    const rng = createSeedRng(42);
    for (let i = 0; i < 50; i += 1) {
      const value = rng();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('粒子预算', () => {
  it('lowFx 降低数量但保留关键反馈', () => {
    expect(PARTICLE_BUDGETS.boom).toEqual({ full: 48, low: 16 });
    expect(PARTICLE_BUDGETS.bombRay).toEqual({ full: 22, low: 10 });
    expect(particleCount('boom', false)).toBe(48);
    expect(particleCount('boom', true)).toBe(16);
    expect(particleCount('bombRay', true)).toBe(10);
    expect(particleCount('themeStars', true)).toBe(PARTICLE_BUDGETS.themeStars.full / 2);
    for (const name of Object.keys(PARTICLE_BUDGETS) as (keyof typeof PARTICLE_BUDGETS)[]) {
      expect(particleCount(name, true)).toBeGreaterThan(0);
      expect(particleCount(name, true)).toBeLessThanOrEqual(particleCount(name, false));
    }
  });

  it('低特效下爆炸仍绘制 16 个可辨识粒子', () => {
    const mock = createMockContext();
    const rng = createSeedRng(7);
    const count = particleCount('boom', true);
    for (let i = 0; i < count; i += 1) {
      drawDot(mock.ctx, {
        x: 100 + rng() * 200,
        y: 100 + rng() * 100,
        radius: 2 + rng() * 4,
        color: '#ffdc59',
        alpha: 0.8,
      });
    }
    expect(mock.raw.arc).toHaveBeenCalledTimes(16);
    expect(mock.depth).toBe(0);
  });
});

describe('矢量绘制与 Canvas 状态', () => {
  const cases: Array<[string, (ctx: CanvasRenderingContext2D) => void]> = [
    ['dot', (ctx) => drawDot(ctx, { x: 1, y: 2, radius: 3, color: '#ffdc59' })],
    ['star', (ctx) => drawStar(ctx, { x: 1, y: 2, radius: 8, color: '#ffdc59', points: 4 })],
    ['diamond', (ctx) => drawDiamond(ctx, { x: 1, y: 2, radius: 6, color: '#fff3da', rotation: 0.4 })],
    ['shard', (ctx) => drawShard(ctx, { x: 1, y: 2, size: 5, color: '#ffdc59' })],
    ['claw', (ctx) => drawClaw(ctx, { x: 1, y: 2, length: 40, color: '#ff9aa6', rotation: -0.6 })],
    ['shockwave', (ctx) => drawShockwave(ctx, { x: 1, y: 2, radius: 20, color: '#ffdc59' })],
    ['halo', (ctx) => drawHalo(ctx, { x: 1, y: 2, radius: 30, color: '#ffd86b', alpha: 0.5 })],
    ['heart', (ctx) => drawHeart(ctx, { x: 1, y: 2, size: 10, color: '#ff6f91' })],
    ['ray', (ctx) => drawRay(ctx, { x: 1, y: 2, angle: 0.5, length: 60, color: '#ffdc59' })],
    ['trail', (ctx) => drawTrail(ctx, { points: [{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 8 }], color: '#fff3da' })],
  ];

  it.each(cases)('%s 绘制后 Canvas 状态与调用前一致', (_name, draw) => {
    const mock = createMockContext();
    // 调用前故意留下脏状态，验证不会被继承或泄漏
    mock.raw.globalAlpha = 0.35;
    mock.raw.filter = 'blur(2px)';
    mock.raw.globalCompositeOperation = 'lighter';
    mock.raw.shadowBlur = 12;
    mock.raw.fillStyle = '#123456';

    draw(mock.ctx);

    expect(mock.depth).toBe(0);
    expect(mock.raw.globalAlpha).toBeCloseTo(0.35, 6);
    expect(mock.raw.filter).toBe('blur(2px)');
    expect(mock.raw.globalCompositeOperation).toBe('lighter');
    expect(mock.raw.shadowBlur).toBe(12);
    expect(mock.raw.fillStyle).toBe('#123456');
    expect(mock.raw.save).toHaveBeenCalled();
    expect(mock.raw.restore).toHaveBeenCalled();
  });

  it('绘制过程中不携带脏 alpha、合成模式、阴影与 filter', () => {
    const mock = createMockContext();
    mock.raw.globalAlpha = 0.2;
    mock.raw.globalCompositeOperation = 'multiply';
    mock.raw.shadowBlur = 20;
    mock.raw.filter = 'grayscale(1)';
    const seen: Record<string, unknown> = {};
    mock.raw.createRadialGradient = vi.fn(() => {
      seen.alphaAtGradient = mock.raw.globalAlpha;
      seen.compositeAtGradient = mock.raw.globalCompositeOperation;
      seen.shadowAtGradient = mock.raw.shadowBlur;
      seen.filterAtGradient = mock.raw.filter;
      return { addColorStop: vi.fn() };
    });
    drawHalo(mock.ctx, { x: 10, y: 10, radius: 20, color: '#ffd86b' });
    expect(seen.alphaAtGradient).toBe(1);
    expect(seen.compositeAtGradient).toBe('source-over');
    expect(seen.shadowAtGradient).toBe(0);
    expect(seen.filterAtGradient).toBe('none');
  });

  it('withCanvasState 在绘制抛错时仍然恢复状态', () => {
    const mock = createMockContext();
    expect(() => {
      withCanvasState(mock.ctx, () => {
        throw new Error('boom');
      });
    }).toThrow('boom');
    expect(mock.depth).toBe(0);
  });

  it('星芒与爪痕使用路径绘制，不使用 emoji 字符', () => {
    const mock = createMockContext();
    drawStar(mock.ctx, { x: 0, y: 0, radius: 6, color: '#ffdc59', points: 6 });
    expect(mock.raw.lineTo).toHaveBeenCalledTimes(11);
    const claw = createMockContext();
    drawClaw(claw.ctx, { x: 0, y: 0, length: 30, color: '#ff9aa6' });
    expect(claw.raw.stroke).toHaveBeenCalledTimes(3);
  });

  it('toRgba 支持三位、六位与八位十六进制，非颜色值原样返回', () => {
    expect(toRgba('#fff', 0.5)).toBe('rgba(255,255,255,0.500)');
    expect(toRgba('#ffdc59', 0.25)).toBe('rgba(255,220,89,0.250)');
    expect(toRgba('#ffdc5980')).toBe('rgba(255,220,89,0.502)');
    expect(toRgba('rgba(1,2,3,.4)')).toBe('rgba(1,2,3,.4)');
  });
});
