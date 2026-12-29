import { describe, expect, it } from 'vitest';
import { AnimationQueue, RECENT_ID_LIMIT } from '../anim/lifecycle';
import { createAnimMeta, type AnimMeta } from '../anim/meta';

function makeMeta(
  order: number,
  overrides: Partial<Parameters<typeof createAnimMeta>[0]> = {},
): AnimMeta {
  return createAnimMeta({
    type: 'play',
    gameId: 'game-1',
    stateVersion: 1,
    order,
    effect: 'play',
    duration: 1000,
    cues: [{ at: 0.5, sfx: 'tap' }],
    ...overrides,
  });
}

describe('动画生命周期', () => {
  it('入队后立即开始，按统一时钟推进进度', () => {
    let now = 0;
    const started: string[] = [];
    const queue = new AnimationQueue({ now: () => now, onStart: (meta) => started.push(meta.id) });
    const meta = makeMeta(0);
    expect(queue.enqueue([meta])).toHaveLength(1);
    expect(queue.isAnimating).toBe(true);
    expect(started).toEqual([meta.id]);

    now = 400;
    queue.update();
    expect(queue.current?.progress).toBeCloseTo(0.4, 6);
    expect(queue.current?.phase).toBe('playing');
  });

  it('按进度触发 cue，完成后自动接上下一个', () => {
    let now = 0;
    const cues: number[] = [];
    const completed: string[] = [];
    const queue = new AnimationQueue({
      now: () => now,
      onCue: (cue) => cues.push(cue.at),
      onComplete: (meta) => completed.push(meta.id),
    });
    const first = makeMeta(0, {
      duration: 1000,
      cues: [{ at: 0.5, sfx: 'tap' }, { at: 0.9, sfx: 'boom' }],
    });
    const second = makeMeta(1, { type: 'turn', effect: 'turn' });
    queue.enqueue([first, second]);

    now = 499;
    queue.update();
    expect(cues).toEqual([]);
    now = 900;
    queue.update();
    expect(cues).toEqual([0.5, 0.9]);
    now = 1000;
    queue.update();
    expect(completed).toEqual([first.id]);
    expect(queue.currentMeta?.id).toBe(second.id);

    now = 2000;
    queue.update();
    expect(completed).toEqual([first.id, second.id]);
    expect(queue.isAnimating).toBe(false);
  });

  it('普通动画可快进，关键演出不可被用户跳过', () => {
    let now = 0;
    const queue = new AnimationQueue({ now: () => now });
    const normal = makeMeta(0);
    queue.enqueue([normal]);
    expect(queue.skip()).toBe(true);
    expect(queue.isAnimating).toBe(false);

    const bomb = makeMeta(1, { type: 'bomb', effect: 'bomb', duration: 1580 });
    queue.enqueue([bomb]);
    expect(bomb.skippable).toBe(false);
    expect(bomb.keySequence).toBe(true);
    expect(queue.skip()).toBe(false);
    expect(queue.currentMeta?.id).toBe(bomb.id);
    expect(queue.current?.phase).toBe('playing');
  });

  it('关键演出允许被取消（页面卸载、断线、退出房间）', () => {
    let now = 0;
    const cancelled: string[] = [];
    const queue = new AnimationQueue({ now: () => now, onCancel: (meta) => cancelled.push(meta.id) });
    const bomb = makeMeta(0, { type: 'bomb', effect: 'bomb' });
    queue.enqueue([bomb]);
    expect(queue.cancel(bomb.id)).toBe(true);
    expect(cancelled).toEqual([bomb.id]);
    expect(queue.isAnimating).toBe(false);
  });

  it('重复事件只入队一次', () => {
    let now = 0;
    const queue = new AnimationQueue({ now: () => now, capacity: 4 });
    const meta = makeMeta(0);
    queue.enqueue([meta]);
    expect(queue.enqueue([meta])).toHaveLength(0);
    expect(queue.currentMeta?.id).toBe(meta.id);
    expect(queue.queuedCount).toBe(0);
  });

  it('队列有上限，溢出时丢弃最旧的普通动画并保留关键演出', () => {
    let now = 0;
    const cancelled: string[] = [];
    const queue = new AnimationQueue({
      now: () => now,
      capacity: 2,
      onCancel: (meta) => cancelled.push(meta.id),
    });
    const active = makeMeta(0);
    const key = makeMeta(1, { type: 'eliminate', effect: 'boom' });
    const normalA = makeMeta(2);
    const normalB = makeMeta(3);
    const normalC = makeMeta(4);
    queue.enqueue([active]);
    queue.enqueue([key, normalA]);
    queue.enqueue([normalB]);
    expect(queue.queuedCount).toBe(2);
    expect(queue.enqueue([normalC])).toHaveLength(1);
    expect(queue.queuedCount).toBe(2);
    expect(cancelled).toEqual([normalA.id, normalB.id]);
  });

  it('暂停与恢复保持进度，不会瞬间跳完', () => {
    let now = 0;
    const queue = new AnimationQueue({ now: () => now });
    queue.enqueue([makeMeta(0)]);
    now = 400;
    queue.update();
    expect(queue.current?.progress).toBeCloseTo(0.4, 6);

    queue.pause();
    now = 5000;
    queue.update();
    expect(queue.current?.progress).toBeCloseTo(0.4, 6);

    queue.resume();
    now = 5400;
    queue.update();
    expect(queue.current?.progress).toBeCloseTo(0.8, 6);
    now = 5600;
    queue.update();
    expect(queue.isAnimating).toBe(false);
  });

  it('dispose 取消全部动画，之后不再接受新事件', () => {
    let now = 0;
    const cancelled: string[] = [];
    const queue = new AnimationQueue({ now: () => now, onCancel: (meta) => cancelled.push(meta.id) });
    const first = makeMeta(0);
    const second = makeMeta(1);
    queue.enqueue([first, second]);
    queue.dispose();
    expect(cancelled.sort()).toEqual([first.id, second.id].sort());
    expect(queue.currentMeta).toBeNull();
    expect(queue.queuedCount).toBe(0);
    expect(queue.enqueue([makeMeta(2)])).toHaveLength(0);
  });

  it('去重集合有界，不会无限增长', () => {
    let now = 0;
    const queue = new AnimationQueue({ now: () => now, capacity: 1 });
    for (let i = 0; i < RECENT_ID_LIMIT + 10; i += 1) {
      queue.enqueue([makeMeta(i)]);
      queue.completeCurrent();
    }
    // 最早的 ID 已被淘汰，可以再次入队；最近的 ID 仍然去重
    expect(queue.enqueue([makeMeta(0)])).toHaveLength(1);
    expect(queue.enqueue([makeMeta(RECENT_ID_LIMIT + 9)])).toHaveLength(0);
  });

  it('动画只改表现层进度，不修改事件数据本身', () => {
    let now = 0;
    const queue = new AnimationQueue({ now: () => now });
    const meta = makeMeta(0, { duration: 500 });
    const snapshot = JSON.stringify(meta);
    queue.enqueue([meta]);
    now = 250;
    queue.update();
    now = 600;
    queue.update();
    expect(JSON.stringify(meta)).toBe(snapshot);
  });
});

it('连续出牌缩短时长，音效共用压缩后的时间轴且不修改原事件', () => {
  const starts: number[] = [];
  const queue = new AnimationQueue({ balancedPacing: true, now: () => 0, onStart: m => starts.push(m.duration) });
  const first = makeMeta(0, { duration: 1500 });
  queue.enqueue([first, makeMeta(1)]);
  expect(first.duration).toBe(1500);
  expect(starts).toEqual([680]);
  queue.update(340);
  expect(queue.current?.progress).toBe(.5);
});

it.each(['bomb', 'defuse', 'eliminate', 'win'] as const)('%s 保留完整时长', type => {
  const queue = new AnimationQueue({ balancedPacing: true, now: () => 0 });
  queue.enqueue([makeMeta(0, { type }), makeMeta(1), makeMeta(2)]);
  queue.discardStale(() => false);
  expect(queue.skip()).toBe(false);
  queue.update(900);
  expect(queue.current?.progress).toBe(.9);
});
