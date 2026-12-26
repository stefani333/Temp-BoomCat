import type { DataSource } from 'typeorm';
import type { DatabaseService } from '../service/database.service';
import type {
  AdminAuditQuery,
  AdminAuditRecord,
  AdminSessionRecord,
  AdminStore,
  AdminUserRecord,
  CountBucket,
  DailyTrendPoint,
  DashboardTotals,
  GameDetail,
  GameSummary,
  PageResult,
  PlayerDetail,
  PlayerListQuery,
  PlayerSummary,
  RoomDetail,
  RoomSummary,
} from './store';
import { normaliseIp } from './ip-allowlist';
import { parseRoomMembers, parseRoomVote, parseSnapshotState } from './room-view';
import { enumerateDays } from './time';

function toMs(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function number(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function dateOrNull(value: unknown): number | null {
  return toMs(value);
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function rowToAdmin(row: Record<string, unknown>): AdminUserRecord {
  return {
    id: String(row.id),
    username: String(row.username),
    passwordHash: String(row.password_hash ?? row.passwordHash),
    displayName: String(row.display_name ?? row.displayName),
    role: row.role as AdminUserRecord['role'],
    status: row.status as AdminUserRecord['status'],
    failedLoginAttempts: number(row.failed_login_attempts ?? row.failedLoginAttempts),
    lockedUntil: dateOrNull(row.locked_until ?? row.lockedUntil),
    lastLoginAt: dateOrNull(row.last_login_at ?? row.lastLoginAt),
    passwordChangedAt: dateOrNull(row.password_changed_at ?? row.passwordChangedAt),
    createdAt: toMs(row.created_at ?? row.createdAt) ?? 0,
    updatedAt: toMs(row.updated_at ?? row.updatedAt) ?? 0,
  };
}

function rowToSession(row: Record<string, unknown>): AdminSessionRecord {
  return {
    id: String(row.id),
    adminId: String(row.admin_id ?? row.adminId),
    tokenHash: String(row.token_hash ?? row.tokenHash),
    csrfTokenHash: String(row.csrf_token_hash ?? row.csrfTokenHash),
    createdAt: toMs(row.created_at ?? row.createdAt) ?? 0,
    expiresAt: toMs(row.expires_at ?? row.expiresAt) ?? 0,
    lastSeenAt: toMs(row.last_seen_at ?? row.lastSeenAt) ?? 0,
    revokedAt: dateOrNull(row.revoked_at ?? row.revokedAt),
    ip: textOrNull(row.ip),
    userAgent: textOrNull(row.user_agent ?? row.userAgent),
  };
}

function rowToAudit(row: Record<string, unknown>): AdminAuditRecord {
  return {
    id: String(row.id),
    adminId: textOrNull(row.admin_id ?? row.adminId),
    actorUsername: textOrNull(row.actor_username ?? row.actorUsername),
    eventType: String(row.event_type ?? row.eventType),
    targetType: textOrNull(row.target_type ?? row.targetType),
    targetId: textOrNull(row.target_id ?? row.targetId),
    result: row.result as AdminAuditRecord['result'],
    requestId: textOrNull(row.request_id ?? row.requestId),
    ip: textOrNull(row.ip),
    detail: (row.detail as Record<string, unknown>) ?? {},
    createdAt: toMs(row.created_at ?? row.createdAt) ?? 0,
  };
}

/** PostgreSQL 后台只读仓储。所有查询只返回后台需要的公开字段。 */
export class TypeOrmAdminStore implements AdminStore {
  constructor(
    private readonly dataSource: DataSource | null,
    private readonly databaseService?: DatabaseService
  ) {}

  /**
   * 统一取连接入口。运行时经由 DatabaseService 按需取连接，避免连接池重建后
   * 继续使用已销毁的 DataSource；仅测试会直接注入固定 DataSource。
   */
  private async withDataSource<T>(work: (dataSource: DataSource) => Promise<T>, retryRead = false): Promise<T> {
    if (this.databaseService) {
      return this.databaseService.run(work, retryRead);
    }
    if (!this.dataSource) {
      throw new Error('数据源尚未初始化');
    }
    return work(this.dataSource);
  }

  private async rows<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.withDataSource(async dataSource => dataSource.query(sql, params) as Promise<T[]>);
  }

  private async readRows<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.withDataSource(async dataSource => dataSource.query(sql, params) as Promise<T[]>, true);
  }

  async createAdmin(record: AdminUserRecord): Promise<void> {
    await this.rows(
      `INSERT INTO admin_users
        (id, username, password_hash, display_name, role, status, failed_login_attempts,
         locked_until, last_login_at, password_changed_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        record.id,
        record.username,
        record.passwordHash,
        record.displayName,
        record.role,
        record.status,
        record.failedLoginAttempts,
        record.lockedUntil === null ? null : new Date(record.lockedUntil),
        record.lastLoginAt === null ? null : new Date(record.lastLoginAt),
        record.passwordChangedAt === null ? null : new Date(record.passwordChangedAt),
        new Date(record.createdAt),
        new Date(record.updatedAt),
      ]
    );
  }

  async findAdminById(adminId: string): Promise<AdminUserRecord | null> {
    const rows = await this.readRows(`SELECT * FROM admin_users WHERE id = $1`, [adminId]);
    return rows[0] ? rowToAdmin(rows[0]) : null;
  }

  async findAdminByUsername(username: string): Promise<AdminUserRecord | null> {
    const rows = await this.readRows(`SELECT * FROM admin_users WHERE lower(username) = lower($1)`, [
      username,
    ]);
    return rows[0] ? rowToAdmin(rows[0]) : null;
  }

  async listAdmins(): Promise<AdminUserRecord[]> {
    const rows = await this.readRows(`SELECT * FROM admin_users ORDER BY created_at ASC`);
    return rows.map(rowToAdmin);
  }

  async updateAdmin(record: AdminUserRecord): Promise<void> {
    await this.rows(
      `UPDATE admin_users SET
        username = $2, password_hash = $3, display_name = $4, role = $5, status = $6,
        failed_login_attempts = $7, locked_until = $8, last_login_at = $9,
        password_changed_at = $10, updated_at = $11
       WHERE id = $1`,
      [
        record.id,
        record.username,
        record.passwordHash,
        record.displayName,
        record.role,
        record.status,
        record.failedLoginAttempts,
        record.lockedUntil === null ? null : new Date(record.lockedUntil),
        record.lastLoginAt === null ? null : new Date(record.lastLoginAt),
        record.passwordChangedAt === null ? null : new Date(record.passwordChangedAt),
        new Date(record.updatedAt),
      ]
    );
  }

  async countActiveSuperAdmins(excludeAdminId?: string): Promise<number> {
    const rows = await this.rows<{ count: string }>(
      `SELECT count(*)::text AS count FROM admin_users
       WHERE role = 'super_admin' AND status = 'active' AND ($1::uuid IS NULL OR id <> $1::uuid)`,
      [excludeAdminId ?? null]
    );
    return number(rows[0]?.count);
  }

  async createAdminSession(record: AdminSessionRecord): Promise<void> {
    await this.rows(
      `INSERT INTO admin_sessions
        (id, admin_id, token_hash, csrf_token_hash, created_at, expires_at, last_seen_at, revoked_at, ip, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        record.id,
        record.adminId,
        record.tokenHash,
        record.csrfTokenHash,
        new Date(record.createdAt),
        new Date(record.expiresAt),
        new Date(record.lastSeenAt),
        record.revokedAt === null ? null : new Date(record.revokedAt),
        record.ip,
        record.userAgent,
      ]
    );
  }

  async findAdminSessionByTokenHash(tokenHash: string): Promise<AdminSessionRecord | null> {
    const rows = await this.readRows(`SELECT * FROM admin_sessions WHERE token_hash = $1`, [tokenHash]);
    return rows[0] ? rowToSession(rows[0]) : null;
  }

  async touchAdminSession(sessionId: string, at: number): Promise<void> {
    await this.rows(`UPDATE admin_sessions SET last_seen_at = $2 WHERE id = $1`, [
      sessionId,
      new Date(at),
    ]);
  }

  async revokeAdminSession(sessionId: string, at: number): Promise<void> {
    await this.rows(
      `UPDATE admin_sessions SET revoked_at = $2 WHERE id = $1 AND revoked_at IS NULL`,
      [sessionId, new Date(at)]
    );
  }

  async revokeAdminSessions(adminId: string, at: number): Promise<void> {
    await this.rows(
      `UPDATE admin_sessions SET revoked_at = $2 WHERE admin_id = $1 AND revoked_at IS NULL`,
      [adminId, new Date(at)]
    );
  }

  async appendAdminAudit(record: AdminAuditRecord): Promise<void> {
    await this.rows(
      `INSERT INTO admin_audit_logs
        (admin_id, actor_username, event_type, target_type, target_id, result, request_id, ip, detail, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)`,
      [
        record.adminId,
        record.actorUsername,
        record.eventType,
        record.targetType,
        record.targetId,
        record.result,
        record.requestId,
        normaliseIp(record.ip),
        JSON.stringify(record.detail ?? {}),
        new Date(record.createdAt),
      ]
    );
  }

  async findAdminAuditById(id: string): Promise<AdminAuditRecord | null> {
    if (!/^\d+$/.test(id)) return null;
    const rows = await this.readRows(`SELECT * FROM admin_audit_logs WHERE id = $1::bigint`, [id]);
    return rows[0] ? rowToAudit(rows[0]) : null;
  }

  private auditWhere(query: Omit<AdminAuditQuery, 'page' | 'pageSize'>): {
    clause: string;
    params: unknown[];
  } {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (query.adminId) {
      if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(query.adminId)) {
        return { clause: 'WHERE FALSE', params };
      }
      params.push(query.adminId);
      clauses.push(`admin_id = $${params.length}::uuid`);
    }
    if (query.eventType) {
      params.push(query.eventType);
      clauses.push(`event_type = $${params.length}`);
    }
    if (query.result) {
      params.push(query.result);
      clauses.push(`result = $${params.length}`);
    }
    if (query.from !== undefined) {
      params.push(new Date(query.from));
      clauses.push(`created_at >= $${params.length}`);
    }
    if (query.to !== undefined) {
      params.push(new Date(query.to));
      clauses.push(`created_at <= $${params.length}`);
    }
    return { clause: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '', params };
  }

  async listAdminAudit(query: AdminAuditQuery): Promise<PageResult<AdminAuditRecord>> {
    const { clause, params } = this.auditWhere(query);
    const offset = (query.page - 1) * query.pageSize;
    // count 与当页数据必须在同一条语句内完成，否则两次查询之间提交的新记录
    // 会造成 total 与返回条数不一致（验收时出现过 total=21、items=22）。
    // LEFT JOIN 保证越界页仍能返回 total。
    const rows = await this.rows<Record<string, unknown>>(
      `WITH filtered AS (
         SELECT * FROM admin_audit_logs ${clause}
       ),
       total AS (SELECT count(*)::int AS total FROM filtered),
       page AS (
         SELECT * FROM filtered
         ORDER BY created_at DESC, id DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}
       )
       SELECT total.total, page.* FROM total LEFT JOIN page ON TRUE`,
      [...params, query.pageSize, offset]
    );
    const total = number(rows[0]?.total);
    return {
      items: rows.filter(row => row.id !== null && row.id !== undefined).map(rowToAudit),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async listAdminAuditForExport(
    query: Omit<AdminAuditQuery, 'page' | 'pageSize'>,
    limit: number
  ): Promise<AdminAuditRecord[]> {
    const { clause, params } = this.auditWhere(query);
    const rows = await this.readRows(
      `SELECT * FROM admin_audit_logs ${clause}
       ORDER BY created_at ASC, id ASC
       LIMIT $${params.length + 1}`,
      [...params, limit]
    );
    return rows.map(rowToAudit);
  }

  async purgeAdminAuditBefore(cutoff: number): Promise<number> {
    const result: unknown = await this.withDataSource(dataSource =>
      dataSource.query(`DELETE FROM admin_audit_logs WHERE created_at < $1 RETURNING id`, [
        new Date(cutoff),
      ])
    );
    if (Array.isArray(result) && Array.isArray(result[0])) return (result[0] as unknown[]).length;
    return Array.isArray(result) ? result.length : 0;
  }

  async insertGameParticipants(
    gameId: string,
    participants: Array<{ playerId: string; seat: number; nickname: string }>
  ): Promise<void> {
    if (participants.length === 0) return;
    const values: string[] = [];
    const params: unknown[] = [gameId];
    for (const participant of participants) {
      params.push(participant.playerId, participant.seat, participant.nickname);
      values.push(
        `($1, $${params.length - 2}, $${params.length - 1}, $${params.length})`
      );
    }
    await this.rows(
      `INSERT INTO game_participants (game_id, player_id, seat, nickname)
       VALUES ${values.join(', ')}
       ON CONFLICT (game_id, player_id) DO NOTHING`,
      params
    );
  }

  async dashboardTotals(from: number, to: number): Promise<DashboardTotals> {
    const rows = await this.rows<Record<string, unknown>>(
      `SELECT
        (SELECT count(*)::int FROM rooms WHERE created_at >= $1 AND created_at <= $2) AS room_total,
        (SELECT count(*)::int FROM games WHERE created_at >= $1 AND created_at <= $2) AS game_total,
        (SELECT count(*)::int FROM games WHERE created_at >= $1 AND created_at <= $2 AND status = 'finished') AS finished_total,
        (SELECT count(*)::int FROM games WHERE created_at >= $1 AND created_at <= $2 AND status = 'abandoned') AS abandoned_total,
        (SELECT avg(extract(epoch FROM (ended_at - created_at)) * 1000)
           FROM games WHERE created_at >= $1 AND created_at <= $2 AND ended_at IS NOT NULL) AS avg_duration,
        (SELECT count(*)::int FROM rooms WHERE status IN ('playing', 'voting')) AS online_rooms,
        (SELECT count(*)::int FROM rooms WHERE status = 'waiting') AS waiting_rooms`,
      [new Date(from), new Date(to)]
    );
    const row = rows[0] ?? {};
    const finished = number(row.finished_total);
    const abandoned = number(row.abandoned_total);
    const ended = finished + abandoned;
    return {
      roomTotal: number(row.room_total),
      gameTotal: number(row.game_total),
      finishedGameTotal: finished,
      completionRate: ended === 0 ? null : finished / ended,
      averageDurationMs: row.avg_duration === null || row.avg_duration === undefined
        ? null
        : Math.round(number(row.avg_duration)),
      onlineRoomCount: number(row.online_rooms),
      waitingRoomCount: number(row.waiting_rooms),
    };
  }

  async dailyTrend(from: number, to: number, timeZone: string): Promise<DailyTrendPoint[]> {
    const rooms = await this.rows<{ date: string; count: string }>(
      `SELECT to_char(date_trunc('day', created_at AT TIME ZONE $3), 'YYYY-MM-DD') AS date,
              count(*)::text AS count
       FROM rooms WHERE created_at >= $1 AND created_at <= $2
       GROUP BY 1 ORDER BY 1`,
      [new Date(from), new Date(to), timeZone]
    );
    const games = await this.rows<{ date: string; count: string }>(
      `SELECT to_char(date_trunc('day', created_at AT TIME ZONE $3), 'YYYY-MM-DD') AS date,
              count(*)::text AS count
       FROM games WHERE created_at >= $1 AND created_at <= $2
       GROUP BY 1 ORDER BY 1`,
      [new Date(from), new Date(to), timeZone]
    );
    const finished = await this.rows<{ date: string; count: string; avg: string | null }>(
      `SELECT to_char(date_trunc('day', created_at AT TIME ZONE $3), 'YYYY-MM-DD') AS date,
              count(*) FILTER (WHERE status = 'finished')::text AS count,
              avg(extract(epoch FROM (ended_at - created_at)) * 1000)
                FILTER (WHERE status IN ('finished', 'abandoned')) AS avg
       FROM games WHERE created_at >= $1 AND created_at <= $2
       GROUP BY 1 ORDER BY 1`,
      [new Date(from), new Date(to), timeZone]
    );
    const closed = await this.rows<{ date: string; count: string }>(
      `SELECT to_char(date_trunc('day', created_at AT TIME ZONE $3), 'YYYY-MM-DD') AS date,
              count(*)::text AS count
       FROM games WHERE created_at >= $1 AND created_at <= $2 AND status IN ('finished', 'abandoned')
       GROUP BY 1 ORDER BY 1`,
      [new Date(from), new Date(to), timeZone]
    );
    return mergeTrend(from, to, timeZone, rooms, games, finished, closed);
  }

  async roomSizeDistribution(from: number, to: number): Promise<CountBucket[]> {
    const rows = await this.rows<{ key: string; count: string }>(
      `SELECT COALESCE(jsonb_array_length(snapshot->'state'->'players'), 0)::text AS key,
              count(*)::text AS count
       FROM rooms WHERE created_at >= $1 AND created_at <= $2
       GROUP BY 1 ORDER BY 1`,
      [new Date(from), new Date(to)]
    );
    return rows.map(row => ({ key: row.key, count: number(row.count) }));
  }

  async gameStatusDistribution(from: number, to: number): Promise<CountBucket[]> {
    const rows = await this.rows<{ key: string; count: string }>(
      `SELECT status AS key, count(*)::text AS count
       FROM games WHERE created_at >= $1 AND created_at <= $2
       GROUP BY 1 ORDER BY 1`,
      [new Date(from), new Date(to)]
    );
    return rows.map(row => ({ key: row.key, count: number(row.count) }));
  }

  async listPlayers(query: PlayerListQuery): Promise<PageResult<PlayerSummary>> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (query.keyword) {
      params.push(`%${query.keyword}%`);
      const index = params.length;
      clauses.push(`(
        g.id::text ILIKE $${index}
        OR EXISTS (
          SELECT 1 FROM rooms r
          CROSS JOIN LATERAL jsonb_array_elements(r.snapshot->'state'->'players') p
          WHERE p->>'playerId' = g.id::text AND p->>'nickname' ILIKE $${index}
        )
      )`);
    }
    if (query.from !== undefined) {
      params.push(new Date(query.from));
      clauses.push(`g.created_at >= $${params.length}`);
    }
    if (query.to !== undefined) {
      params.push(new Date(query.to));
      clauses.push(`g.created_at <= $${params.length}`);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const countRows = await this.rows<{ count: string }>(
      `SELECT count(*)::text AS count FROM guests g ${where}`,
      params
    );
    const offset = (query.page - 1) * query.pageSize;
    const rows = await this.rows<Record<string, unknown>>(
      `SELECT g.id, g.status, g.created_at, g.last_seen_at,
              n.nickname,
              COALESCE(rc.cnt, 0)::int AS room_count,
              COALESCE(gc.cnt, 0)::int AS game_count
       FROM guests g
       LEFT JOIN LATERAL (
         SELECT p->>'nickname' AS nickname
         FROM rooms r
         CROSS JOIN LATERAL jsonb_array_elements(r.snapshot->'state'->'players') p
         WHERE p->>'playerId' = g.id::text
         ORDER BY r.updated_at DESC
         LIMIT 1
       ) n ON true
       LEFT JOIN LATERAL (
         SELECT count(DISTINCT r.id) AS cnt
         FROM rooms r
         CROSS JOIN LATERAL jsonb_array_elements(r.snapshot->'state'->'players') p
         WHERE p->>'playerId' = g.id::text
       ) rc ON true
       LEFT JOIN LATERAL (
         SELECT count(*) AS cnt FROM game_participants gp WHERE gp.player_id = g.id
       ) gc ON true
       ${where}
       ORDER BY g.last_seen_at DESC, g.id ASC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, query.pageSize, offset]
    );
    return {
      items: rows.map(row => ({
        playerId: String(row.id),
        nickname: (row.nickname as string | null) ?? null,
        nicknameSource: row.nickname ? 'room' : null,
        status: row.status as PlayerSummary['status'],
        createdAt: toMs(row.created_at) ?? 0,
        lastSeenAt: toMs(row.last_seen_at) ?? 0,
        roomCount: number(row.room_count),
        gameCount: number(row.game_count),
      })),
      total: number(countRows[0]?.count),
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async getPlayerDetail(playerId: string, limit: number): Promise<PlayerDetail | null> {
    const summaryRows = await this.rows<Record<string, unknown>>(
      `SELECT g.id, g.status, g.created_at, g.last_seen_at,
              n.nickname,
              COALESCE(rc.cnt, 0)::int AS room_count,
              COALESCE(gc.cnt, 0)::int AS game_count
       FROM guests g
       LEFT JOIN LATERAL (
         SELECT p->>'nickname' AS nickname FROM rooms r
         CROSS JOIN LATERAL jsonb_array_elements(r.snapshot->'state'->'players') p
         WHERE p->>'playerId' = g.id::text
         ORDER BY r.updated_at DESC LIMIT 1
       ) n ON true
       LEFT JOIN LATERAL (
         SELECT count(DISTINCT r.id) AS cnt FROM rooms r
         CROSS JOIN LATERAL jsonb_array_elements(r.snapshot->'state'->'players') p
         WHERE p->>'playerId' = g.id::text
       ) rc ON true
       LEFT JOIN LATERAL (
         SELECT count(*) AS cnt FROM game_participants gp WHERE gp.player_id = g.id
       ) gc ON true
       WHERE g.id = $1`,
      [playerId]
    );
    const summary = summaryRows[0];
    if (!summary) return null;

    const sessions = await this.rows<Record<string, unknown>>(
      `SELECT created_at, expires_at, last_seen_at, revoked_at
       FROM guest_sessions WHERE guest_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [playerId, limit]
    );
    const rooms = await this.rows<Record<string, unknown>>(
      `SELECT r.id, r.code, r.status, r.created_at,
              (p->>'seat')::int AS seat,
              p->>'nickname' AS nickname,
              COALESCE((p->>'joinedAt')::bigint, 0) AS joined_at
       FROM rooms r
       CROSS JOIN LATERAL jsonb_array_elements(r.snapshot->'state'->'players') p
       WHERE p->>'playerId' = $1
       ORDER BY r.updated_at DESC LIMIT $2`,
      [playerId, limit]
    );
    const games = await this.rows<Record<string, unknown>>(
      `SELECT g.id, g.room_id, r.code, g.game_no, g.status, g.created_at, g.ended_at,
              gp.seat, gp.nickname,
              (g.winner_player_id = $1) AS winner
       FROM game_participants gp
       JOIN games g ON g.id = gp.game_id
       JOIN rooms r ON r.id = g.room_id
       WHERE gp.player_id = $1
       ORDER BY g.created_at DESC LIMIT $2`,
      [playerId, limit]
    );
    const now = Date.now();
    return {
      playerId: String(summary.id),
      nickname: (summary.nickname as string | null) ?? null,
      nicknameSource: summary.nickname ? 'room' : null,
      status: summary.status as PlayerSummary['status'],
      createdAt: toMs(summary.created_at) ?? 0,
      lastSeenAt: toMs(summary.last_seen_at) ?? 0,
      roomCount: number(summary.room_count),
      gameCount: number(summary.game_count),
      sessions: sessions.map(row => ({
        createdAt: toMs(row.created_at) ?? 0,
        expiresAt: toMs(row.expires_at) ?? 0,
        lastSeenAt: toMs(row.last_seen_at) ?? 0,
        revokedAt: dateOrNull(row.revoked_at),
        expired: (toMs(row.expires_at) ?? 0) <= now,
      })),
      rooms: rooms.map(row => ({
        roomId: String(row.id),
        code: String(row.code),
        status: String(row.status),
        seat: number(row.seat),
        nickname: String(row.nickname ?? ''),
        joinedAt: number(row.joined_at),
        roomCreatedAt: toMs(row.created_at) ?? 0,
      })),
      games: games.map(row => ({
        gameId: String(row.id),
        roomId: String(row.room_id),
        roomCode: String(row.code),
        gameNo: number(row.game_no),
        status: String(row.status),
        seat: number(row.seat),
        nickname: String(row.nickname ?? ''),
        winner: row.winner === true,
        endedAt: dateOrNull(row.ended_at),
        createdAt: toMs(row.created_at) ?? 0,
      })),
    };
  }

  async listRooms(query: {
    page: number;
    pageSize: number;
    code?: string;
    status?: string;
    from?: number;
    to?: number;
  }): Promise<PageResult<RoomSummary>> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (query.code) {
      params.push(query.code.toUpperCase());
      clauses.push(`r.code = $${params.length}`);
    }
    if (query.status === 'active_game') {
      clauses.push("r.status IN ('playing', 'voting')");
    } else if (query.status) {
      params.push(query.status);
      clauses.push(`r.status = $${params.length}`);
    }
    if (query.from !== undefined) {
      params.push(new Date(query.from));
      clauses.push(`r.created_at >= $${params.length}`);
    }
    if (query.to !== undefined) {
      params.push(new Date(query.to));
      clauses.push(`r.created_at <= $${params.length}`);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const countRows = await this.rows<{ count: string }>(
      `SELECT count(*)::text AS count FROM rooms r ${where}`,
      params
    );
    const offset = (query.page - 1) * query.pageSize;
    const rows = await this.rows<Record<string, unknown>>(
      `SELECT r.*,
              COALESCE(jsonb_array_length(r.snapshot->'state'->'players'), 0)::int AS player_count,
              (SELECT p->>'nickname' FROM jsonb_array_elements(r.snapshot->'state'->'players') p
               WHERE p->>'playerId' = r.host_player_id::text LIMIT 1) AS host_nickname
       FROM rooms r ${where}
       ORDER BY r.created_at DESC, r.id ASC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, query.pageSize, offset]
    );
    return {
      items: rows.map(rowToRoomSummary),
      total: number(countRows[0]?.count),
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async getRoomDetail(roomId: string): Promise<RoomDetail | null> {
    const rows = await this.rows<Record<string, unknown>>(
      `SELECT r.*,
              COALESCE(jsonb_array_length(r.snapshot->'state'->'players'), 0)::int AS player_count,
              (SELECT p->>'nickname' FROM jsonb_array_elements(r.snapshot->'state'->'players') p
               WHERE p->>'playerId' = r.host_player_id::text LIMIT 1) AS host_nickname
       FROM rooms r WHERE r.id = $1`,
      [roomId]
    );
    const row = rows[0];
    if (!row) return null;
    const games = await this.listGamesByRoom(roomId);
    const state = parseSnapshotState(row.snapshot);
    return {
      ...rowToRoomSummary(row),
      members: parseRoomMembers(row.snapshot),
      vote: parseRoomVote(row.snapshot),
      lastVote: state.lastVote ?? null,
      lastGame: state.lastGame ?? null,
      recoveryError: (row.recovery_error as string | null) ?? null,
      games,
    };
  }

  private async listGamesByRoom(roomId: string): Promise<GameSummary[]> {
    const rows = await this.rows<Record<string, unknown>>(
      `SELECT g.*, r.code,
              (SELECT count(*)::int FROM game_participants gp WHERE gp.game_id = g.id) AS participant_count,
              (SELECT gp.nickname FROM game_participants gp
               WHERE gp.game_id = g.id AND gp.player_id = g.winner_player_id LIMIT 1) AS winner_nickname
       FROM games g JOIN rooms r ON r.id = g.room_id
       WHERE g.room_id = $1 ORDER BY g.game_no DESC`,
      [roomId]
    );
    return rows.map(rowToGameSummary);
  }

  async listGames(query: {
    page: number;
    pageSize: number;
    gameId?: string;
    roomCode?: string;
    status?: string;
    winnerPlayerId?: string;
    from?: number;
    to?: number;
  }): Promise<PageResult<GameSummary>> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (query.gameId) {
      params.push(`%${query.gameId}%`);
      clauses.push(`g.id::text ILIKE $${params.length}`);
    }
    if (query.roomCode) {
      params.push(query.roomCode.toUpperCase());
      clauses.push(`r.code = $${params.length}`);
    }
    if (query.status) {
      params.push(query.status);
      clauses.push(`g.status = $${params.length}`);
    }
    if (query.winnerPlayerId) {
      params.push(query.winnerPlayerId);
      clauses.push(`g.winner_player_id = $${params.length}::uuid`);
    }
    if (query.from !== undefined) {
      params.push(new Date(query.from));
      clauses.push(`g.created_at >= $${params.length}`);
    }
    if (query.to !== undefined) {
      params.push(new Date(query.to));
      clauses.push(`g.created_at <= $${params.length}`);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const countRows = await this.rows<{ count: string }>(
      `SELECT count(*)::text AS count FROM games g JOIN rooms r ON r.id = g.room_id ${where}`,
      params
    );
    const offset = (query.page - 1) * query.pageSize;
    const rows = await this.rows<Record<string, unknown>>(
      `SELECT g.*, r.code,
              (SELECT count(*)::int FROM game_participants gp WHERE gp.game_id = g.id) AS participant_count,
              (SELECT gp.nickname FROM game_participants gp
               WHERE gp.game_id = g.id AND gp.player_id = g.winner_player_id LIMIT 1) AS winner_nickname
       FROM games g JOIN rooms r ON r.id = g.room_id
       ${where}
       ORDER BY g.created_at DESC, g.id ASC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, query.pageSize, offset]
    );
    return {
      items: rows.map(rowToGameSummary),
      total: number(countRows[0]?.count),
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async getGameDetail(gameId: string): Promise<GameDetail | null> {
    const rows = await this.rows<Record<string, unknown>>(
      `SELECT g.*, r.code,
              (SELECT count(*)::int FROM game_participants gp WHERE gp.game_id = g.id) AS participant_count,
              (SELECT gp.nickname FROM game_participants gp
               WHERE gp.game_id = g.id AND gp.player_id = g.winner_player_id LIMIT 1) AS winner_nickname
       FROM games g JOIN rooms r ON r.id = g.room_id WHERE g.id = $1`,
      [gameId]
    );
    const row = rows[0];
    if (!row) return null;
    const participants = await this.rows<Record<string, unknown>>(
      `SELECT player_id, seat, nickname FROM game_participants WHERE game_id = $1 ORDER BY seat ASC`,
      [gameId]
    );
    const actionStats = await this.rows<Record<string, unknown>>(
      `SELECT action_type, count(*)::int AS count, max(state_version)::bigint AS last_version
       FROM game_actions WHERE game_id = $1 GROUP BY action_type ORDER BY action_type ASC`,
      [gameId]
    );
    return {
      ...rowToGameSummary(row),
      participants: participants.map(item => ({
        playerId: String(item.player_id),
        seat: number(item.seat),
        nickname: String(item.nickname ?? ''),
      })),
      resultSummary: row.result_summary ?? null,
      publicEvents: row.public_events ?? [],
      actionStats: actionStats.map(item => ({
        actionType: String(item.action_type),
        count: number(item.count),
        lastStateVersion: number(item.last_version),
      })),
      winnerDisqualified: row.winner_disqualified === true,
      winnerDisqualifiedReason: (row.winner_disqualified_reason as string | null) ?? null,
    };
  }

  async recentRooms(limit: number): Promise<RoomSummary[]> {
    const rows = await this.rows<Record<string, unknown>>(
      `SELECT r.*,
              COALESCE(jsonb_array_length(r.snapshot->'state'->'players'), 0)::int AS player_count,
              (SELECT p->>'nickname' FROM jsonb_array_elements(r.snapshot->'state'->'players') p
               WHERE p->>'playerId' = r.host_player_id::text LIMIT 1) AS host_nickname
       FROM rooms r ORDER BY r.created_at DESC LIMIT $1`,
      [limit]
    );
    return rows.map(rowToRoomSummary);
  }

  async recentGames(limit: number): Promise<GameSummary[]> {
    const rows = await this.rows<Record<string, unknown>>(
      `SELECT g.*, r.code,
              (SELECT count(*)::int FROM game_participants gp WHERE gp.game_id = g.id) AS participant_count,
              (SELECT gp.nickname FROM game_participants gp
               WHERE gp.game_id = g.id AND gp.player_id = g.winner_player_id LIMIT 1) AS winner_nickname
       FROM games g JOIN rooms r ON r.id = g.room_id
       ORDER BY g.created_at DESC LIMIT $1`,
      [limit]
    );
    return rows.map(rowToGameSummary);
  }
}

function rowToRoomSummary(row: Record<string, unknown>): RoomSummary {
  return {
    roomId: String(row.id),
    code: String(row.code),
    status: String(row.status),
    hostPlayerId: (row.host_player_id as string | null) ?? null,
    hostNickname: (row.host_nickname as string | null) ?? null,
    playerCount: number(row.player_count),
    targetPlayerCount: number(row.target_player_count),
    createdAt: toMs(row.created_at) ?? 0,
    updatedAt: toMs(row.updated_at) ?? 0,
    finishedAt: dateOrNull(row.finished_at),
    dissolvedAt: dateOrNull(row.dissolved_at),
    closedAt: dateOrNull(row.closed_at),
  };
}

function rowToGameSummary(row: Record<string, unknown>): GameSummary {
  const createdAt = toMs(row.created_at) ?? 0;
  const endedAt = dateOrNull(row.ended_at);
  return {
    gameId: String(row.id),
    roomId: String(row.room_id),
    roomCode: String(row.code ?? ''),
    gameNo: number(row.game_no),
    status: row.status as GameSummary['status'],
    startPlayerId: (row.start_player_id as string | null) ?? null,
    winnerPlayerId: (row.winner_player_id as string | null) ?? null,
    winnerNickname: (row.winner_nickname as string | null) ?? null,
    participantCount: number(row.participant_count),
    createdAt,
    endedAt,
    durationMs: endedAt === null ? null : Math.max(0, endedAt - createdAt),
  };
}

/**
 * 按天合并多组聚合结果，补齐缺失日期。
 * 时间分桶由 PostgreSQL 按指定时区完成，这里只负责对齐与计算比率。
 */
function mergeTrend(
  from: number,
  to: number,
  timeZone: string,
  rooms: Array<{ date: string; count: string }>,
  games: Array<{ date: string; count: string }>,
  finished: Array<{ date: string; count: string; avg: string | null }>,
  closed: Array<{ date: string; count: string }>
): DailyTrendPoint[] {
  const roomMap = new Map(rooms.map(item => [item.date, number(item.count)]));
  const gameMap = new Map(games.map(item => [item.date, number(item.count)]));
  const finishedMap = new Map(finished.map(item => [item.date, number(item.count)]));
  const closedMap = new Map(closed.map(item => [item.date, number(item.count)]));
  const avgMap = new Map(finished.map(item => [item.date, item.avg]));
  const days = enumerateDays(from, to, timeZone);
  return days.map(date => {
    const done = finishedMap.get(date) ?? 0;
    const ended = closedMap.get(date) ?? 0;
    const avg = avgMap.get(date);
    return {
      date,
      roomsCreated: roomMap.get(date) ?? 0,
      gamesStarted: gameMap.get(date) ?? 0,
      gamesFinished: done,
      gamesAbandoned: ended - done,
      completionRate: ended === 0 ? null : done / ended,
      averageDurationMs: avg === null || avg === undefined ? null : Math.round(number(avg)),
    };
  });
}
