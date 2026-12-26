/** 后台 API 客户端：统一同源请求、CSRF 请求头与错误结构。 */
export const API_BASE = '/api/admin/v1';

export type AdminRole = 'super_admin' | 'operator' | 'viewer';

export interface AdminProfile {
  timeZone?: string;
  adminId: string;
  username: string;
  displayName: string;
  role: AdminRole;
  roleLabel?: string;
  permissions: string[];
  expiresAt?: number;
}

export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface RangeMeta {
  from: number;
  to: number;
  timeZone: string;
}

export interface Totals {
  roomTotal: number;
  gameTotal: number;
  finishedGameTotal: number;
  completionRate: number | null;
  averageDurationMs: number | null;
  onlineRoomCount: number;
  waitingRoomCount: number;
}

export interface DailyPoint {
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

export interface DashboardData {
  range: RangeMeta;
  totals: Totals;
  daily: DailyPoint[];
  roomSizeDistribution: CountBucket[];
  gameStatusDistribution: CountBucket[];
  recentRooms: RoomSummary[];
  recentGames: GameSummary[];
  recentEvents: Array<{ id: string; createdAt: number; eventType: string; actorUsername: string | null; result: string }>;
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
  sessions: Array<{ createdAt: number; expiresAt: number; lastSeenAt: number; revokedAt: number | null; expired: boolean }>;
  rooms: Array<{ roomId: string; code: string; status: string; seat: number; nickname: string; joinedAt: number; roomCreatedAt: number }>;
  games: Array<{ gameId: string; roomId: string; roomCode: string; gameNo: number; status: string; seat: number; nickname: string; winner: boolean; endedAt: number | null; createdAt: number }>;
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

export interface RoomDetail extends RoomSummary {
  members: Array<{ playerId: string; nickname: string; seat: number; joinSequence: number; isReady: boolean; online: boolean; eliminated: boolean; isSpectator: boolean }>;
  vote: { voteId: string; initiatorPlayerId: string; startedAt: number; deadlineAt: number; resumeStatus: string; entries: Array<{ playerId: string; choice: string; votedAt: number | null; implicit: boolean }> } | null;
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

export interface GameDetail extends GameSummary {
  participants: Array<{ playerId: string; seat: number; nickname: string }>;
  resultSummary: unknown;
  publicEvents: unknown;
  actionStats: Array<{ actionType: string; count: number; lastStateVersion: number }>;
  winnerDisqualified: boolean;
  winnerDisqualifiedReason: string | null;
}

export interface AuditLog {
  id: string;
  adminId: string | null;
  actorUsername: string | null;
  eventType: string;
  targetType: string | null;
  targetId: string | null;
  result: 'success' | 'failure' | 'denied';
  requestId: string | null;
  ip: string | null;
  detail: Record<string, unknown>;
  createdAt: number;
}

export interface SystemInfo {
  version: string;
  uptimeSeconds: number;
  storageMode: string;
  ready: boolean;
  database: string;
  migrations: string;
  migrationPending: string[];
  migrationUnexpected: string[];
  recovery: { recoveredRooms: number; recoveredGames: number; isolatedRooms: number };
  health: { status: string };
  timeZone: string;
  auditRetentionDays: number;
}

export interface AdminUser {
  adminId: string;
  username: string;
  displayName: string;
  role: AdminRole;
  roleLabel: string;
  status: 'active' | 'disabled';
  permissions: string[];
  failedLoginAttempts: number;
  lockedUntil: number | null;
  lastLoginAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface RoleDefinition {
  role: AdminRole;
  label: string;
  permissions: string[];
  editable: boolean;
}

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function csrfToken(): string {
  const match = document.cookie
    .split(';')
    .map(item => item.trim())
    .find(item => item.startsWith('bombcat.admin.csrf='));
  return match ? decodeURIComponent(match.slice('bombcat.admin.csrf='.length)) : '';
}

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (method !== 'GET' && method !== 'HEAD') headers['x-admin-csrf'] = csrfToken();
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      method,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new ApiError('NETWORK_ERROR', '无法连接后台服务，请检查网络或服务状态', 0);
  }
  const body = (await response.json().catch(() => null)) as
    | { ok: true; data: T }
    | { ok: false; error: { code: string; message: string } }
    | null;
  if (!response.ok || !body || body.ok === false) {
    const error = body && body.ok === false ? body.error : null;
    if (response.status === 401) {
      window.dispatchEvent(new Event('admin:unauthorized'));
    }
    throw new ApiError(
      error?.code ?? `HTTP_${response.status}`,
      error?.message ?? '后台请求失败',
      response.status
    );
  }
  return body.data;
}

export interface RangeParams {
  range?: string;
  from?: string;
  to?: string;
}

export const api = {
  me: () => request<{ admin: AdminProfile }>('/auth/me'),
  login: (username: string, password: string) =>
    request<{ admin: AdminProfile; expiresAt: number }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),

  dashboard: (params: RangeParams) => request<DashboardData>(`/dashboard${query({ ...params })}`),
  statistics: (params: RangeParams) =>
    request<{ range: RangeMeta; daily: DailyPoint[]; roomSizeDistribution: CountBucket[]; gameStatusDistribution: CountBucket[] }>(
      `/statistics${query({ ...params })}`
    ),

  players: (params: Record<string, string | number | undefined>) =>
    request<PageResult<PlayerSummary>>(`/players${query(params)}`),
  player: (id: string) => request<PlayerDetail>(`/players/${encodeURIComponent(id)}`),

  rooms: (params: Record<string, string | number | undefined>) =>
    request<PageResult<RoomSummary>>(`/rooms${query(params)}`),
  room: (id: string) => request<RoomDetail>(`/rooms/${encodeURIComponent(id)}`),

  games: (params: Record<string, string | number | undefined>) =>
    request<PageResult<GameSummary>>(`/games${query(params)}`),
  game: (id: string) => request<GameDetail>(`/games/${encodeURIComponent(id)}`),

  auditLogs: (params: Record<string, string | number | undefined>) =>
    request<PageResult<AuditLog> & { snapshot: number }>(`/audit-logs${query(params)}`),
  auditLog: (id: string) => request<AuditLog>(`/audit-logs/${encodeURIComponent(id)}`),

  system: () => request<SystemInfo>('/system'),

  admins: () => request<{ items: AdminUser[] }>('/admins'),
  createAdmin: (body: { username: string; password: string; displayName: string; role: AdminRole }) =>
    request<AdminUser>('/admins', { method: 'POST', body: JSON.stringify(body) }),
  updateAdmin: (id: string, body: { role?: AdminRole; status?: 'active' | 'disabled'; displayName?: string }) =>
    request<AdminUser>(`/admins/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  roles: () => request<{ items: RoleDefinition[] }>('/roles'),
};

/** 审计日志导出：带会话请求，失败时抛出可读错误，不把内容写入页面。 */
export async function downloadAuditCsv(params: { adminId?: string; from?: string; to?: string; eventType?: string; result?: string }): Promise<void> {
  const response = await fetch(`${API_BASE}/audit-logs/export${query(params)}`, {
    credentials: 'include',
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as
      | { error?: { code?: string; message?: string } }
      | null;
    if (response.status === 401) window.dispatchEvent(new Event('admin:unauthorized'));
    throw new ApiError(body?.error?.code ?? `HTTP_${response.status}`, body?.error?.message ?? '导出失败', response.status);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `audit-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
