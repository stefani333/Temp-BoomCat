/**
 * 服务端 GameView → AnimMeta 适配层。
 *
 * 只读取当前观察者有权拿到的字段：
 * - `myHand`（自己的手牌）
 * - `pending.seenCards`（服务端只在预见未来发起者视图中下发）
 * - `pending.drawnBomb`（抽到炸弹时对全员公开）
 * - `players[].handCount`、`discardPile`、`drawPileCount` 等公开计数
 * 绝不读取其他玩家手牌，也不保存完整 GameState。
 *
 * 版本策略：
 * - 首次视图或换局：initial，只建立基线，不补播历史动画。
 * - stateVersion 未前进：duplicate，丢弃。
 * - 版本跳跃：resync，说明中间状态已丢失，不重放过期动画。
 * - 恰好 +1：incremental，推导本步动画。
 */

import {
  CARD_LABELS,
  CAT_LABELS,
  cardNameLabel,
  type Card,
  type GameView,
  type PlayerView,
} from '@bombcat/game-core';
import { DUR, WIN_DURATION, cuesFor, effectDuration, type EffectKind } from '../visual/animation';
import { createAnimMeta, type AnimCard, type AnimEventType, type AnimMeta } from '../visual/anim/meta';

export type AnimationPlanMode = 'initial' | 'incremental' | 'resync' | 'duplicate';

export interface AnimationPlan {
  mode: AnimationPlanMode;
  fromVersion: number | null;
  toVersion: number;
  events: AnimMeta[];
}

/** 牌面名称 → 特效类型；未命中时回退普通出牌。 */
const LABEL_EFFECT: ReadonlyMap<string, EffectKind> = new Map<string, EffectKind>([
  [CARD_LABELS.attack, 'attack'],
  [CARD_LABELS.skip, 'skip'],
  [CARD_LABELS.shuffle, 'shuffle'],
  [CARD_LABELS.seeFuture, 'seeFuture'],
  [CARD_LABELS.favor, 'favor'],
  [CAT_LABELS.iceCream, 'iceCream'],
  [CAT_LABELS.fries, 'fries'],
  [CAT_LABELS.burger, 'burger'],
  [CAT_LABELS.burrito, 'burrito'],
  [CAT_LABELS.friedChicken, 'friedChicken'],
]);

/** 动画类型 → 服务端事件 kind，用于补 eventSeq。 */
const EVENT_KIND_BY_TYPE: Partial<Record<AnimEventType, string>> = {
  draw: 'draw',
  play: 'play',
  counter: 'counter',
  favor: 'effect',
  seeFuture: 'effect',
  bomb: 'bomb',
  insert: 'bomb',
  eliminate: 'elimination',
  win: 'finish',
};

function cardKey(card: Card): string {
  return card.cat ? `cat:${card.cat}` : card.type;
}

function toAnimCard(card: Card, visibility: AnimCard['visibility']): AnimCard {
  const key = cardKey(card);
  return {
    cardId: card.id,
    key,
    label: cardNameLabel(key),
    visibility,
  };
}

function effectForLabels(labels: readonly string[]): EffectKind {
  for (const label of labels) {
    const effect = LABEL_EFFECT.get(label);
    if (effect) return effect;
  }
  return 'play';
}

function playerById(view: GameView, playerId: string | null): PlayerView | null {
  if (!playerId) return null;
  return view.players.find((player) => player.id === playerId) ?? null;
}

function newServerEvents(prev: GameView, next: GameView): { seq: number; kind: string }[] {
  const lastSeq = prev.events.length ? (prev.events[prev.events.length - 1]?.seq ?? 0) : 0;
  return next.events.filter((event) => event.seq > lastSeq);
}

export function planAnimations(prev: GameView | null, next: GameView): AnimationPlan {
  if (!prev || prev.gameId !== next.gameId) {
    return { mode: 'initial', fromVersion: null, toVersion: next.stateVersion, events: [] };
  }
  if (next.stateVersion <= prev.stateVersion) {
    return { mode: 'duplicate', fromVersion: prev.stateVersion, toVersion: next.stateVersion, events: [] };
  }
  if (next.stateVersion !== prev.stateVersion + 1) {
    return { mode: 'resync', fromVersion: prev.stateVersion, toVersion: next.stateVersion, events: [] };
  }
  return {
    mode: 'incremental',
    fromVersion: prev.stateVersion,
    toVersion: next.stateVersion,
    events: deriveAnimations(prev, next),
  };
}

/** 推导单个 stateVersion 增量对应的动画事件；顺序即播放顺序。 */
export function deriveAnimations(prev: GameView, next: GameView): AnimMeta[] {
  const events: AnimMeta[] = [];
  const serverEvents = newServerEvents(prev, next);
  const usedSeq = new Set<number>();

  const takeSeq = (type: AnimEventType): number | null => {
    const kind = EVENT_KIND_BY_TYPE[type];
    if (!kind) return null;
    const hit = serverEvents.find((event) => event.kind === kind && !usedSeq.has(event.seq));
    if (!hit) return null;
    usedSeq.add(hit.seq);
    return hit.seq;
  };

  const push = (input: Omit<Parameters<typeof createAnimMeta>[0], 'gameId' | 'stateVersion' | 'order'>): void => {
    events.push(createAnimMeta({ ...input, gameId: next.gameId, stateVersion: next.stateVersion, order: events.length }));
  };

  const myId = next.myPlayerId;
  const prevPending = prev.pending;
  const nextPending = next.pending;
  const pendingReplaced = !!nextPending && (!prevPending || prevPending.id !== nextPending.id);
  const counterGrew = !!nextPending && !!prevPending
    && nextPending.id === prevPending.id
    && nextPending.counterDepth > prevPending.counterDepth;

  // 1. 开局发牌
  if (prev.phase !== 'playing' && next.phase === 'playing') {
    push({
      type: 'deal',
      effect: 'deal',
      duration: DUR.play,
      cues: cuesFor('deal'),
      params: { mine: true },
    });
  }

  // 2. 抽牌（仅普通抽牌：手牌增加且抽牌堆减少）
  if (prev.phase === 'playing' && next.phase === 'playing' && next.drawPileCount < prev.drawPileCount) {
    const drawer = next.players.find((player) => {
      const before = playerById(prev, player.id);
      return !!before && player.handCount > before.handCount;
    });
    if (drawer) {
      const isMine = drawer.id === myId;
      const drawn = isMine && next.myHand.length > prev.myHand.length
        ? next.myHand[next.myHand.length - 1]
        : undefined;
      push({
        type: 'draw',
        effect: 'draw',
        duration: effectDuration('draw'),
        cues: cuesFor('draw'),
        sourcePlayerId: drawer.id,
        cards: drawn ? [toAnimCard(drawn, 'self')] : [],
        visibility: isMine ? 'self' : 'public',
        eventSeq: takeSeq('draw'),
        params: { mine: isMine },
      });
    }
  }

  // 3. 出牌 / 恩惠 / 预见未来
  if (nextPending && pendingReplaced) {
    const kind = nextPending.kind;
    const labels = nextPending.playedCardLabels;
    const isFavor = kind === 'favor';
    const type: AnimEventType = isFavor ? 'favor' : kind === 'seeFuture' ? 'seeFuture' : 'play';
    const effect = isFavor ? 'favor' : type === 'seeFuture' ? 'seeFuture' : effectForLabels(labels);
    // 预见未来：只有发起者视图带 seenCards，其他观察者只能看到卡背
    const cards = kind === 'seeFuture' && nextPending.seenCards
      ? nextPending.seenCards.map((card) => toAnimCard(card, 'self'))
      : [];
    push({
      type,
      effect,
      duration: effectDuration(effect),
      cues: cuesFor(effect),
      sourcePlayerId: nextPending.sourcePlayerId,
      targetPlayerId: nextPending.targetPlayerId ?? null,
      cards,
      count: Math.max(1, labels.length),
      visibility: cards.length ? 'self' : 'public',
      eventSeq: takeSeq(type),
      params: {
        labels,
        counterDepth: nextPending.counterDepth,
        comboCount: labels.length > 1 ? labels.length : 0,
        mine: nextPending.sourcePlayerId === myId,
      },
    });
  }

  // 4. 休想反制：同一 pending 的反制层级增加
  if (nextPending && counterGrew) {
    const delta = nextPending.counterDepth - (prevPending?.counterDepth ?? 0);
    push({
      type: 'counter',
      effect: 'nope',
      duration: effectDuration('nope'),
      cues: cuesFor('nope'),
      sourcePlayerId: null,
      targetPlayerId: nextPending.sourcePlayerId,
      count: Math.max(1, delta),
      eventSeq: takeSeq('counter'),
      params: {
        labels: nextPending.playedCardLabels,
        counterDepth: nextPending.counterDepth,
        mine: false,
      },
    });
  }

  // 5. 炸弹：抽到炸弹时 drawnBomb 对全员公开；没有拆除牌时 pending 直接清空，用淘汰事件回填
  const drawnBomb = nextPending?.drawnBomb;
  const bombIsNew = !!drawnBomb && (!prevPending || prevPending.id !== nextPending?.id || !prevPending.drawnBomb);
  const eliminated = next.players.filter((player) => {
    const before = playerById(prev, player.id);
    return !!before && before.alive && !player.alive;
  });
  if (bombIsNew && drawnBomb) {
    push({
      type: 'bomb',
      effect: 'bomb',
      duration: effectDuration('bomb'),
      cues: cuesFor('bomb'),
      sourcePlayerId: nextPending?.sourcePlayerId ?? null,
      cards: [toAnimCard(drawnBomb, 'public')],
      eventSeq: takeSeq('bomb'),
      params: { mine: nextPending?.sourcePlayerId === myId },
    });
  } else if (!drawnBomb && eliminated.length > 0) {
    // 抽到炸弹但没有拆除牌：服务端同版本内完成淘汰，这里按淘汰玩家补一条炸弹演出
    const victim = eliminated[0];
    if (victim) {
      push({
        type: 'bomb',
        effect: 'bomb',
        duration: effectDuration('bomb'),
        cues: cuesFor('bomb'),
        sourcePlayerId: victim.id,
        eventSeq: takeSeq('bomb'),
        params: { mine: victim.id === myId },
      });
    }
  }

  // 6. 炸弹放回
  if (nextPending && nextPending.kind === 'bomb' && nextPending.awaiting === 'bombInsert'
    && prevPending?.awaiting !== 'bombInsert') {
    push({
      type: 'insert',
      effect: 'insert',
      duration: effectDuration('insert'),
      sourcePlayerId: nextPending.sourcePlayerId,
      eventSeq: takeSeq('insert'),
      params: { mine: nextPending.sourcePlayerId === myId },
    });
  }

  // 7. 淘汰（手牌飞入弃牌堆，牌面不公开）
  for (const victim of [...eliminated].sort((a, b) => a.seat - b.seat)) {
    push({
      type: 'eliminate',
      effect: 'boom',
      duration: effectDuration('boom'),
      cues: cuesFor('boom'),
      sourcePlayerId: victim.id,
      eventSeq: takeSeq('eliminate'),
      params: { mine: victim.id === myId },
    });
  }

  // 8. 胜者
  if (prev.phase !== 'finished' && next.phase === 'finished') {
    push({
      type: 'win',
      effect: 'win',
      duration: WIN_DURATION,
      sourcePlayerId: next.winnerPlayerId,
      eventSeq: takeSeq('win'),
      params: { mine: next.winnerPlayerId === myId },
    });
  }

  // 9. 回合切换（放在最后，避免遮挡动作演出）
  if (prev.phase === 'playing' && next.phase === 'playing'
    && prev.currentPlayerId !== next.currentPlayerId && next.currentPlayerId) {
    push({
      type: 'turn',
      effect: 'turn',
      duration: effectDuration('turn'),
      sourcePlayerId: next.currentPlayerId,
      params: { mine: next.currentPlayerId === myId },
    });
  }

  return events;
}
