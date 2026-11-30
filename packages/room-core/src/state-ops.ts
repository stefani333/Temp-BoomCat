import type {
  GameEndReason,
  HostTransferReason,
  RoomDissolveReason,
  RoomEffect,
  RoomEvent,
  RoomState,
} from './types';
import { pickNextOwner } from './internal';

/**
 * 房主转移：取当前在座玩家中 joinSequence 最小者（D-11）。
 * 无其他在座玩家时不转移，保留原房主等待重连或由解散流程处理。
 */
export function transferHost(
  state: RoomState,
  events: RoomEvent[],
  reason: HostTransferReason,
  excludePlayerId: string | null = state.ownerPlayerId,
): void {
  const fromPlayerId = state.ownerPlayerId;
  if (!fromPlayerId) return;
  const next = pickNextOwner(state, excludePlayerId ?? fromPlayerId);
  if (!next) return;
  if (next.playerId === fromPlayerId) return;
  state.ownerPlayerId = next.playerId;
  events.push({ type: 'host_transferred', fromPlayerId, toPlayerId: next.playerId, reason });
}

/**
 * 废弃当前进行中的对局：记录 abandoned 摘要、清空当前对局关联并声明需要清理快照。
 * 不产生胜者，正常胜利与废弃必须区分（P-21）。
 */
export function abandonGame(
  state: RoomState,
  events: RoomEvent[],
  effects: RoomEffect[],
  reason: Extract<GameEndReason, 'last_player_left' | 'dissolution_vote_passed'>,
  now: number,
): void {
  const game = state.currentGame;
  if (!game) return;
  state.lastGame = {
    gameId: game.gameId,
    gameNo: game.gameNo,
    outcome: 'abandoned',
    reason,
    winnerPlayerId: null,
    winnerDisqualified: false,
    endedAt: now,
  };
  state.currentGame = null;
  events.push({ type: 'game_abandoned', gameId: game.gameId, gameNo: game.gameNo, reason });
  effects.push({ type: 'clear_game_snapshot', gameId: game.gameId, gameNo: game.gameNo });
}

/**
 * 房间解散：进入 dissolved 终态前状态，等待归档后由 closeRoom 关闭。
 * 调用方负责在此之前完成投票摘要、当前对局废弃与玩家座位处理。
 */
export function dissolveRoom(
  state: RoomState,
  events: RoomEvent[],
  reason: RoomDissolveReason,
  now: number,
): void {
  state.status = 'dissolved';
  state.dissolvedAt = now;
  state.vote = null;
  state.waitingEmptySince = null;
  events.push({ type: 'room_dissolved', reason });
}
