/**
 * GameView → 牌桌画面数据。
 *
 * 这是隐藏信息的唯一入口：画面只允许拿到自己的手牌（myHand）、对手手牌数量、
 * 弃牌堆（公开）与待处理效果的公开字段。对手手牌身份不会出现在 TableScene 中。
 */

import { AVATAR_BY_SEAT_INDEX } from './atlas';
import { cardDisplayName, type Card, type GameView } from '@bombcat/game-core';

export interface SceneHandGroup {
  key: string;
  cards: Card[];
  /** main 的完整卡牌名称，供无障碍层与日志使用。 */
  label: string;
  /** 画布卡面条用的短名，去掉括号说明，避免超出 V8 的字号与宽度。 */
  shortLabel: string;
  selected: number;
}

export interface SceneOpponent {
  id: string;
  name: string;
  seat: number;
  alive: boolean;
  current: boolean;
  offline: boolean;
  handCount: number;
  avatarIndex: number;
}

export interface TableScene {
  phase: GameView['phase'];
  canInspect?: boolean;
  turn: {
    number: number;
    remaining: number;
    currentName: string;
    mine: boolean;
    canAct: boolean;
  };
  me: {
    id: string;
    name: string;
    seat: number;
    alive: boolean;
    handCount: number;
    defuseCount: number;
    spectator: boolean;
  };
  opponents: SceneOpponent[];
  groups: SceneHandGroup[];
  piles: {
    draw: number;
    discard: Card[];
  };
  pending: {
    kind: NonNullable<GameView['pending']>['kind'];
    awaiting: NonNullable<GameView['pending']>['awaiting'];
    sourceName: string;
    targetName: string | null;
    labels: string[];
    counterDepth: number;
  } | null;
  winnerName: string | null;
  selectedIds: string[];
  /** 当前需要玩家在牌桌上直接点选的对手 ID；为空表示不在选目标状态。 */
  targets: string[];
}

export function cardKey(card: Card): string {
  return card.cat ? `cat:${card.cat}` : card.type;
}

/** 与 V8 groups() 一致：同 key 归组，猫牌排在普通牌之后。 */
export function groupHand(hand: readonly Card[]): Card[][] {
  const map = new Map<string, Card[]>();
  for (const card of hand) {
    const key = cardKey(card);
    const group = map.get(key);
    if (group) group.push(card);
    else map.set(key, [card]);
  }
  return [...map.values()].sort((a, b) => Number(!!a[0]?.cat) - Number(!!b[0]?.cat));
}

export function avatarForSeat(seat: number): number {
  return AVATAR_BY_SEAT_INDEX[seat - 1] ?? 16;
}

export function buildScene(
  view: GameView,
  options: {
    selectedIds?: readonly string[];
    canInspect?: boolean;
    offlinePlayerIds?: readonly string[];
    isSpectator?: boolean;
    targetIds?: readonly string[];
  } = {},
): TableScene {
  const selected = options.selectedIds ?? [];
  const offline = options.offlinePlayerIds ?? [];
  const meId = view.myPlayerId;
  const me = view.players.find((player) => player.id === meId);
  const spectator = options.isSpectator || !me?.alive;
  const hand = spectator ? [] : view.myHand;
  const seatOffset = (seat: number) => seat > (me?.seat ?? 0) ? seat : seat + view.targetPlayerCount;
  const opponents = view.players
    .filter((player) => player.id !== meId)
    .sort((a, b) => seatOffset(a.seat) - seatOffset(b.seat))
    .map((player) => ({
      id: player.id,
      name: player.name,
      seat: player.seat,
      alive: player.alive,
      current: player.isCurrent,
      offline: offline.includes(player.id),
      handCount: player.handCount,
      avatarIndex: avatarForSeat(player.seat),
    }));

  const groups = groupHand(hand).map((cards) => ({
    key: cardKey(cards[0] as Card),
    cards,
    // 保留 main 的完整卡牌名称；画布上按 V8 的字号限制自行截短显示
    label: cardDisplayName(cards[0] as Card),
    shortLabel: cardDisplayName(cards[0] as Card).replace(/（[^）]*）/g, ''),
    selected: cards.filter((card) => selected.includes(card.id)).length,
  }));

  const pending = view.pending;

  return {
    phase: view.phase,
    canInspect: !spectator && view.phase === "playing" && (options.canInspect ?? true),
    turn: {
      number: view.turnNumber,
      remaining: view.turnsRemaining,
      currentName: view.currentPlayerName,
      mine: view.isMyTurn,
      canAct: view.canAct && !spectator,
    },
    me: {
      id: meId,
      name: me?.name ?? '我',
      seat: me?.seat ?? 0,
      alive: me?.alive ?? false,
      handCount: hand.length,
      defuseCount: hand.filter((card) => card.type === 'defuse').length,
      spectator,
    },
    opponents,
    groups,
    piles: {
      draw: view.drawPileCount,
      discard: view.discardPile,
    },
    pending: pending
      ? {
          kind: pending.kind,
          awaiting: pending.awaiting,
          sourceName: pending.sourceName,
          targetName: pending.targetName ?? null,
          labels: pending.playedCardLabels,
          counterDepth: pending.counterDepth,
        }
      : null,
    winnerName: view.winnerName,
    selectedIds: hand.filter(card => selected.includes(card.id)).map(card => card.id),
    targets: options.targetIds ? [...options.targetIds] : [],
  };
}
