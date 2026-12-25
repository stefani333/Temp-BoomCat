import { describe, expect, it } from 'vitest';
import {
  CUES,
  DEAL_TAIL_MS,
  DUR,
  EASE,
  FALLBACK_DURATION,
  KEY_SEQUENCE_KINDS,
  TAP_DURATION,
  clamp01,
  cuesFor,
  effectDuration,
  seg,
} from '../animation';

describe('V8 动画参数', () => {
  it('DUR 与 V8 源码完全一致', () => {
    expect(DUR).toEqual({
      defuse: 1780,
      insert: 1450,
      bomb: 1580,
      boom: 1700,
      play: 1500,
      nope: 1100,
      draw: 560,
      turn: 900,
      seeFuture: 1200,
      clear: 510,
      give: 860,
    });
    expect(FALLBACK_DURATION).toBe(1160);
    expect(TAP_DURATION).toBe(60);
    expect(DEAL_TAIL_MS).toBe(320);
  });

  it('EASE 在 0 与 1 端点取值正确', () => {
    for (const [name, fn] of Object.entries(EASE)) {
      expect(fn(0), `${name}(0)`).toBeCloseTo(0, 6);
      expect(fn(1), `${name}(1)`).toBeCloseTo(1, 6);
    }
    expect(EASE.outBack(0.5)).toBeCloseTo(1 + 2.70158 * -0.125 + 1.70158 * 0.25, 6);
  });

  it('clamp01 与 seg 与 V8 行为一致', () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(2)).toBe(1);
    expect(clamp01(0.3)).toBeCloseTo(0.3, 6);
    expect(seg(0.5, 0.2, 1)).toBeCloseTo(0.375, 6);
    expect(seg(0.1, 0.2, 1)).toBe(0);
    expect(seg(1, 0.2, 1)).toBe(1);
  });

  it('CUES 与 V8 第 3692-3708 行的触发点一致', () => {
    expect(CUES.bomb).toEqual([{ at: 0.27, sfx: 'boom' }]);
    expect(CUES.boom).toEqual([{ at: 0.065, sfx: 'bomb' }]);
    expect(CUES.defuse).toEqual([{ at: 0.44, sfx: 'tap' }]);
    expect(CUES.attack).toEqual([{ at: 0.4, sfx: 'tap' }]);
    expect(CUES.skip).toEqual([{ at: 0.4, sfx: 'tap' }]);
    expect(CUES.shuffle).toEqual([{ at: 0.76, sfx: 'shuffle' }]);
    expect(CUES.favor).toEqual([{ at: 0.34, sfx: 'tap' }]);
    expect(CUES.seeFuture).toEqual([{ at: 0.46, sfx: 'tap' }]);
    expect(CUES.draw).toEqual([{ at: 0.9, sfx: 'tap' }]);
    expect(CUES.give).toEqual([{ at: 0.84, sfx: 'tap' }]);
    for (const cat of ['burger', 'iceCream', 'fries', 'friedChicken', 'burrito'] as const) {
      expect(CUES[cat]).toEqual([{ at: 0.44, sfx: cat }]);
    }
    expect(cuesFor('play')).toEqual([]);
  });

  it('effectDuration 复现 V8 run() 的时长分支', () => {
    expect(effectDuration('defuse')).toBe(1780);
    expect(effectDuration('draw')).toBe(560);
    expect(effectDuration('turn')).toBe(900);
    expect(effectDuration('seeFuture')).toBe(1200);
    expect(effectDuration('give')).toBe(860);
    expect(effectDuration('clear')).toBe(510);
    expect(effectDuration('tap')).toBe(60);
    expect(effectDuration('attack')).toBe(1160);
    expect(effectDuration('play')).toBe(1500);
    // 出牌过场驱动时，无论内部特效是什么都用 DUR.play
    expect(effectDuration('boom', { fromPlay: true })).toBe(1500);
    expect(effectDuration('deal', { dealLastDelay: 400 })).toBe(720);
    expect(effectDuration('deal')).toBe(320);
  });

  it('关键演出清单覆盖炸弹与爆炸', () => {
    expect(KEY_SEQUENCE_KINDS).toContain('boom');
    expect(KEY_SEQUENCE_KINDS).toContain('bomb');
  });
});
