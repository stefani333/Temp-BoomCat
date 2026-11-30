import { fail, succeed, type RoomTransitionResult } from './errors';
import { cloneRoomState, isFiniteTime } from './internal';
import type { RoomCloseReason, RoomState } from './types';
import { FINISHED_ROOM_RETENTION_MS, GAME_RECORD_RETENTION_MS, WAITING_ROOM_RECLAIM_MS } from './types';

export type CleanupEligibilityReason =
  | 'waiting_empty_timeout'
  | 'finished_retention'
  | 'dissolved_archived'
  | 'not_due'
  | 'active'
  | 'closed';

export interface RoomCleanupEligibility {
  eligible: boolean;
  reason: CleanupEligibilityReason;
  /** 预计到期时间；没有明确到期时间时为 null。 */
  dueAt: number | null;
}

/**
 * 房间回收资格（P-07、D-07）。
 * - waiting：无在线连接满 30 分钟。
 * - finished：结束满 24 小时。
 * - dissolved：归档完成后可关闭（归档由服务端完成，本包只判断状态）。
 * - playing / voting：不因断线回收。
 * 只做领域判断，不执行任何删除。
 */
export function getRoomCleanupEligibility(
  state: RoomState,
  now: number,
): RoomCleanupEligibility {
  if (state.status === 'closed') return { eligible: false, reason: 'closed', dueAt: null };
  if (state.status === 'playing' || state.status === 'voting') {
    return { eligible: false, reason: 'active', dueAt: null };
  }
  if (state.status === 'waiting') {
    if (state.waitingEmptySince === null) {
      return { eligible: false, reason: 'active', dueAt: null };
    }
    const dueAt = state.waitingEmptySince + WAITING_ROOM_RECLAIM_MS;
    return {
      eligible: isFiniteTime(now) && now >= dueAt,
      reason: now >= dueAt ? 'waiting_empty_timeout' : 'not_due',
      dueAt,
    };
  }
  if (state.status === 'finished') {
    if (state.finishedAt === null) return { eligible: false, reason: 'not_due', dueAt: null };
    const dueAt = state.finishedAt + FINISHED_ROOM_RETENTION_MS;
    return {
      eligible: isFiniteTime(now) && now >= dueAt,
      reason: now >= dueAt ? 'finished_retention' : 'not_due',
      dueAt,
    };
  }
  return { eligible: true, reason: 'dissolved_archived', dueAt: state.dissolvedAt };
}

export interface CloseRoomInput {
  now: number;
}

/** 关闭房间（T-17、T-18、T-20）：先判断回收资格，满足后才进入 closed 终态。 */
export function closeRoom(state: RoomState, input: CloseRoomInput): RoomTransitionResult {
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  if (state.status === 'closed') return fail('NOT_CLEANABLE', '房间已关闭');
  const eligibility = getRoomCleanupEligibility(state, input.now);
  if (!eligibility.eligible) {
    return fail('NOT_CLEANABLE', '房间尚未满足回收条件');
  }
  const reason = eligibility.reason as RoomCloseReason;
  const draft = cloneRoomState(state);
  draft.status = 'closed';
  draft.closedAt = input.now;
  draft.waitingEmptySince = null;
  return succeed(draft, [{ type: 'room_closed', reason }]);
}

export interface GameRecordRetention {
  dueAt: number | null;
  expired: boolean;
}

/**
 * 对局记录保留策略（P-08、P-21-7）：正常结束与废弃对局均保留结果、公开事件与时间 90 天。
 * 本包只给出到期时间与是否到期，删除由服务端完成。
 */
export function getGameRecordRetention(state: RoomState, now: number): GameRecordRetention {
  if (!state.lastGame) return { dueAt: null, expired: false };
  const dueAt = state.lastGame.endedAt + GAME_RECORD_RETENTION_MS;
  return { dueAt, expired: isFiniteTime(now) && now >= dueAt };
}
