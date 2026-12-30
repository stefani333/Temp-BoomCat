import { expect, it } from 'vitest';
import { fitLandscape } from './stage';

it.each([[546,793], [720,405], [1280,720], [1440,900], [1920,1080], [2560,1080], [800,360]])(
  '%i × %i 桌面窗口完整容纳横屏画面，至少一边贴合窗口',
  (w, h) => {
    const { width, height, scale } = fitLandscape(w, h);
    expect(height).toBeGreaterThanOrEqual(360);
    expect(height).toBeLessThanOrEqual(430);
    expect(width / height).toBeGreaterThanOrEqual(16 / 9);
    expect(width / height).toBeLessThanOrEqual(20 / 9);
    expect(width * scale).toBeLessThanOrEqual(w + 0.001);
    expect(height * scale).toBeLessThanOrEqual(h + 0.001);
    expect(Math.min(w - width * scale, h - height * scale)).toBeCloseTo(0);
  },
);
