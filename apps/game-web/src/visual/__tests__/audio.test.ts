import { describe, expect, it, vi } from 'vitest';
import { AudioScheduler, type AudioSchedulerOptions } from '../anim/audio';
import { createAnimMeta, type AnimMeta } from '../anim/meta';

function makeMeta(order: number, cues: AnimMeta['cues'] = [{ at: 0.5, sfx: 'tap' }, { at: 0.9, sfx: 'boom' }]): AnimMeta {
  return createAnimMeta({
    type: 'play',
    gameId: 'game-1',
    stateVersion: 1,
    order,
    effect: 'play',
    duration: 1000,
    cues,
  });
}

function createHarness(overrides: Partial<AudioSchedulerOptions> = {}) {
  let now = 0;
  let timer: (() => void) | null = null;
  let delay = -1;
  let timerCount = 0;
  const plays: { name: string; at: number }[] = [];
  const scheduler = new AudioScheduler({
    now: () => now,
    scheduleTimer: (fn, delayMs) => {
      timer = fn;
      delay = delayMs;
      timerCount += 1;
      return timerCount;
    },
    clearTimer: () => {
      timer = null;
    },
    createAudio: () => ({ play: () => undefined }),
    onPlay: (name) => plays.push({ name, at: now }),
    ...overrides,
  });
  return {
    scheduler,
    plays,
    get delay() {
      return delay;
    },
    get hasTimer() {
      return timer !== null;
    },
    advance(ms: number) {
      now += ms;
      const fn = timer;
      timer = null;
      fn?.();
    },
  };
}

describe('音频调度器', () => {
  it('发牌和抽牌使用柔和音源，攻击和落牌保留原音源', () => {
    const sources: string[] = [];
    const harness = createHarness({
      createAudio: src => ({ play: () => { sources.push(src); } }),
    });
    harness.scheduler.startAnimation({ ...makeMeta(2, [{ at: 0, sfx: 'deal' }]), effect: 'deal' });
    harness.advance(0);
    harness.scheduler.startAnimation({ ...makeMeta(0, []), effect: 'draw' });
    harness.advance(0);
    harness.scheduler.startAnimation({ ...makeMeta(1, [{ at: 0.4, sfx: 'tap' }]), effect: 'attack' });
    harness.advance(0);
    harness.advance(400);
    expect(sources).toEqual([
      expect.stringMatching(/clay\/deal-soft\.wav$/),
      expect.stringMatching(/clay\/draw-soft\.wav$/),
      expect.stringMatching(/sfx\/attack\.mp3$/),
      expect.stringMatching(/sfx\/tap\.mp3$/),
    ]);
  });

  it('起音与进度音效分开调度，播放回调只有音效名和动画 ID', () => {
    const onPlay = vi.fn();
    const harness = createHarness({ onPlay });
    const meta: AnimMeta = {
      ...makeMeta(0, [{ at: 0.9, sfx: 'tap' }]),
      effect: 'draw',
      cards: [{ cardId: 'private', key: 'attack', label: '攻击', visibility: 'self' }],
    };
    harness.scheduler.startAnimation(meta);
    harness.advance(0);
    expect(onPlay).toHaveBeenCalledWith('draw', meta.id);
    harness.advance(900);
    expect(onPlay).toHaveBeenCalledWith('tap', meta.id);
    expect(JSON.stringify(onPlay.mock.calls)).not.toContain('private');
  });

  it('按动画进度触发 cue，并用统一时钟而不是帧回调', () => {
    const harness = createHarness();
    const meta = makeMeta(0);
    expect(harness.scheduler.startAnimation(meta, 0)).toBe(true);
    expect(harness.delay).toBe(500);

    harness.advance(499);
    expect(harness.plays).toEqual([]);

    harness.advance(1);
    expect(harness.plays).toEqual([{ name: 'tap', at: 500 }]);
    expect(harness.delay).toBe(400);

    harness.advance(400);
    expect(harness.plays).toEqual([
      { name: 'tap', at: 500 },
      { name: 'boom', at: 900 },
    ]);
    expect(harness.hasTimer).toBe(false);
    expect(harness.scheduler.pendingCues).toBe(0);
  });

  it('过期不补播，任务结束后不重复登记', () => {
    const harness = createHarness();
    const meta = makeMeta(0);
    harness.scheduler.startAnimation(meta, 0);
    harness.advance(1500);
    expect(harness.plays).toEqual([]);
    expect(harness.scheduler.startAnimation(meta)).toBe(false);
  });

  it('同一事件重复登记只生效一次', () => {
    const harness = createHarness();
    const meta = makeMeta(0);
    expect(harness.scheduler.startAnimation(meta, 0)).toBe(true);
    expect(harness.scheduler.startAnimation(meta, 0)).toBe(false);
    expect(harness.scheduler.pendingCues).toBe(2);
  });

  it('取消单个动画后不再播放后续音效', () => {
    const harness = createHarness();
    const meta = makeMeta(0);
    harness.scheduler.startAnimation(meta, 0);
    harness.advance(500);
    expect(harness.plays).toHaveLength(1);

    expect(harness.scheduler.cancelAnimation(meta.id)).toBe(true);
    expect(harness.scheduler.pendingCues).toBe(0);
    expect(harness.hasTimer).toBe(false);
    harness.advance(1000);
    expect(harness.plays).toHaveLength(1);
  });

  it('静音时不登记、不播放；切换静音会取消已排队音效', () => {
    const harness = createHarness({ muted: true });
    expect(harness.scheduler.startAnimation(makeMeta(0), 0)).toBe(false);
    expect(harness.scheduler.pendingCues).toBe(0);

    harness.scheduler.setMuted(false);
    harness.scheduler.startAnimation(makeMeta(1), 0);
    expect(harness.scheduler.pendingCues).toBe(2);
    harness.scheduler.setMuted(true);
    expect(harness.scheduler.pendingCues).toBe(0);
    expect(harness.hasTimer).toBe(false);
  });

  it('lowFx 只过滤装饰性 tap，关键音效保留', () => {
    const harness = createHarness({ lowFx: true });
    harness.scheduler.startAnimation(makeMeta(0), 0);
    expect(harness.scheduler.pendingCues).toBe(1);
    harness.advance(1000);
    expect(harness.plays.map((play) => play.name)).toEqual(['boom']);
  });

  it('音频资源不可用时静默降级，且不反复重试', () => {
    const createAudio = vi.fn(() => null);
    const harness = createHarness({ createAudio });
    harness.scheduler.startAnimation(makeMeta(0, [{ at: 0.5, sfx: 'tap' }, { at: 0.8, sfx: 'tap' }]), 0);
    expect(() => harness.advance(500)).not.toThrow();
    expect(harness.plays).toEqual([]);
    harness.advance(300);
    expect(createAudio).toHaveBeenCalledTimes(1);
  });

  it('播放被浏览器拒绝时不抛错，重复 cue 不堆积任务', () => {
    const createAudio = vi.fn(() => ({
      play: () => Promise.reject(new Error('NotAllowedError')),
    }));
    const harness = createHarness({ createAudio });
    harness.scheduler.startAnimation(makeMeta(0, [{ at: 0.1, sfx: 'tap' }, { at: 0.2, sfx: 'tap' }]), 0);
    expect(() => harness.advance(200)).not.toThrow();
    expect(createAudio).toHaveBeenCalledTimes(1);
    expect(harness.scheduler.pendingCues).toBe(0);
  });

  it('手势恢复只允许新声音，不补播旧事件', async () => {
    const play = vi.fn().mockRejectedValueOnce(new Error('blocked'));
    const { scheduler } = createHarness({ createAudio: () => ({ play }) });
    scheduler.selectionFeedback();
    await Promise.resolve();
    scheduler.selectionFeedback();
    expect(play).toHaveBeenCalledTimes(1);
    scheduler.retryAfterGesture();
    scheduler.selectionFeedback();
    expect(play).toHaveBeenCalledTimes(2);
  });

  it('播放方法同步抛错时不影响动画与游戏', () => {
    const harness = createHarness({
      createAudio: () => ({
        play: () => {
          throw new Error('device busy');
        },
      }),
    });
    harness.scheduler.startAnimation(makeMeta(0), 0);
    expect(() => harness.advance(500)).not.toThrow();
    expect(harness.scheduler.pendingCues).toBe(1);
  });

  it('dispose 清理全部任务与定时器', () => {
    const harness = createHarness();
    harness.scheduler.startAnimation(makeMeta(0), 0);
    harness.scheduler.dispose();
    expect(harness.scheduler.pendingCues).toBe(0);
    expect(harness.hasTimer).toBe(false);
    harness.advance(2000);
    expect(harness.plays).toEqual([]);
    expect(harness.scheduler.startAnimation(makeMeta(1), 0)).toBe(false);
  });

  it('任务数量有上限，快速连续事件不会无限堆积', () => {
    const harness = createHarness();
    for (let i = 0; i < 40; i += 1) {
      harness.scheduler.startAnimation(makeMeta(i), 0);
    }
    expect(harness.scheduler.pendingTasks).toBeLessThanOrEqual(16);
  });
});

describe('牌桌触觉与音效联动', () => {
  it('长按和紧随其后的点击只震动一次，静音、低特效及卸载后均停止反馈', () => {
    const vibrate = vi.fn();
    const { scheduler, plays, advance } = createHarness({ vibrate });
    scheduler.longPressFeedback();
    scheduler.selectionFeedback();
    expect(vibrate.mock.calls).toEqual([[12]]);
    advance(100);
    scheduler.setMuted(true);
    scheduler.longPressFeedback();
    scheduler.selectionFeedback();
    scheduler.setMuted(false);
    scheduler.setLowFx(true);
    scheduler.longPressFeedback();
    scheduler.selectionFeedback();
    scheduler.setLowFx(false);
    scheduler.dispose();
    scheduler.selectionFeedback();
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(plays).toEqual([{ name: 'tap', at: 0 }]);
  });

  it('中途开启低特效跳过已排队点击声，保留关键声音并关闭震动', () => {
    const vibrate = vi.fn();
    const { scheduler, plays, advance } = createHarness({ vibrate });
    scheduler.startAnimation(makeMeta(0));
    scheduler.setLowFx(true);
    advance(500);
    advance(400);
    expect(plays).toEqual([{ name: 'boom', at: 900 }]);
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('仅本人获胜时补充结算音，震动异常不影响播放', () => {
    const vibrate = vi.fn(() => { throw new Error('unsupported'); });
    const { scheduler, plays, advance } = createHarness({ vibrate });
    for (const mine of [false, true]) {
      const meta = makeMeta(Number(mine), []);
      scheduler.startAnimation({ ...meta, type: 'win', effect: 'win', params: { ...meta.params, mine } });
      advance(0);
      expect(plays).toHaveLength(Number(mine));
    }
    expect(plays[0]?.name).toBe('clear');
    expect(vibrate).toHaveBeenCalledWith(16);
  });
});
