/**
 * AnimMeta：动画事件数据契约。
 *
 * 设计原则：
 * 1. 动画只消费事件，不产生游戏状态；AnimMeta 是可丢弃的表现层数据。
 * 2. 只承载当前观察者有权看到的信息：卡牌字段必须带 visibility，隐藏信息不允许写入。
 * 3. 不复制服务端完整 GameState，不持有手牌、抽牌堆、camel 内部字段。
 * 4. 事件顺序、版本、去重键都来自服务端视图（stateVersion / events.seq）。
 */

import type { Cue, EffectKind } from '../animation';

/** 动画事件类型，对应服务端公开对局事件语义，不新增规则。 */
export type AnimEventType =
  | 'deal'
  | 'draw'
  | 'play'
  | 'counter'
  | 'recover'
  | 'give'
  | 'defuse'
  | 'favor'
  | 'seeFuture'
  | 'bomb'
  | 'insert'
  | 'eliminate'
  | 'win'
  | 'turn';

/** 卡牌可见性：public 全员可见；self 仅当前观察者可见；hidden 只知道存在但不可见。 */
export type CardVisibility = 'public' | 'self' | 'hidden';

/** 动画可用的卡牌信息。key 为 game-core 的卡牌标识，label 为展示名。 */
export interface AnimCard {
  cardId: string | null;
  key: string | null;
  label: string | null;
  visibility: CardVisibility;
}

/** 观察者对整个事件的可见级别。 */
export type EventVisibility = 'public' | 'self' | 'hidden';

/** 动画附加参数，只放视觉需要的公开几何/文案信息。 */
export interface AnimParams {
  /** 公开牌面名称列表（服务端 pending.playedCardLabels）。 */
  labels: readonly string[];
  /** 反制层数。 */
  counterDepth: number;
  cancelledKey?: string;
  localInsertIndex?: number;
  /** 组合张数。 */
  comboCount: number;
  /** 是否为当前观察者自己发起。 */
  mine: boolean;
}

export interface AnimMeta {
  /** 稳定唯一 ID：同一 gameId + stateVersion + 顺序 + 类型，用于去重。 */
  id: string;
  type: AnimEventType;
  /** 服务端确认的状态版本。 */
  stateVersion: number;
  /** 批次内顺序，从 0 开始。 */
  order: number;
  /** 事件来源玩家；无法从公开视图确定时为 null。 */
  sourcePlayerId: string | null;
  /** 目标玩家；无目标时为 null。 */
  targetPlayerId: string | null;
  /** 相关卡牌，空数组表示没有可展示的牌面。 */
  cards: readonly AnimCard[];
  /** 张数，至少为 1。 */
  count: number;
  /** 对应的服务端事件序号，用于与事件日志对齐；未知为 null。 */
  eventSeq: number | null;
  /** 对应 V8 特效类型。 */
  effect: EffectKind;
  /** 动画时长（毫秒）。 */
  duration: number;
  /** 是否允许用户点击快进。 */
  skippable: boolean;
  /** 是否关键演出（炸弹爆炸、淘汰、胜者、结算）。 */
  keySequence: boolean;
  /** 按动画进度触发的音效。 */
  cues: readonly Cue[];
  /** 事件可见级别。 */
  visibility: EventVisibility;
  /** 附加参数。 */
  params: AnimParams;
}

/** 关键演出：不允许用户点击跳过。页面卸载、断线恢复仍可 cancel。 */
export const KEY_SEQUENCE_EVENTS: readonly AnimEventType[] = ['bomb', 'defuse', 'eliminate', 'win'] as const;

export function isKeySequence(type: AnimEventType): boolean {
  return KEY_SEQUENCE_EVENTS.includes(type);
}

/** 构造 AnimMeta 的统一入口，集中处理默认值与 id，避免各处手写。 */
export function createAnimMeta(input: {
  type: AnimEventType;
  gameId: string;
  stateVersion: number;
  order: number;
  sourcePlayerId?: string | null;
  targetPlayerId?: string | null;
  cards?: readonly AnimCard[];
  count?: number;
  eventSeq?: number | null;
  effect: EffectKind;
  duration: number;
  skippable?: boolean;
  cues?: readonly Cue[];
  visibility?: EventVisibility;
  params?: Partial<AnimParams>;
}): AnimMeta {
  const keySequence = isKeySequence(input.type);
  return {
    id: `${input.gameId}:${input.stateVersion}:${input.order}:${input.type}`,
    type: input.type,
    stateVersion: input.stateVersion,
    order: input.order,
    sourcePlayerId: input.sourcePlayerId ?? null,
    targetPlayerId: input.targetPlayerId ?? null,
    cards: input.cards ?? [],
    count: Math.max(1, input.count ?? 1),
    eventSeq: input.eventSeq ?? null,
    effect: input.effect,
    duration: Math.max(0, input.duration),
    skippable: keySequence ? false : (input.skippable ?? true),
    keySequence,
    cues: input.cues ?? [],
    visibility: input.visibility ?? 'public',
    params: {
      labels: input.params?.labels ?? [],
      cancelledKey: input.params?.cancelledKey,
      counterDepth: input.params?.counterDepth ?? 0,
      comboCount: input.params?.comboCount ?? 0,
      mine: input.params?.mine ?? false,
    },
  };
}
