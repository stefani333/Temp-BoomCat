import { AppError } from '../common/errors';

export interface RoomRecord {
  id: string;
  code: string;
  status: string;
  hostPlayerId: string | null;
  targetPlayerCount: number;
  roomVersion: number;
  snapshot: object;
  createdAt: number;
  updatedAt: number;
  waitingStartedAt: number | null;
  waitingEmptySince: number | null;
  finishedAt: number | null;
  dissolvedAt: number | null;
  closedAt: number | null;
  voteDeadlineAt: number | null;
  recoveryError: string | null;
}

export interface GameRecord {
  id: string;
  roomId: string;
  gameNo: number;
  startPlayerId: string | null;
  status: 'playing' | 'finished' | 'abandoned';
  stateSchemaVersion: number;
  state: object | null;
  stateVersion: number;
  seed: number;
  winnerPlayerId: string | null;
  winnerDisqualified: boolean;
  winnerDisqualifiedReason: 'left' | 'disconnected' | null;
  resultSummary: object | null;
  publicEvents: object;
  createdAt: number;
  endedAt: number | null;
}

export interface GameActionRecord {
  gameId: string;
  roomId: string;
  playerId: string;
  reqId: string;
  actionType: string;
  stateVersion: number;
  resultCode: string;
  actionPayload: object | null;
  result: object | null;
}

export interface GuestRecord {
  id: string;
  status: 'active' | 'blocked';
  createdAt: number;
}

export interface GuestSessionRecord {
  id: string;
  guestId: string;
  tokenHash: string;
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
  lastSeenAt: number;
}

export interface FinishGamePatch {
  status: 'finished' | 'abandoned';
  winnerPlayerId: string | null;
  winnerDisqualified: boolean;
  winnerDisqualifiedReason: 'left' | 'disconnected' | null;
  resultSummary: object | null;
  publicEvents: object;
  endedAt: number;
}

/** 对局参与者快照：仅身份与座位，不含手牌、牌堆或隐藏状态。 */
export interface GameParticipantRecord {
  playerId: string;
  seat: number;
  nickname: string;
}

/**
 * 事务内可见的持久化操作。所有写入在同一个数据库事务中完成；
 * 房间写入必须携带期望版本，版本不一致抛出 StaleRoomVersionError。
 */
export interface TransactionContext {
  lockRoom(roomId: string): Promise<RoomRecord | null>;
  lockRoomByCode(code: string): Promise<RoomRecord | null>;
  findRoom(roomId: string): Promise<RoomRecord | null>;
  findRoomByCode(code: string): Promise<RoomRecord | null>;
  insertRoom(record: RoomRecord): Promise<void>;
  updateRoom(record: RoomRecord, expectedVersion: number): Promise<void>;
  insertGame(game: GameRecord): Promise<void>;
  /** 写入开局参与者快照；与对局、房间写入处于同一事务。 */
  insertGameParticipants(gameId: string, participants: GameParticipantRecord[]): Promise<void>;
  findPlayingGameByRoom(roomId: string): Promise<GameRecord | null>;
  lockGame(gameId: string): Promise<GameRecord | null>;
  updateGameState(
    gameId: string,
    expectedVersion: number,
    state: object,
    stateVersion: number
  ): Promise<void>;
  finishGame(gameId: string, patch: FinishGamePatch): Promise<void>;
  findAction(gameId: string, playerId: string, reqId: string): Promise<GameActionRecord | null>;
  /** 写入幂等记录；唯一键冲突返回 false，由调用方读取已提交记录。 */
  insertAction(record: GameActionRecord): Promise<boolean>;
}

export interface Store extends TransactionContext {
  transaction<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T>;
  listRecoverableRooms(): Promise<RoomRecord[]>;
  listDueVoteRooms(now: number): Promise<RoomRecord[]>;
  listCleanupCandidateRooms(): Promise<RoomRecord[]>;
  findPlayingGameByRoom(roomId: string): Promise<GameRecord | null>;
  findLatestGameByRoom(roomId: string): Promise<GameRecord | null>;
  listPlayingGames(): Promise<GameRecord[]>;
  findGame(gameId: string): Promise<GameRecord | null>;
  listRoomsByGuest(guestId: string): Promise<RoomRecord[]>;
  createGuest(record: GuestRecord): Promise<void>;
  findGuest(guestId: string): Promise<GuestRecord | null>;
  createSession(record: GuestSessionRecord): Promise<void>;
  findSessionByTokenHash(tokenHash: string): Promise<GuestSessionRecord | null>;
  touchSession(sessionId: string, at: number): Promise<void>;
  touchGuest(guestId: string, at: number): Promise<void>;
  deleteExpiredGames(before: number): Promise<number>;
  close(): Promise<void>;
}

/** 房间写入版本冲突；继承 AppError 以便 HTTP 与实时通道都返回可重同步的客户端错误码。 */
export class StaleRoomVersionError extends AppError {
  constructor(
    readonly roomId: string,
    readonly expected: number,
    readonly actual: number
  ) {
    super('STALE_ROOM_VERSION', '房间数据已更新，请重新同步', {
      httpStatus: 409,
      resyncRequired: true,
    });
    this.name = 'StaleRoomVersionError';
  }
}

export class StaleGameVersionError extends Error {
  readonly code = 'STALE_STATE';

  constructor(
    readonly gameId: string,
    readonly expected: number,
    readonly actual: number
  ) {
    super(`对局版本冲突：期望 ${expected}，实际 ${actual}`);
    this.name = 'StaleGameVersionError';
  }
}
