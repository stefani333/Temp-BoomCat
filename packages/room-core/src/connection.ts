import { fail, succeed, unchanged, type RoomTransitionResult } from './errors';
import {
  cloneRoomState,
  findPlayer,
  isFiniteTime,
  isNonEmptyString,
  shouldDisqualifyWinner,
  syncWaitingEmptySince,
} from './internal';
import { transferHost } from './state-ops';
import type { RoomEffect, RoomEvent, RoomState } from './types';

export interface DisconnectPlayerInput {
  playerId: string;
  now: number;
  /** 断开事件对应的连接引用；与当前连接不一致时视为过期事件，忽略。 */
  connectionId?: string;
}

export interface ReconnectPlayerInput {
  playerId: string;
  connectionId: string;
  now: number;
}

/**
 * 玩家断线（T-07）。
 * 只改变连接状态：不释放座位、不改变准备状态、不改变回合、不发起投票。
 * 房主在 waiting 中断线时按 joinSequence 转移（T-15a）；对局中断线不转移。
 */
export function disconnectPlayer(
  state: RoomState,
  input: DisconnectPlayerInput,
): RoomTransitionResult {
  if (!isNonEmptyString(input.playerId)) return fail('INVALID_INPUT', 'playerId 必须是非空字符串');
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  const player = findPlayer(state, input.playerId);
  if (!player) return fail('NOT_IN_ROOM', '玩家不在房间内');
  if (input.connectionId !== undefined && player.connectionId !== input.connectionId) {
    // 旧连接已被新连接替换后，其断开事件不应影响当前状态。
    return unchanged(state);
  }
  if (player.connection === 'offline') return unchanged(state);

  const draft = cloneRoomState(state);
  const target = findPlayer(draft, input.playerId);
  if (!target) return fail('NOT_IN_ROOM', '玩家不在房间内');
  target.connection = 'offline';
  target.connectionId = null;
  const events: RoomEvent[] = [{ type: 'player_disconnected', playerId: input.playerId }];

  if (draft.status === 'waiting' && draft.ownerPlayerId === input.playerId) {
    transferHost(draft, events, 'host_disconnected', input.playerId);
  }
  if (shouldDisqualifyWinner(draft) && draft.lastGame?.winnerPlayerId === input.playerId) {
    draft.lastGame.winnerDisqualified = true;
    events.push({
      type: 'winner_disqualified',
      gameId: draft.lastGame.gameId,
      winnerPlayerId: input.playerId,
      reason: 'disconnected',
    });
  }
  syncWaitingEmptySince(draft, input.now);
  return succeed(draft, events);
}

/**
 * 玩家重连（T-08）。
 * 保留座位与 joinSequence；不恢复上一局胜者的先手候选资格（P-17）。
 * 同一玩家只允许一个有效连接：新连接建立时通过副作用意图要求服务端断开旧连接。
 */
export function reconnectPlayer(
  state: RoomState,
  input: ReconnectPlayerInput,
): RoomTransitionResult {
  if (!isNonEmptyString(input.playerId)) return fail('INVALID_INPUT', 'playerId 必须是非空字符串');
  if (!isNonEmptyString(input.connectionId)) {
    return fail('INVALID_INPUT', 'connectionId 必须是非空字符串');
  }
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  const player = findPlayer(state, input.playerId);
  if (!player) return fail('NOT_IN_ROOM', '玩家不在房间内');
  if (player.connection === 'online' && player.connectionId === input.connectionId) {
    return unchanged(state);
  }

  const draft = cloneRoomState(state);
  const target = findPlayer(draft, input.playerId);
  if (!target) return fail('NOT_IN_ROOM', '玩家不在房间内');
  const replacedConnectionId = target.connectionId;
  target.connection = 'online';
  target.connectionId = input.connectionId;
  const effects: RoomEffect[] = [];
  if (replacedConnectionId && replacedConnectionId !== input.connectionId) {
    effects.push({
      type: 'disconnect_replaced_connection',
      playerId: input.playerId,
      connectionId: replacedConnectionId,
    });
  }
  syncWaitingEmptySince(draft, input.now);
  return succeed(
    draft,
    [{ type: 'player_reconnected', playerId: input.playerId, replacedConnectionId }],
    effects,
  );
}
