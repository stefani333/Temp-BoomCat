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
  cardNameLabel,
  type Card,
  type GameView,
  type PlayerView,
} from '@bombcat/game-core';
import { eliminationOrder } from './settlement';
import { DUR, WIN_DURATION, cuesFor, effectDuration } from '../visual/animation';
import { createAnimMeta, type AnimCard, type AnimEventType, type AnimMeta } from '../visual/anim/meta';

export type AnimationPlanMode = 'initial' | 'incremental' | 'resync' | 'duplicate';

export interface AnimationPlan {
  mode: AnimationPlanMode;
  fromVersion: number | null;
  toVersion: number;
  events: AnimMeta[];
}

/** 动画类型 → 服务端事件 kind，用于补 eventSeq。 */
const EVENT_KIND_BY_TYPE: Partial<Record<AnimEventType, string>> = {
  draw: 'draw',
  play: 'play',
  counter: 'counter',
  give: 'effect',
  recover: 'effect',
  defuse: 'bomb',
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

function playerById(view: GameView, playerId: string | null): PlayerView | null {
  if (!playerId) return null;
  return view.players.find((player) => player.id === playerId) ?? null;
}

function newServerEvents(prev: GameView, next: GameView): GameView['events'] {
  const lastSeq = prev.events.reduce((max, event) => Math.max(max, event.seq), 0);
  return next.events.filter(event => event.seq > lastSeq).sort((a, b) => a.seq - b.seq);
}

export function openingDeal(players: readonly { handCount: number }[]) {
  const count = players.reduce((sum, player) => sum + player.handCount, 0);
  const duration = 320 + 70 * (count - 1);
  // 每轮首张飞向自己，短音的落牌声在起音约 100ms 后抵达。
  const cues = Array.from({ length: Math.ceil(count / players.length) }, (_, round) => ({
    at: (220 + round * players.length * 70) / duration, sfx: 'deal' as const,
  }));
  return { count, duration, cues };
}

export function planAnimations(prev: GameView | null, next: GameView): AnimationPlan {
  if (!prev || prev.gameId !== next.gameId || prev.roomId !== next.roomId || prev.myPlayerId !== next.myPlayerId) {
    return { mode: 'initial', fromVersion: null, toVersion: next.stateVersion, events: [] };
  }
  if (next.stateVersion <= prev.stateVersion) {
    return { mode: 'duplicate', fromVersion: prev.stateVersion, toVersion: next.stateVersion, events: [] };
  }
  // 最后一手可能与前一版本合并送达。只补播已确认的终局，不回放缺失的操作。
  if (next.stateVersion !== prev.stateVersion + 1 && prev.phase === 'playing'
    && next.phase === 'finished' && next.winnerPlayerId) {
    return {
      mode: 'incremental', fromVersion: prev.stateVersion, toVersion: next.stateVersion,
      events: deriveAnimations(prev, next).filter(event => event.type === 'eliminate' || event.type === 'win'),
    };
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
  const addedHand = next.myHand.filter(card => !prev.myHand.some(old => old.id === card.id));
  const [received] = addedHand.length === 1 ? addedHand : [];
  const discarded = next.discardPile.filter(card => !prev.discardPile.some(old => old.id === card.id));
  const has = (kind: string) => serverEvents.some(event => event.kind === kind);

  // 1. 开局发牌
  if (prev.phase !== 'playing' && next.phase === 'playing') {
    push({
      type: 'deal',
      effect: 'deal',
      ...openingDeal(next.players),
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
      const drawn = isMine ? received : undefined;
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

  // 打出与生效是两个不同的服务端事件。反制期间仅展示公开出牌。
  const played = has('play');
  const source = played ? prev.currentPlayerId : prevPending?.sourcePlayerId;
  const [first] = discarded;
  const labels = played
    ? nextPending?.playedCardLabels ?? discarded.map(card => cardNameLabel(cardKey(card)))
    : prevPending?.playedCardLabels ?? [];
  // An immediately failed request leaves no cards in the public discard pile.
  const returned = serverEvents.some(event => event.kind === 'effect' &&
    event.message.endsWith('三张相同猫咪组合失败，三张猫咪退回手牌'));
  if (played && source && !returned) {
    const effect = first?.cat ?? 'play';
    push({
      type: 'play', effect, duration: DUR.play, cues: cuesFor(effect),
      sourcePlayerId: source, targetPlayerId: nextPending?.targetPlayerId,
      count: labels.length,
      cards: discarded.map(card => toAnimCard(card, 'public')),
      eventSeq: takeSeq('play'),
      params: { labels, mine: source === myId, comboCount: labels.length > 1 ? labels.length : 0 },
    });
  }
  if (has('counter') && first?.type === 'nope') {
    const responder = prevPending?.counterResponderId;
    const cancelled = prev.discardPile.at(-1);
    push({
      type: 'counter', effect: 'nope', duration: DUR.nope, cues: cuesFor('nope'),
      sourcePlayerId: responder, targetPlayerId: prevPending?.sourcePlayerId,
      eventSeq: takeSeq('counter'), cards: [toAnimCard(first, 'public')],
      params: { labels, cancelledKey: cancelled?.cat ?? cancelled?.type, counterDepth: (prevPending?.counterDepth ?? 0) + 1, mine: responder === myId },
    });
  }

  if (has('effect') && source) {
    const kind = played ? first?.type : prevPending?.kind;
    if (kind === 'attack' || kind === 'skip' || kind === 'shuffle') {
      const effectEvent = serverEvents.find(event => event.kind === 'effect');
      push({
        type: 'play', effect: kind, duration: effectDuration(kind), cues: cuesFor(kind),
        sourcePlayerId: source, targetPlayerId: kind === 'attack' ? next.currentPlayerId : source,
        eventSeq: effectEvent?.seq, params: { labels, mine: source === myId },
      });
    }
    if (nextPending?.awaiting === 'seeFutureAck' || nextPending?.awaiting === 'favorGive') {
      const effect = nextPending.awaiting === 'seeFutureAck' ? 'seeFuture' : 'favor';
      const cards = effect === 'seeFuture' && source === myId && nextPending.sourcePlayerId === myId
        ? (nextPending.seenCards ?? []).map(card => toAnimCard(card, 'self')) : [];
      push({
        type: effect, effect, duration: effectDuration(effect), cues: cuesFor(effect),
        sourcePlayerId: source, targetPlayerId: nextPending.targetPlayerId,
        cards, visibility: cards.length ? 'self' : 'public', eventSeq: takeSeq(effect),
        params: { labels, mine: source === myId },
      });
    }

    const removed = prev.discardPile.filter(card => !next.discardPile.some(now => now.id === card.id));
    const retrieved = removed.length === 1 && (kind === 'comboFive' || (played && discarded.length === 5));
    if (returned || retrieved) {
      const mine = source === myId;
      const restored = mine ? next.myHand.filter(card => removed.some(old => old.id === card.id)) : [];
      push({
        type: 'recover', effect: 'give', duration: DUR.give, cues: cuesFor('give'),
        sourcePlayerId: null, targetPlayerId: source, eventSeq: takeSeq('recover'),
        count: returned ? 3 : 1, visibility: restored.length ? 'self' : 'hidden',
        cards: restored.map(card => toAnimCard(card, 'self')),
        params: { mine, labels: [returned ? '索取失败，三张退回' : '取回弃牌'] },
      });
    }

    // 立即结算的组合没有 pending。只用公开手牌数确定交出者，牌面只取接收者的新手牌。
    const giver = next.players.find(player => player.id !== source
      && player.handCount + 1 === playerById(prev, player.id)?.handCount);
    if (giver && (prevPending?.awaiting === 'favorGive' || kind === 'cat'
      || kind === 'comboTwo' || kind === 'comboThree')) {
      const combo = events.find(entry => entry.params.comboCount > 1);
      if (combo && !combo.targetPlayerId) combo.targetPlayerId = giver.id;
      const cards = myId === source && received ? [toAnimCard(received, 'self')] : [];
      push({
        type: 'give', effect: 'give', duration: DUR.give, cues: cuesFor('give'),
        sourcePlayerId: giver.id, targetPlayerId: source, cards,
        visibility: cards.length ? 'self' : 'hidden', eventSeq: takeSeq('give'),
        params: { mine: giver.id === myId },
      });
    }
  }

  if (has('bomb')) {
    const drawn = nextPending?.drawnBomb;
    const effect = prevPending?.awaiting === 'bombInsert' ? 'insert'
      : nextPending?.awaiting === 'bombInsert' ? 'defuse' : 'bomb';
    const actor = prevPending?.sourcePlayerId ?? prev.currentPlayerId;
    const card = effect === 'defuse' ? first : drawn ?? prevPending?.drawnBomb;
    const cards: AnimCard[] = card ? [toAnimCard(card, 'public')] : [];
    if (effect === 'bomb' && !card) {
      // 无拆除时服务端直接淘汰，公开事件确认牌型，但不提供卡牌 ID。
      cards.push({ cardId: null, key: 'bomb', label: cardNameLabel('bomb'), visibility: 'public' });
    }
    push({
      type: effect, effect, duration: effectDuration(effect), cues: cuesFor(effect),
      sourcePlayerId: actor, cards,
      eventSeq: takeSeq(effect), params: { mine: actor === myId },
    });
  }

  const eliminated = next.players.filter(player => !player.alive && playerById(prev, player.id)?.alive);
  const duelEnded = next.phase === 'finished' && next.players.length === 2
    && eliminated.length === 1 && next.winnerPlayerId && eliminated[0]?.id !== next.winnerPlayerId;
  for (const victim of duelEnded ? eliminated : eliminationOrder(eliminated, serverEvents)) {
    push({
      type: 'eliminate', effect: 'boom', duration: DUR.boom, cues: cuesFor('boom'),
      sourcePlayerId: victim.id, eventSeq: takeSeq('eliminate'),
      count: playerById(prev, victim.id)?.handCount,
      params: { mine: victim.id === myId },
    });
  }

  // 胜者
  if (prev.phase !== 'finished' && next.phase === 'finished' && next.winnerPlayerId) {
    push({
      type: 'win',
      effect: 'win',
      duration: WIN_DURATION,
      sourcePlayerId: next.winnerPlayerId,
      eventSeq: takeSeq('win'),
      params: { mine: next.winnerPlayerId === myId },
    });
  }

  // 回合切换（放在最后，避免遮挡动作演出）
  if (prev.phase === 'playing' && next.phase === 'playing'
    && (prev.currentPlayerId !== next.currentPlayerId || prev.turnNumber !== next.turnNumber) && next.currentPlayerId) {
    push({
      type: 'turn',
      effect: 'turn',
      duration: DUR.turn,
      cues: events.some(event => event.type === 'draw') ? [] : [{ at: 0, sfx: 'turn' }],
      sourcePlayerId: next.currentPlayerId,
      params: { mine: next.currentPlayerId === myId },
    });
  }

  // 同一视图内已确认生效的技能与飞牌共享 1500ms；仍在反制中的牌不提前演出。
  const play = events.find(entry => entry.type === 'play' && entry.effect === 'play');
  const skill = events.find(entry => ['attack', 'skip', 'shuffle'].includes(entry.effect));
  if (play && skill) {
    events[events.indexOf(play)] = {
      ...play, effect: skill.effect, targetPlayerId: skill.targetPlayerId, cues: skill.cues,
    };
    events.splice(events.indexOf(skill), 1);
  }
  return events;
}
