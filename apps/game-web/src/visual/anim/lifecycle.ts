/**
 * 动画生命周期。
 *
 * 状态机：queued → playing → completed / cancelled。
 * 约束：
 * 1. 由统一单调时钟驱动，本模块不创建任何定时器与 rAF。
 * 2. 队列有容量上限，超出时优先丢弃最旧的普通动画，关键演出保留。
 * 3. 同一事件 ID 只入队一次，去重集合有界。
 * 4. 关键演出不可被用户 skip，但页面卸载/重连时仍可 cancel。
 * 5. 动画的推进只改变表现层进度，不触碰任何游戏状态。
 */

import type { AnimMeta } from './meta';

export type AnimPhase = 'queued' | 'playing' | 'completed' | 'cancelled';

export interface AnimationEntry {
  meta: AnimMeta;
  phase: AnimPhase;
  /** 播放开始时的统一时钟毫秒。 */
  startedAt: number | null;
  /** 已触发的 cue 下标，-1 表示尚未触发。 */
  cueIndex: number;
  /** 最近一次计算出的进度，0-1。 */
  progress: number;
}

export interface AnimationQueueOptions {
  balancedPacing?: boolean;
  /** 统一单调时钟，默认为 performance.now。 */
  now?: () => number;
  /** cue 命中回调，供音频调度器使用。 */
  onCue?: (cue: AnimMeta['cues'][number], meta: AnimMeta) => void;
  onStart?: (meta: AnimMeta) => void;
  onComplete?: (meta: AnimMeta) => void;
  onCancel?: (meta: AnimMeta) => void;
  /** 队列上限，默认 32。 */
  capacity?: number;
}

/** 默认容量：足够覆盖一次连续动作，又不会无限增长。 */
export const DEFAULT_ANIMATION_CAPACITY = 32;
/** 去重集合上限，超出后淘汰最旧 ID。 */
export const RECENT_ID_LIMIT = 200;

function defaultNow(): number {
  return typeof performance !== 'undefined' ? performance.now() : 0;
}

export class AnimationQueue {
  private readonly now: () => number;
  private readonly capacity: number;
  private readonly options: AnimationQueueOptions;
  private queued: AnimationEntry[] = [];
  private active: AnimationEntry | null = null;
  private recentIds: string[] = [];
  private recentSet = new Set<string>();
  private paused = false;
  private pausedAt: number | null = null;
  private disposed = false;

  constructor(options: AnimationQueueOptions = {}) {
    this.options = options;
    this.now = options.now ?? defaultNow;
    this.capacity = Math.max(1, options.capacity ?? DEFAULT_ANIMATION_CAPACITY);
  }

  /** 入队一批事件；返回实际被接受的 meta。空闲时会立即开始第一个动画。 */
  enqueue(metas: readonly AnimMeta[]): AnimMeta[] {
    if (this.disposed) return [];
    const accepted: AnimMeta[] = [];
    for (const meta of metas) {
      if (this.recentSet.has(meta.id)) continue;
      if (this.queued.length >= this.capacity) {
        // 队列满：丢弃最旧的普通动画；关键演出不丢弃
        const index = this.queued.findIndex((entry) => !entry.meta.keySequence);
        if (index === -1) continue;
        const [dropped] = this.queued.splice(index, 1);
        if (dropped) {
          dropped.phase = 'cancelled';
          this.options.onCancel?.(dropped.meta);
        }
      }
      this.remember(meta.id);
      this.queued.push({ meta, phase: 'queued', startedAt: null, cueIndex: -1, progress: 0 });
      accepted.push(meta);
    }
    if (!this.active && !this.paused) this.startNext();
    return accepted;
  }

  /** 开始下一个排队动画；已有播放中的动画时返回 null。 */
  startNext(now = this.now()): AnimMeta | null {
    if (this.disposed || this.paused || this.active) return null;
    const entry = this.queued.shift();
    if (!entry) return null;
    // 开始前一次性调整时长，音效与绘制共用同一时间轴。
    const { meta } = entry;
    if (this.options.balancedPacing && !meta.keySequence && !['deal', 'insert', 'seeFuture'].includes(meta.type)) {
      const cap = meta.effect === 'play' && meta.params.comboCount <= 1 ? 850 : meta.duration;
      const speed = this.queued.length > 1 ? .65 : this.queued.length ? .8 : 1;
      const duration = Math.round(Math.min(cap, meta.duration) * speed);
      if (duration !== meta.duration) entry.meta = { ...meta, duration };
    }
    entry.phase = 'playing';
    entry.startedAt = now;
    entry.cueIndex = -1;
    entry.progress = 0;
    this.active = entry;
    this.options.onStart?.(entry.meta);
    return entry.meta;
  }

  /** 推进当前动画，触发到期的 cue，完成后自动接上下一个。 */
  update(now = this.now()): void {
    if (this.disposed || this.paused) return;
    const entry = this.active;
    if (!entry) return;
    const elapsed = Math.max(0, now - (entry.startedAt ?? now));
    const progress = entry.meta.duration <= 0 ? 1 : Math.min(1, elapsed / entry.meta.duration);
    entry.progress = progress;
    const cues = entry.meta.cues;
    while (entry.cueIndex + 1 < cues.length) {
      const next = cues[entry.cueIndex + 1];
      if (!next || next.at > progress + 1e-6) break;
      entry.cueIndex += 1;
      this.options.onCue?.(next, entry.meta);
    }
    if (progress >= 1) {
      this.completeCurrent();
      this.startNext(now);
    }
  }

  /** 当前动画立即完成；不影响游戏状态。 */
  completeCurrent(): void {
    const entry = this.active;
    if (!entry) return;
    entry.phase = 'completed';
    entry.progress = 1;
    this.active = null;
    this.options.onComplete?.(entry.meta);
  }

  /** 跳过动画；关键演出返回 false 且不改变状态。 */
  skip(id?: string): boolean {
    if (this.disposed) return false;
    if (this.active && (!id || this.active.meta.id === id)) {
      if (this.active.meta.keySequence) return false;
      this.completeCurrent();
      this.startNext();
      return true;
    }
    if (!id) return false;
    const index = this.queued.findIndex((entry) => entry.meta.id === id);
    if (index === -1) return false;
    const [entry] = this.queued.splice(index, 1);
    if (entry) {
      entry.phase = 'cancelled';
      this.options.onCancel?.(entry.meta);
    }
    return true;
  }

  /** 取消动画，关键演出同样允许（页面卸载、断线、退出房间）。 */
  cancel(id: string): boolean {
    if (this.disposed) return false;
    if (this.active?.meta.id === id) {
      const entry = this.active;
      entry.phase = 'cancelled';
      this.active = null;
      this.options.onCancel?.(entry.meta);
      this.startNext();
      return true;
    }
    const index = this.queued.findIndex((entry) => entry.meta.id === id);
    if (index === -1) return false;
    const [entry] = this.queued.splice(index, 1);
    if (entry) {
      entry.phase = 'cancelled';
      this.options.onCancel?.(entry.meta);
    }
    return true;
  }

  /** 取消全部动画并清空队列。 */
  /** 已失效的普通反馈无需在新的回合或授权窗口结束后补播。 */
  discardStale(keep: (meta: AnimMeta) => boolean): void {
    for (const entry of [...this.queued, this.active]) {
      if (entry && !entry.meta.keySequence && !keep(entry.meta)) this.cancel(entry.meta.id);
    }
  }

  cancelAll(): void {
    if (this.active) {
      const entry = this.active;
      entry.phase = 'cancelled';
      this.active = null;
      this.options.onCancel?.(entry.meta);
    }
    for (const entry of this.queued) {
      entry.phase = 'cancelled';
      this.options.onCancel?.(entry.meta);
    }
    this.queued = [];
    this.paused = false;
    this.pausedAt = null;
  }

  /** 暂停推进（页面不可见等场景），保留当前进度。 */
  pause(now = this.now()): void {
    if (this.paused || this.disposed) return;
    this.paused = true;
    this.pausedAt = now;
  }

  /** 恢复推进，按暂停时长平移开始时间，避免动画瞬间跳完。 */
  resume(now = this.now()): void {
    if (!this.paused) return;
    const pausedFor = this.pausedAt === null ? 0 : Math.max(0, now - this.pausedAt);
    if (this.active?.startedAt !== null && this.active) {
      this.active.startedAt = (this.active.startedAt ?? now) + pausedFor;
    }
    this.paused = false;
    this.pausedAt = null;
  }

  dispose(): void {
    this.cancelAll();
    this.disposed = true;
    this.recentIds = [];
    this.recentSet.clear();
  }

  get current(): AnimationEntry | null {
    return this.active;
  }

  get currentMeta(): AnimMeta | null {
    return this.active?.meta ?? null;
  }

  get queuedCount(): number {
    return this.queued.length;
  }

  get isAnimating(): boolean {
    return this.active !== null;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  private remember(id: string): void {
    this.recentSet.add(id);
    this.recentIds.push(id);
    while (this.recentIds.length > RECENT_ID_LIMIT) {
      const oldest = this.recentIds.shift();
      if (oldest) this.recentSet.delete(oldest);
    }
  }
}
