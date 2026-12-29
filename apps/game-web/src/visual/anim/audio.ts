/**
 * 可取消的音画同步调度器。
 *
 * 设计要点：
 * 1. 只在动画开始时计算一次 cue 的绝对时间，之后始终只保留一个定时器指向最近的 cue；
 *    不随绘制帧创建定时器，也不为每个 cue 各开一个 setTimeout。
 * 2. 每个动画 ID 只登记一次，重复事件不会重复播放。
 * 3. 取消单个动画或全部动画时同步撤销后续 cue；组件卸载调用 dispose()。
 * 4. 资源加载/播放失败、浏览器禁止自动播放时静默降级，不影响游戏。
 * 5. lowFx 只过滤装饰性的 tap 音效，关键音效保留。
 */

import { assetUrl } from '../assets';
import type { SfxName } from '../animation';
import type { AnimMeta } from './meta';

/** 最小音频接口，便于测试注入。 */
export interface AudioLike {
  play(): Promise<void> | void;
  pause?(): void;
  currentTime?: number;
  volume?: number;
  preload?: string;
}

export type TimerHandle = unknown;

export interface AudioSchedulerOptions {
  /** 统一单调时钟，默认 performance.now。 */
  now?: () => number;
  /** 单定时器实现，默认 setTimeout；返回句柄。 */
  scheduleTimer?: (fn: () => void, delayMs: number) => TimerHandle;
  clearTimer?: (handle: TimerHandle) => void;
  /** 音频工厂，默认用 Audio 构造；返回 null 表示环境不支持。 */
  createAudio?: (src: string) => AudioLike | null;
  /** 音效地址解析，默认走 public/visual 资源。 */
  sfxUrl?: (name: SfxName) => string;
  vibrate?: (ms: number) => void;
  muted?: boolean;
  lowFx?: boolean;
  /** 测试与埋点用：每次实际播放时回调。 */
  onPlay?: (name: SfxName, animationId: string) => void;
}

/** 同时存在的动画任务上限，防止快速连续事件堆积。 */
export const AUDIO_TASK_LIMIT = 16;

/** lowFx 下被过滤的音效：tap 属于装饰性点击音，不承载关键事件信息。 */
export const LOW_FX_SKIPPED_SFX: readonly SfxName[] = ['tap'] as const;

function defaultNow(): number {
  return typeof performance !== 'undefined' ? performance.now() : 0;
}

function defaultCreateAudio(src: string): AudioLike | null {
  try {
    if (typeof Audio === 'undefined') return null;
    const audio = new Audio(src);
    audio.preload = 'auto';
    return audio;
  } catch {
    return null;
  }
}

// bomb 动画使用 boom 音源，淘汰动画使用 bomb 音源。
const PULSE_MS: Partial<Record<SfxName, number>> = {
  nope: 14, attack: 10, defuse: 8, boom: 18, bomb: 32, clear: 16,
};

interface AudioTask {
  cues: AnimMeta['cues'];
  times: number[];
  index: number;
}

export class AudioScheduler {
  private readonly options: AudioSchedulerOptions;
  private readonly now: () => number;
  private readonly scheduleTimer: (fn: () => void, delayMs: number) => TimerHandle;
  private readonly clearTimer: (handle: TimerHandle) => void;
  private readonly createAudio: (src: string) => AudioLike | null;
  private readonly sfxUrl: (name: SfxName) => string;
  private tasks = new Map<string, AudioTask>();
  private players = new Map<SfxName, AudioLike>();
  private failed = new Set<SfxName>();
  private timer: TimerHandle | null = null;
  private muted: boolean;
  private readonly recent = new Set<string>();
  private lowFx: boolean;
  private disposed = false;
  private lastPulse = -Infinity;

  retryAfterGesture(): void {
    this.failed.clear();
  }

  constructor(options: AudioSchedulerOptions = {}) {
    this.options = options;
    this.now = options.now ?? defaultNow;
    this.scheduleTimer = options.scheduleTimer ?? ((fn, delayMs) => setTimeout(fn, delayMs));
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    this.createAudio = options.createAudio ?? defaultCreateAudio;
    this.sfxUrl = options.sfxUrl ?? ((name) => assetUrl(
      name === 'deal' ? 'visual/audio/clay/deal-soft.wav'
        : name === 'draw' ? 'visual/audio/clay/draw-soft.wav' : `visual/audio/sfx/${name}.mp3`
    ));
    this.muted = options.muted ?? false;
    this.lowFx = options.lowFx ?? false;
  }

  /**
   * 登记一个动画的 cue 计划。
   * @param meta 动画事件
   * @param startedAt 动画开始时的统一时钟毫秒
   * @returns 是否登记成功（重复 ID 或静音时返回 false）
   */
  startAnimation(meta: AnimMeta, startedAt = this.now()): boolean {
    if (this.disposed || this.muted) return false;
    if (this.tasks.has(meta.id) || this.recent.has(meta.id)) return false;
    this.recent.add(meta.id);
    if (this.recent.size > 256) this.recent.delete(this.recent.values().next().value!);
    const cues = meta.cues.filter(cue => !(this.lowFx && LOW_FX_SKIPPED_SFX.includes(cue.sfx)));
    // 按键名播放动作起音。含同名进度 cue 的洗牌和猫咪只按原 cue 播放。
    const effect = meta.effect;
    if (effect === 'draw' || effect === 'attack' || effect === 'skip' || effect === 'favor'
      || effect === 'seeFuture' || effect === 'nope' || effect === 'defuse') {
      cues.unshift({ at: 0, sfx: effect });
    }
    if (effect === 'win' && meta.params?.mine === true && !cues.length) {
      cues.push({ at: 0, sfx: 'clear' });
    }
    if (!cues.length) return false;
    while (this.tasks.size >= AUDIO_TASK_LIMIT) {
      const oldest = this.tasks.keys().next().value;
      if (oldest === undefined) break;
      this.tasks.delete(oldest);
    }
    this.tasks.set(meta.id, {
      cues,
      times: cues.map((cue) => startedAt + Math.max(0, cue.at) * Math.max(0, meta.duration)),
      index: 0,
    });
    this.arm();
    return true;
  }

  /** 取消单个动画的后续音效。 */
  cancelAnimation(id: string): boolean {
    const deleted = this.tasks.delete(id);
    if (deleted) this.arm();
    return deleted;
  }

  /** 取消全部待播放音效，并清空定时器。 */
  cancelAll(): void {
    this.tasks.clear();
    for (const player of this.players.values()) {
      try {
        player.pause?.();
      } catch {
        // 播放器已被浏览器释放
      }
    }
    if (this.timer !== null) {
      this.clearTimer(this.timer);
      this.timer = null;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.cancelAll();
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** 播放时也检查 lowFx，立即抑制队列中的装饰音。 */
  setLowFx(lowFx: boolean): void {
    this.lowFx = lowFx;
  }

  isLowFx(): boolean {
    return this.lowFx;
  }

  longPressFeedback(): void {
    this.pulse(12);
  }

  private pulse(ms: number): void {
    if (this.disposed || this.muted || this.lowFx) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const now = this.now();
    if (now - this.lastPulse < 80) return;
    try {
      if (this.options.vibrate) this.options.vibrate(ms);
      else if (typeof navigator !== 'undefined') navigator.vibrate?.(ms);
      this.lastPulse = now;
    } catch {
      // 不支持震动或设备策略禁止时，继续播放声音。
    }
  }

  /** 本地选牌反馈不代表服务端接受了动作。 */
  selectionFeedback(): void {
    this.pulse(6);
    this.play('tap', 'selection');
  }

  /** 当前待播放的 cue 数量，用于测试与调试。 */
  get pendingCues(): number {
    let total = 0;
    for (const task of this.tasks.values()) total += task.times.length - task.index;
    return total;
  }

  get pendingTasks(): number {
    return this.tasks.size;
  }

  dispose(): void {
    this.cancelAll();
    this.players.clear();
    this.disposed = true;
  }

  private arm(): void {
    if (this.timer !== null) {
      this.clearTimer(this.timer);
      this.timer = null;
    }
    if (this.disposed) return;
    let next: number | null = null;
    for (const task of this.tasks.values()) {
      const time = task.times[task.index];
      if (time === undefined) continue;
      if (next === null || time < next) next = time;
    }
    if (next === null) return;
    const delay = Math.max(0, next - this.now());
    this.timer = this.scheduleTimer(() => {
      this.timer = null;
      this.fire();
    }, delay);
  }

  private fire(): void {
    if (this.disposed) return;
    const now = this.now();
    for (const [id, task] of Array.from(this.tasks.entries())) {
      while (task.index < task.times.length) {
        const time = task.times[task.index];
        if (time === undefined || time > now) break;
        const cue = task.cues[task.index];
        task.index += 1;
        // 主线程长时间阻塞后不补播过时的声音。
        if (cue && now - time <= 350) this.play(cue.sfx, id);
      }
      if (task.index >= task.times.length) this.tasks.delete(id);
    }
    this.arm();
  }

  private play(name: SfxName, animationId: string): void {
    if (this.disposed || this.muted || (this.lowFx && LOW_FX_SKIPPED_SFX.includes(name))) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const pulse = PULSE_MS[name];
    if (pulse) this.pulse(pulse);
    if (this.failed.has(name)) return;
    let player = this.players.get(name);
    if (!player) {
      const created = this.createAudio(this.sfxUrl(name));
      if (!created) {
        this.failed.add(name);
        return;
      }
      this.players.set(name, created);
      player = created;
    }
    try {
      player.currentTime = 0;
    } catch {
      // 某些实现禁止写 currentTime，忽略即可
    }
    try {
      const result = player.play();
      if (result && typeof result.catch === 'function') {
        void result.catch((error: unknown) => {
          if (error instanceof Error && error.name === 'AbortError') return;
          this.failed.add(name);
        });
      }
      this.options.onPlay?.(name, animationId);
    } catch {
      this.failed.add(name);
    }
  }
}
