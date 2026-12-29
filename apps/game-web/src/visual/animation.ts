/**
 * V8 动画参数。
 *
 * 全部数值取自 BombCat-V8.html：
 * - EASE：第 2164-2171 行。
 * - DUR / 兜底时长 / tap 60ms：第 2172 行与 run() 的 duration 分支（第 3724-3738 行）。
 * - CUES：第 3692-3708 行。
 * - seg / clamp01：第 2162-2163 行。
 * 注意 DUR 只描述表现时长，不参与任何游戏状态推进。
 */

/** V8 CUES 中出现的音效名，与 assets.ts 的音效资源同名。 */
export type SfxName =
  | 'defuse'
  | 'shuffle'
  | 'turn'
  | 'fries'
  | 'iceCream'
  | 'boom'
  | 'burger'
  | 'deal'
  | 'draw'
  | 'attack'
  | 'favor'
  | 'tap'
  | 'burrito'
  | 'nope'
  | 'clear'
  | 'skip'
  | 'ready'
  | 'bomb'
  | 'seeFuture'
  | 'friedChicken';

/** V8 特效类型。除 DUR 表与 CUES 中出现的键外，还包括普通特效与猫咪特效。 */
export type EffectKind =
  | 'defuse'
  | 'insert'
  | 'bomb'
  | 'boom'
  | 'play'
  | 'nope'
  | 'draw'
  | 'turn'
  | 'seeFuture'
  | 'clear'
  | 'give'
  | 'tap'
  | 'deal'
  | 'attack'
  | 'skip'
  | 'shuffle'
  | 'favor'
  | 'pause'
  | 'win'
  | 'burger'
  | 'iceCream'
  | 'fries'
  | 'friedChicken'
  | 'burrito';

/** 有独立 DUR 常量的特效。 */
export type TimedEffectKind = 'defuse' | 'insert' | 'bomb' | 'boom' | 'play' | 'nope' | 'draw' | 'turn' | 'seeFuture' | 'clear' | 'give';

/** V8 DUR 原值，单位毫秒。 */
export const DUR: Readonly<Record<TimedEffectKind, number>> = {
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
};

/** 未列出的普通特效使用 1160ms。 */
export const FALLBACK_DURATION = 1160;
/** tap 独立为 60ms，未使用 DUR 表。 */
export const TAP_DURATION = 60;
/** 发牌在最后一张的延迟之后追加 320ms。 */
export const DEAL_TAIL_MS = 320;
/** V8 胜者入场演出约 950ms（winIntro 在 950ms 后切结算卡片）。 */
export const WIN_DURATION = 950;

export const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value);

/** V8 seg：把 p 映射到 [a, b] 区间内的进度。 */
export const seg = (progress: number, a: number, b: number): number => clamp01((progress - a) / (b - a));

/** V8 EASE 原样迁移。 */
export const EASE = {
  linear: (t: number): number => t,
  outCubic: (t: number): number => 1 - Math.pow(1 - t, 3),
  inCubic: (t: number): number => t * t * t,
  inOutCubic: (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t: number): number => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
  outExpo: (t: number): number => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
} as const;

export type EaseName = keyof typeof EASE;

/** 单个音画同步点：动画进度比例 + 音效名。 */
export interface Cue {
  readonly at: number;
  readonly sfx: SfxName;
}

/** V8 CUES 原样迁移，键为特效类型，值为按进度触发的音效。 */
export const CUES: Readonly<Partial<Record<EffectKind, readonly Cue[]>>> = {
  bomb: [{ at: 0.27, sfx: 'boom' }],
  boom: [{ at: 0.065, sfx: 'bomb' }],
  defuse: [{ at: 0.44, sfx: 'tap' }],
  attack: [{ at: 0.4, sfx: 'tap' }],
  skip: [{ at: 0.4, sfx: 'tap' }],
  shuffle: [{ at: 0.76, sfx: 'shuffle' }],
  favor: [{ at: 0.34, sfx: 'tap' }],
  seeFuture: [{ at: 0.46, sfx: 'tap' }],
  draw: [], // 抽牌只播放起音，避免落牌时叠加尖锐的点击声。
  give: [{ at: 0.84, sfx: 'tap' }],
  burger: [{ at: 0.44, sfx: 'burger' }],
  iceCream: [{ at: 0.44, sfx: 'iceCream' }],
  fries: [{ at: 0.44, sfx: 'fries' }],
  friedChicken: [{ at: 0.44, sfx: 'friedChicken' }],
  burrito: [{ at: 0.44, sfx: 'burrito' }],
};

/** 关键演出：不允许用户点击跳过，但页面卸载/断线恢复仍必须能清理。 */
export const KEY_SEQUENCE_KINDS: readonly EffectKind[] = ['boom', 'bomb'] as const;

/**
 * 取特效时长，等价于 V8 run() 的 duration 计算。
 *
 * @param kind 特效类型
 * @param options.fromPlay 是否由出牌过场驱动（V8 的 from 参数），为真时统一使用 DUR.play
 * @param options.dealLastDelay 发牌时最后一张的延迟毫秒数，缺省按 0 处理
 */
export function effectDuration(
  kind: EffectKind,
  options: { fromPlay?: boolean; dealLastDelay?: number } = {},
): number {
  if (options.fromPlay) return DUR.play;
  if (kind === 'deal') return (options.dealLastDelay ?? 0) + DEAL_TAIL_MS;
  if (kind === 'tap') return TAP_DURATION;
  if (kind === 'win') return WIN_DURATION;
  if (kind in DUR) return DUR[kind as TimedEffectKind];
  return FALLBACK_DURATION;
}

/** 取特效的 CUES，没有配置时返回空数组。 */
export function cuesFor(kind: EffectKind): readonly Cue[] {
  return CUES[kind] ?? [];
}
