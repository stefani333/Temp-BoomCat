import type { AdminPermission, AdminRole } from './permissions';

/** 管理员账号记录。密码字段只保存哈希，禁止在任何查询视图中返回。 */
export interface AdminUserRecord {
  id: string;
  username: string;
  passwordHash: string;
  displayName: string;
  role: AdminRole;
  status: 'active' | 'disabled';
  failedLoginAttempts: number;
  lockedUntil: number | null;
  lastLoginAt: number | null;
  passwordChangedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

/** 管理员会话记录。令牌与 CSRF 令牌只保存哈希。 */
export interface AdminSessionRecord {
  id: string;
  adminId: string;
  tokenHash: string;
  csrfTokenHash: string;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  revokedAt: number | null;
  ip: string | null;
  userAgent: string | null;
}

export type AdminAuditResult = 'success' | 'failure' | 'denied';

export interface AdminAuditRecord {
  id?: string;
  adminId: string | null;
  actorUsername: string | null;
  eventType: string;
  targetType: string | null;
  targetId: string | null;
  result: AdminAuditResult;
  requestId: string | null;
  ip: string | null;
  detail: Record<string, unknown>;
  createdAt: number;
}

export interface AdminAuditQuery {
  page: number;
  pageSize: number;
  adminId?: string;
  eventType?: string;
  result?: AdminAuditResult;
  from?: number;
  to?: number;
}

export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PlayerListQuery {
  page: number;
  pageSize: number;
  keyword?: string;
  from?: number;
  to?: number;
}

export interface PlayerSessionView {
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  revokedAt: number | null;
  expired: boolean;
}

export interface PlayerRoomView {
  roomId: string;
  code: string;
  status: string;
  seat: number;
  nickname: string;
  joinedAt: number;
  roomCreatedAt: number;
}

export interface PlayerGameView {
  gameId: string;
  roomId: string;
  roomCode: string;
  gameNo: number;
  status: string;
  seat: number;
  nickname: string;
  winner: boolean;
  endedAt: number | null;
  createdAt: number;
}

export interface PlayerSummary {
  playerId: string;
  nickname: string | null;
  nicknameSource: 'room' | null;
  status: 'active' | 'blocked';
  createdAt: number;
  lastSeenAt: number;
  roomCount: number;
  gameCount: number;
}

export interface PlayerDetail extends PlayerSummary {
  sessions: PlayerSessionView[];
  rooms: PlayerRoomView[];
  games: PlayerGameView[];
}

export interface RoomSummary {
  roomId: string;
  code: string;
  status: string;
  hostPlayerId: string | null;
  hostNickname: string | null;
  playerCount: number;
  targetPlayerCount: number;
  createdAt: number;
  updatedAt: number;
  finishedAt: number | null;
  dissolvedAt: number | null;
  closedAt: number | null;
}

export interface RoomMemberView {
  playerId: string;
  nickname: string;
  seat: number;
  joinSequence: number;
  isReady: boolean;
  online: boolean;
  eliminated: boolean;
  isSpectator: boolean;
}

export interface RoomVoteView {
  voteId: string;
  initiatorPlayerId: string;
  startedAt: number;
  deadlineAt: number;
  resumeStatus: string;
  entries: Array<{ playerId: string; choice: string; votedAt: number | null; implicit: boolean }>;
}

export interface RoomDetail extends RoomSummary {
  members: RoomMemberView[];
  vote: RoomVoteView | null;
  lastVote: unknown;
  lastGame: unknown;
  recoveryError: string | null;
  games: GameSummary[];
}

export interface GameSummary {
  gameId: string;
  roomId: string;
  roomCode: string;
  gameNo: number;
  status: 'playing' | 'finished' | 'abandoned';
  startPlayerId: string | null;
  winnerPlayerId: string | null;
  winnerNickname: string | null;
  participantCount: number;
  createdAt: number;
  endedAt: number | null;
  durationMs: number | null;
}

export interface GameParticipantView {
  playerId: string;
  seat: number;
  nickname: string;
}

export interface GameActionResultStat {
  actionType: string;
  count: number;
  lastStateVersion: number;
}

export interface GameDetail extends GameSummary {
  participants: GameParticipantView[];
  resultSummary: unknown;
  publicEvents: unknown;
  actionStats: GameActionResultStat[];
  winnerDisqualified: boolean;
  winnerDisqualifiedReason: string | null;
}

export interface DashboardTotals {
  roomTotal: number;
  gameTotal: number;
  finishedGameTotal: number;
  completionRate: number | null;
  averageDurationMs: number | null;
  onlineRoomCount: number;
  waitingRoomCount: number;
}

export interface DailyTrendPoint {
  date: string;
  roomsCreated: number;
  gamesStarted: number;
  gamesFinished: number;
  gamesAbandoned: number;
  completionRate: number | null;
  averageDurationMs: number | null;
}

export interface CountBucket {
  key: string;
  count: number;
}

export interface StatisticsSnapshot {
  daily: DailyTrendPoint[];
  roomSizeDistribution: CountBucket[];
  gameStatusDistribution: CountBucket[];
}

export interface AdminStore {
  createAdmin(record: AdminUserRecord): Promise<void>;
  findAdminById(adminId: string): Promise<AdminUserRecord | null>;
  findAdminByUsername(username: string): Promise<AdminUserRecord | null>;
  listAdmins(): Promise<AdminUserRecord[]>;
  updateAdmin(record: AdminUserRecord): Promise<void>;
  countActiveSuperAdmins(excludeAdminId?: string): Promise<number>;

  createAdminSession(record: AdminSessionRecord): Promise<void>;
  findAdminSessionByTokenHash(tokenHash: string): Promise<AdminSessionRecord | null>;
  touchAdminSession(sessionId: string, at: number): Promise<void>;
  revokeAdminSession(sessionId: string, at: number): Promise<void>;
  revokeAdminSessions(adminId: string, at: number): Promise<void>;

  appendAdminAudit(record: AdminAuditRecord): Promise<void>;
  findAdminAuditById(id: string): Promise<AdminAuditRecord | null>;
  listAdminAudit(query: AdminAuditQuery): Promise<PageResult<AdminAuditRecord>>;
  listAdminAuditForExport(query: Omit<AdminAuditQuery, 'page' | 'pageSize'>, limit: number): Promise<AdminAuditRecord[]>;
  purgeAdminAuditBefore(cutoff: number): Promise<number>;

  insertGameParticipants(gameId: string, participants: Array<{ playerId: string; seat: number; nickname: string }>): Promise<void>;

  dashboardTotals(from: number, to: number): Promise<DashboardTotals>;
  dailyTrend(from: number, to: number, timeZone: string): Promise<DailyTrendPoint[]>;
  roomSizeDistribution(from: number, to: number): Promise<CountBucket[]>;
  gameStatusDistribution(from: number, to: number): Promise<CountBucket[]>;

  listPlayers(query: PlayerListQuery): Promise<PageResult<PlayerSummary>>;
  getPlayerDetail(playerId: string, limit: number): Promise<PlayerDetail | null>;

  listRooms(query: { page: number; pageSize: number; code?: string; status?: string; from?: number; to?: number }): Promise<PageResult<RoomSummary>>;
  getRoomDetail(roomId: string): Promise<RoomDetail | null>;

  listGames(query: {
    page: number;
    pageSize: number;
    gameId?: string;
    roomCode?: string;
    status?: string;
    winnerPlayerId?: string;
    from?: number;
    to?: number;
  }): Promise<PageResult<GameSummary>>;
  getGameDetail(gameId: string): Promise<GameDetail | null>;

  recentRooms(limit: number): Promise<RoomSummary[]>;
  recentGames(limit: number): Promise<GameSummary[]>;
}

/** 权限检查上下文，供控制器与服务统一使用。 */
export interface AdminPrincipal {
  adminId: string;
  username: string;
  displayName: string;
  role: AdminRole;
  permissions: AdminPermission[];
  sessionId: string;
  expiresAt: number;
}
