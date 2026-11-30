import type { RoomError } from './errors';
import { findPlayer, getPlayersByJoinSequence, getSeatedPlayers } from './internal';
import { getNextGameNo, selectStartPlayer } from './game';
import type { RoomState } from './types';

export interface StartEligibilitySuccess {
  ok: true;
  startPlayerId: string;
  gameNo: number;
}

export interface StartEligibilityFailure {
  ok: false;
  error: RoomError;
}

export type StartEligibility = StartEligibilitySuccess | StartEligibilityFailure;

/**
 * 开局资格判断（不含房主身份与连接校验，供 UI 展示与领域内部复用）。
 * 依赖 T-04 的同一条判断链：等待状态、人数达标、全员准备、无投票、无进行中对局、有起始玩家。
 */
export function getStartEligibility(state: RoomState): StartEligibility {
  if (state.status === 'dissolved' || state.status === 'closed') {
    return { ok: false, error: { code: 'ROOM_CLOSED', detail: '房间已解散或已关闭' } };
  }
  if (state.status !== 'waiting') {
    return { ok: false, error: { code: 'ROOM_LOCKED', detail: '只有等待中的房间可以开局' } };
  }
  if (state.currentGame) {
    return { ok: false, error: { code: 'GAME_IN_PROGRESS', detail: '已有进行中的对局' } };
  }
  if (state.vote) {
    return { ok: false, error: { code: 'VOTE_ACTIVE', detail: '解散投票进行中不允许开局' } };
  }
  if (state.players.length !== state.targetPlayerCount) {
    return {
      ok: false,
      error: { code: 'COUNT_MISMATCH', detail: '在座人数与目标人数不一致' },
    };
  }
  if (state.players.some((player) => !player.isReady)) {
    return { ok: false, error: { code: 'NOT_READY', detail: '仍有玩家未准备' } };
  }
  const startPlayerId = selectStartPlayer(state);
  if (!startPlayerId) {
    return {
      ok: false,
      error: { code: 'PLAYER_COUNT_TOO_LOW', detail: '没有符合条件的起始玩家' },
    };
  }
  return { ok: true, startPlayerId, gameNo: getNextGameNo(state) };
}

/** 在线玩家数量；断线不释放座位，因此与在座人数分开统计。 */
export function getOnlinePlayerCount(state: RoomState): number {
  return state.players.filter((player) => player.connection === 'online').length;
}

/** 按座位升序返回在座玩家，供服务端生成房间成员列表。 */
export { getSeatedPlayers };

/** 按 joinSequence 升序返回在座玩家。 */
export { getPlayersByJoinSequence };

/** 查找在座玩家。 */
export { findPlayer };
