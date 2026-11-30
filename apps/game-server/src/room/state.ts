import {
  ROOM_SNAPSHOT_SCHEMA_VERSION,
  getVoteView,
  parseRoomSnapshot,
  type GameResultSummary,
  type RoomState,
  type VoteResult,
  type VoteView,
} from '@bombcat/room-core';
import { AppError } from '../common/errors';
import type { RoomRecord } from '../persistence/types';

/** 从数据库记录解析房间快照，并把包装列与领域状态做一致性校验。 */
export function recordToRoomState(record: RoomRecord): RoomState {
  const parsed = parseRoomSnapshot(record.snapshot);
  if (!parsed.ok) {
    throw new AppError('INTERNAL_ERROR', `房间快照校验失败：${parsed.error.code}`, {
      httpStatus: 500,
    });
  }
  const state = parsed.value.state;
  if (state.roomId !== record.id) {
    throw new AppError('INTERNAL_ERROR', '房间记录与快照 roomId 不一致', { httpStatus: 500 });
  }
  if (state.roomVersion !== record.roomVersion) {
    throw new AppError('INTERNAL_ERROR', '房间记录版本与快照版本不一致', { httpStatus: 500 });
  }
  return state;
}

/** 把领域状态投影为可持久化的房间记录，保留创建时间等存储层字段。 */
export function stateToRoomRecord(
  state: RoomState,
  previous: Pick<RoomRecord, 'createdAt' | 'updatedAt'>,
  now: number
): RoomRecord {
  return {
    id: state.roomId,
    code: state.roomCode,
    status: state.status,
    hostPlayerId: state.ownerPlayerId,
    targetPlayerCount: state.targetPlayerCount,
    roomVersion: state.roomVersion,
    snapshot: { schemaVersion: ROOM_SNAPSHOT_SCHEMA_VERSION, roomId: state.roomId, state },
    createdAt: previous.createdAt,
    updatedAt: now,
    waitingStartedAt: state.waitingStartedAt,
    waitingEmptySince: state.waitingEmptySince,
    finishedAt: state.finishedAt,
    dissolvedAt: state.dissolvedAt,
    closedAt: state.closedAt,
    voteDeadlineAt: state.vote?.deadlineAt ?? null,
    recoveryError: null,
  };
}

export interface RoomMemberView {
  playerId: string;
  nickname: string;
  seat: number;
  joinSequence: number;
  isReady: boolean;
  online: boolean;
  isHost: boolean;
  eliminated: boolean;
  isSpectator: boolean;
}

export interface RoomView {
  roomId: string;
  roomCode: string;
  status: RoomState['status'];
  ownerPlayerId: string | null;
  targetPlayerCount: number;
  roomVersion: number;
  members: RoomMemberView[];
  createdAt: number;
  waitingStartedAt: number | null;
  finishedAt: number | null;
  dissolvedAt: number | null;
  lastGame: GameResultSummary | null;
  vote: VoteView | null;
  lastVote: VoteResult | null;
}

/**
 * 公开房间视图：只含成员公开信息、投票逐人票型与结果摘要。
 * 不包含任何游戏私有状态、seed、RNG、抽牌堆或玩家手牌。
 */
export function toRoomView(state: RoomState, now: number): RoomView {
  const members: RoomMemberView[] = state.players
    .slice()
    .sort((a, b) => a.seat - b.seat)
    .map(player => ({
      playerId: player.playerId,
      nickname: player.nickname,
      seat: player.seat,
      joinSequence: player.joinSequence,
      isReady: player.isReady,
      online: player.connection === 'online',
      isHost: state.ownerPlayerId === player.playerId,
      eliminated: player.eliminated,
      isSpectator: player.isSpectator,
    }));
  return {
    roomId: state.roomId,
    roomCode: state.roomCode,
    status: state.status,
    ownerPlayerId: state.ownerPlayerId,
    targetPlayerCount: state.targetPlayerCount,
    roomVersion: state.roomVersion,
    members,
    createdAt: state.createdAt,
    waitingStartedAt: state.waitingStartedAt,
    finishedAt: state.finishedAt,
    dissolvedAt: state.dissolvedAt,
    lastGame: state.lastGame,
    vote: getVoteView(state, now),
    lastVote: state.lastVote,
  };
}

/** 开局资格的可读原因，供前端展示与房主判断。 */
export function describeStartBlock(state: RoomState): string | null {
  if (state.status !== 'waiting') return '当前房间状态不允许开始游戏';
  if (state.players.length !== state.targetPlayerCount) return '人数未达到目标人数';
  if (state.players.some(player => !player.isReady)) return '仍有玩家未准备';
  if (state.ownerPlayerId === null) return '房间没有房主';
  return null;
}
