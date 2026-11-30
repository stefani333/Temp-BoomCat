import type { RoomEffect, RoomEvent, RoomState } from './types';

/**
 * 领域错误码。
 * 与网络协议错误码不是同一层：服务端可在此基础上映射客户端提示文案。
 */
export type RoomErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_ROOM_CODE'
  | 'INVALID_TARGET_COUNT'
  | 'INVALID_NICKNAME'
  | 'NICKNAME_REJECTED'
  | 'ROOM_FULL'
  | 'ROOM_LOCKED'
  | 'ROOM_CLOSED'
  | 'ALREADY_IN_ROOM'
  | 'NOT_IN_ROOM'
  | 'NOT_HOST'
  | 'PLAYER_OFFLINE'
  | 'NOT_READY'
  | 'COUNT_MISMATCH'
  | 'PLAYER_COUNT_TOO_LOW'
  | 'GAME_IN_PROGRESS'
  | 'GAME_MISMATCH'
  | 'INVALID_WINNER'
  | 'VOTE_ACTIVE'
  | 'NO_ACTIVE_VOTE'
  | 'NOT_ELIGIBLE'
  | 'ALREADY_VOTED'
  | 'VOTE_NOT_DUE'
  | 'VOTE_EXPIRED'
  | 'TARGET_NOT_REMOVABLE'
  | 'TARGET_LOCKED'
  | 'STALE_PLAN'
  | 'NOT_CLEANABLE';

export interface RoomError {
  code: RoomErrorCode;
  /** 具体原因，不含任何游戏私有信息。 */
  detail: string;
}

export interface RoomTransitionSuccess {
  ok: true;
  /** 转换后的房间状态；失败时调用方拿不到任何状态。 */
  state: RoomState;
  /** 是否产生了状态变化。false 表示幂等重复操作，房间版本不变。 */
  changed: boolean;
  events: RoomEvent[];
  effects: RoomEffect[];
}

export interface RoomTransitionFailure {
  ok: false;
  error: RoomError;
}

export type RoomTransitionResult = RoomTransitionSuccess | RoomTransitionFailure;

export function fail(code: RoomErrorCode, detail = ''): RoomTransitionFailure {
  return { ok: false, error: { code, detail } };
}

export function succeed(
  state: RoomState,
  events: RoomEvent[] = [],
  effects: RoomEffect[] = [],
): RoomTransitionSuccess {
  state.roomVersion += 1;
  return { ok: true, state, changed: true, events, effects };
}

/** 幂等重复操作：状态与版本都不变。 */
export function unchanged(state: RoomState): RoomTransitionSuccess {
  return { ok: true, state, changed: false, events: [], effects: [] };
}
