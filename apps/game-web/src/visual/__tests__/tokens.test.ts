import { describe, expect, it } from 'vitest';
import {
  CARD_METRICS,
  FEEDBACK_TIMING,
  PALETTE,
  PANEL_METRICS,
  PLAYER_METRICS,
  STAGE,
  THEMES,
  TYPOGRAPHY,
  getTheme,
} from '../tokens';

describe('V8 视觉 tokens', () => {
  it('舞台尺寸与 V8 固定画布一致', () => {
    expect(STAGE).toEqual({ width: 1060, height: 510, sceneryScale: 2 });
  });

  it('基础色板包含 V8 paint() 的三个基础色', () => {
    expect(PALETTE.ink).toBe('#19102e');
    expect(PALETTE.gold).toBe('#ffdc59');
    expect(PALETTE.white).toBe('#fff3da');
  });

  it('四套主题字段完整且与 V8 settings() 配色一致', () => {
    expect(THEMES).toHaveLength(4);
    expect(THEMES.map((theme) => theme.title)).toEqual(['午夜天台', '暗夜古堡', '暖灯山居', '极光雪林']);
    expect(THEMES.map((theme) => theme.felt)).toEqual(['#226467', '#45233b', '#8b3328', '#215178']);
    expect(THEMES.map((theme) => theme.accent)).toEqual(['#ffc666', '#ff6872', '#ffdc83', '#76ffe2']);
    expect(THEMES.map((theme) => theme.bodyBackground)).toEqual(['#080f22', '#060510', '#30141e', '#0a1d35']);
    for (const theme of THEMES) {
      expect(theme.skyGradient).toHaveLength(4);
      expect(theme.track.length).toBeGreaterThan(0);
      expect(Number.isInteger(theme.avatarIndex)).toBe(true);
    }
  });

  it('主题越界回退到午夜天台，不会返回 undefined', () => {
    expect(getTheme(9).id).toBe(0);
    expect(getTheme(-1).id).toBe(0);
    expect(getTheme(2).title).toBe('暖灯山居');
  });

  it('卡牌、玩家、面板几何来自 V8 实际数值', () => {
    expect(CARD_METRICS.pile).toMatchObject({ width: 96, height: 94, radius: 15 });
    expect(CARD_METRICS.handSingleRow).toMatchObject({ step: 112, span: 600, maxWidth: 104, y: 406 });
    expect(CARD_METRICS.handDoubleRow).toMatchObject({ step: 86, maxWidth: 66, firstRowY: 355, rowGap: 94 });
    expect(PLAYER_METRICS.opponent.avatarSize).toBe(74);
    expect(PLAYER_METRICS.opponent.plate).toMatchObject({ width: 154, height: 31, radius: 15 });
    expect(PLAYER_METRICS.self.avatarSize).toBe(43);
    expect(PANEL_METRICS.popup).toMatchObject({ x: 104, y: 49, width: 852, height: 416, radius: 34 });
    expect(PANEL_METRICS.button).toMatchObject({ height: 43, radius: 14, bounceMs: 160 });
    expect(FEEDBACK_TIMING.handSpring).toEqual({ stiffness: 260, damping: 18 });
  });

  it('所有几何与字号为正数，避免 0 或负数进入绘制', () => {
    const values = [
      ...Object.values(CARD_METRICS),
      ...Object.values(PLAYER_METRICS),
      ...Object.values(PANEL_METRICS),
      ...Object.values(TYPOGRAPHY),
      STAGE.width,
      STAGE.height,
    ];
    const numbers: number[] = [];
    const collect = (value: unknown): void => {
      if (typeof value === 'number') numbers.push(value);
      else if (value && typeof value === 'object') Object.values(value).forEach(collect);
    };
    values.forEach(collect);
    expect(numbers.length).toBeGreaterThan(0);
    for (const value of numbers) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
    }
  });
});
