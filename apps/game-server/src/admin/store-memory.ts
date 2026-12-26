import type { MemoryStore, StoredParticipant } from '../persistence/memory-store';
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
import { parseRoomMembers, parseRoomVote, parseSnapshotState } from './room-view';
import { enumerateDays, formatDay } from './time';

function clone<T>(value: T): T {
  return structuredClone(value);
}

function paginate<T>(items: T[], page: number, pageSize: number): PageResult<T> {
  const offset = (page - 1) * pageSize;
  return {
    items: items.slice(offset, offset + pageSize),
    total: items.length,
    page,
    pageSize,
  };
}

/**
 * 内存后台仓储：与 MemoryStore 共享房间、对局、游客与参与者数据，
 * 供本地无数据库模式与自动化测试使用，不用于生产。
 */
export class MemoryAdminStore implements AdminStore {
  private readonly admins = new Map<string, AdminUserRecord>();

  private readonly sessions = new Map<string, AdminSessionRecord>();

  private readonly audits: AdminAuditRecord[] = [];

  private auditSequence = 1;

  constructor(
    private readonly store: MemoryStore,
    private readonly clock: () => number = Date.now
  ) {}

  async createAdmin(record: AdminUserRecord): Promise<void> {
    if (await this.findAdminByUsername(record.username)) {
      throw new Error('管理员账号已存在');
    }
    this.admins.set(record.id, clone(record));
  }

  async findAdminById(adminId: string): Promise<AdminUserRecord | null> {
    const record = this.admins.get(adminId);
    return record ? clone(record) : null;
  }

  async findAdminByUsername(username: string): Promise<AdminUserRecord | null> {
    const record = [...this.admins.values()].find(
      item => item.username.toLowerCase() === username.toLowerCase()
    );
    return record ? clone(record) : null;
  }

  async listAdmins(): Promise<AdminUserRecord[]> {
    return [...this.admins.values()]
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(clone);
  }

  async updateAdmin(record: AdminUserRecord): Promise<void> {
    this.admins.set(record.id, clone(record));
  }

  async countActiveSuperAdmins(excludeAdminId?: string): Promise<number> {
    return [...this.admins.values()].filter(
      item =>
        item.role === 'super_admin'
        && item.status === 'active'
        && item.id !== excludeAdminId
    ).length;
  }

  async createAdminSession(record: AdminSessionRecord): Promise<void> {
    this.sessions.set(record.id, clone(record));
  }

  async findAdminSessionByTokenHash(tokenHash: string): Promise<AdminSessionRecord | null> {
    const record = [...this.sessions.values()].find(item => item.tokenHash === tokenHash);
    return record ? clone(record) : null;
  }

  async touchAdminSession(sessionId: string, at: number): Promise<void> {
    const record = this.sessions.get(sessionId);
    if (record) record.lastSeenAt = at;
  }

  async revokeAdminSession(sessionId: string, at: number): Promise<void> {
    const record = this.sessions.get(sessionId);
    if (record) record.revokedAt = at;
  }

  async revokeAdminSessions(adminId: string, at: number): Promise<void> {
    for (const record of this.sessions.values()) {
      if (record.adminId === adminId && record.revokedAt === null) record.revokedAt = at;
    }
  }

  async appendAdminAudit(record: AdminAuditRecord): Promise<void> {
    this.audits.push({ ...clone(record), id: String(this.auditSequence) });
    this.auditSequence += 1;
  }

  async findAdminAuditById(id: string): Promise<AdminAuditRecord | null> {
    const record = this.audits.find(item => item.id === id);
    return record ? clone(record) : null;
  }

  private matchesAudit(record: AdminAuditRecord, query: Omit<AdminAuditQuery, 'page' | 'pageSize'>): boolean {
    if (query.adminId && record.adminId !== query.adminId) return false;
    if (query.eventType && record.eventType !== query.eventType) return false;
    if (query.result && record.result !== query.result) return false;
    if (query.from !== undefined && record.createdAt < query.from) return false;
    if (query.to !== undefined && record.createdAt > query.to) return false;
    return true;
  }

  async listAdminAudit(query: AdminAuditQuery): Promise<PageResult<AdminAuditRecord>> {
    const items = this.audits
      .filter(record => this.matchesAudit(record, query))
      .sort((a, b) => b.createdAt - a.createdAt || Number(b.id) - Number(a.id))
      .map(clone);
    return paginate(items, query.page, query.pageSize);
  }

  async listAdminAuditForExport(
    query: Omit<AdminAuditQuery, 'page' | 'pageSize'>,
    limit: number
  ): Promise<AdminAuditRecord[]> {
    return this.audits
      .filter(record => this.matchesAudit(record, query))
      .sort((a, b) => a.createdAt - b.createdAt || Number(a.id) - Number(b.id))
      .slice(0, limit)
      .map(clone);
  }

  async purgeAdminAuditBefore(cutoff: number): Promise<number> {
    const removed = this.audits.filter(record => record.createdAt < cutoff);
    for (const record of removed) {
      const index = this.audits.indexOf(record);
      if (index >= 0) this.audits.splice(index, 1);
    }
    return removed.length;
  }

  async insertGameParticipants(
    gameId: string,
    participants: Array<{ playerId: string; seat: number; nickname: string }>
  ): Promise<void> {
    const existing = this.store.participants.get(gameId) ?? [];
    const byPlayer = new Map(existing.map(item => [item.playerId, item]));
    for (const participant of participants) {
      if (byPlayer.has(participant.playerId)) continue;
      const stored: StoredParticipant = {
        gameId,
        playerId: participant.playerId,
        seat: participant.seat,
        nickname: participant.nickname,
        createdAt: Date.now(),
      };
      byPlayer.set(participant.playerId, stored);
    }
    this.store.participants.set(gameId, [...byPlayer.values()]);
  }

  private participantsOf(gameId: string): StoredParticipant[] {
    return [...(this.store.participants.get(gameId) ?? [])].sort((a, b) => a.seat - b.seat);
  }

  private roomNickname(playerId: string): string | null {
    const rooms = [...this.store.rooms.values()]
      .filter(room => parseRoomMembers(room.snapshot).some(member => member.playerId === playerId))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    for (const room of rooms) {
      const member = parseRoomMembers(room.snapshot).find(item => item.playerId === playerId);
      if (member && member.nickname) return member.nickname;
    }
    return null;
  }

  private roomCount(playerId: string): number {
    return [...this.store.rooms.values()].filter(room =>
      parseRoomMembers(room.snapshot).some(member => member.playerId === playerId)
    ).length;
  }

  private gameCount(playerId: string): number {
    let count = 0;
    for (const participants of this.store.participants.values()) {
      if (participants.some(item => item.playerId === playerId)) count += 1;
    }
    return count;
  }

  private playerSummary(playerId: string): PlayerSummary | null {
    const record = this.store.guests.get(playerId);
    if (!record) return null;
    const nickname = this.roomNickname(playerId);
    const sessionTimes = [...this.store.sessions.values()]
      .filter(item => item.guestId === playerId)
      .map(item => item.lastSeenAt);
    return {
      playerId,
      nickname,
      nicknameSource: nickname ? 'room' : null,
      status: record.status,
      createdAt: record.createdAt,
      lastSeenAt: Math.max(record.createdAt, ...sessionTimes, 0),
      roomCount: this.roomCount(playerId),
      gameCount: this.gameCount(playerId),
    };
  }

  async dashboardTotals(from: number, to: number): Promise<DashboardTotals> {
    const rooms = [...this.store.rooms.values()].filter(
      room => room.createdAt >= from && room.createdAt <= to
    );
    const games = [...this.store.games.values()].filter(
      game => game.createdAt >= from && game.createdAt <= to
    );
    const finished = games.filter(game => game.status === 'finished').length;
    const abandoned = games.filter(game => game.status === 'abandoned').length;
    const durations = games
      .filter(game => game.endedAt !== null)
      .map(game => (game.endedAt as number) - game.createdAt)
      .filter(value => value >= 0);
    const ended = finished + abandoned;
    return {
      roomTotal: rooms.length,
      gameTotal: games.length,
      finishedGameTotal: finished,
      completionRate: ended === 0 ? null : finished / ended,
      averageDurationMs:
        durations.length === 0
          ? null
          : Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length),
      onlineRoomCount: [...this.store.rooms.values()].filter(room =>
        room.status === 'playing' || room.status === 'voting'
      ).length,
      waitingRoomCount: [...this.store.rooms.values()].filter(room => room.status === 'waiting').length,
    };
  }

  async dailyTrend(from: number, to: number, timeZone: string): Promise<DailyTrendPoint[]> {
    const roomsPerDay = new Map<string, number>();
    const gamesPerDay = new Map<string, number>();
    const finishedPerDay = new Map<string, number>();
    const closedPerDay = new Map<string, number>();
    const durationsPerDay = new Map<string, number[]>();
    for (const room of this.store.rooms.values()) {
      if (room.createdAt < from || room.createdAt > to) continue;
      const day = formatDay(room.createdAt, timeZone);
      roomsPerDay.set(day, (roomsPerDay.get(day) ?? 0) + 1);
    }
    for (const game of this.store.games.values()) {
      if (game.createdAt < from || game.createdAt > to) continue;
      const day = formatDay(game.createdAt, timeZone);
      gamesPerDay.set(day, (gamesPerDay.get(day) ?? 0) + 1);
      if (game.endedAt !== null) {
        closedPerDay.set(day, (closedPerDay.get(day) ?? 0) + 1);
        const list = durationsPerDay.get(day) ?? [];
        list.push(Math.max(0, game.endedAt - game.createdAt));
        durationsPerDay.set(day, list);
        if (game.status === 'finished') {
          finishedPerDay.set(day, (finishedPerDay.get(day) ?? 0) + 1);
        }
      }
    }
    return enumerateDays(from, to, timeZone).map(date => {
      const done = finishedPerDay.get(date) ?? 0;
      const ended = closedPerDay.get(date) ?? 0;
      const durations = durationsPerDay.get(date) ?? [];
      return {
        date,
        roomsCreated: roomsPerDay.get(date) ?? 0,
        gamesStarted: gamesPerDay.get(date) ?? 0,
        gamesFinished: done,
        gamesAbandoned: ended - done,
        completionRate: ended === 0 ? null : done / ended,
        averageDurationMs:
          durations.length === 0
            ? null
            : Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length),
      };
    });
  }

  async roomSizeDistribution(from: number, to: number): Promise<CountBucket[]> {
    const buckets = new Map<string, number>();
    for (const room of this.store.rooms.values()) {
      if (room.createdAt < from || room.createdAt > to) continue;
      const key = String(parseRoomMembers(room.snapshot).length);
      buckets.set(key, (buckets.get(key) ?? 0) + 1);
    }
    return [...buckets.entries()]
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([key, count]) => ({ key, count }));
  }

  async gameStatusDistribution(from: number, to: number): Promise<CountBucket[]> {
    const buckets = new Map<string, number>();
    for (const game of this.store.games.values()) {
      if (game.createdAt < from || game.createdAt > to) continue;
      buckets.set(game.status, (buckets.get(game.status) ?? 0) + 1);
    }
    return [...buckets.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([key, count]) => ({ key, count }));
  }

  async listPlayers(query: PlayerListQuery): Promise<PageResult<PlayerSummary>> {
    const all = [...this.store.guests.values()]
      .map(guest => this.playerSummary(guest.id))
      .filter((item): item is PlayerSummary => item !== null)
      .filter(item => {
        if (query.from !== undefined && item.createdAt < query.from) return false;
        if (query.to !== undefined && item.createdAt > query.to) return false;
        if (!query.keyword) return true;
        const keyword = query.keyword.toLowerCase();
        return (
          item.playerId.toLowerCase().includes(keyword)
          || (item.nickname ?? '').toLowerCase().includes(keyword)
        );
      })
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt || a.playerId.localeCompare(b.playerId));
    return paginate(all, query.page, query.pageSize);
  }

  async getPlayerDetail(playerId: string, limit: number): Promise<PlayerDetail | null> {
    const guest = this.store.guests.get(playerId);
    if (!guest) return null;
    const summary = this.playerSummary(playerId);
    if (!summary) return null;
    const now = this.clock();
    const sessions = [...this.store.sessions.values()]
      .filter(item => item.guestId === playerId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map(item => ({
        createdAt: item.createdAt,
        expiresAt: item.expiresAt,
        lastSeenAt: item.lastSeenAt,
        revokedAt: item.revokedAt,
        expired: item.expiresAt <= now,
      }));
    const rooms = [...this.store.rooms.values()]
      .map(room => {
        const member = parseRoomMembers(room.snapshot).find(item => item.playerId === playerId);
        return member
          ? {
              roomId: room.id,
              code: room.code,
              status: room.status,
              seat: member.seat,
              nickname: member.nickname,
              joinedAt: member.joinedAt,
              roomCreatedAt: room.createdAt,
            }
          : null;
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => b.roomCreatedAt - a.roomCreatedAt)
      .slice(0, limit);
    const games = [];
    for (const participants of this.store.participants.values()) {
      const participant = participants.find(item => item.playerId === playerId);
      if (!participant) continue;
      const game = this.store.games.get(participant.gameId);
      if (!game) continue;
      const room = this.store.rooms.get(game.roomId);
      games.push({
        gameId: game.id,
        roomId: game.roomId,
        roomCode: room?.code ?? '',
        gameNo: game.gameNo,
        status: game.status,
        seat: participant.seat,
        nickname: participant.nickname,
        winner: game.winnerPlayerId === playerId,
        endedAt: game.endedAt,
        createdAt: game.createdAt,
      });
    }
    games.sort((a, b) => b.createdAt - a.createdAt);
    return {
      ...summary,
      sessions,
      rooms,
      games: games.slice(0, limit),
    };
  }

  private roomSummary(roomId: string): RoomSummary | null {
    const room = this.store.rooms.get(roomId);
    if (!room) return null;
    const members = parseRoomMembers(room.snapshot);
    const host = members.find(member => member.playerId === room.hostPlayerId);
    return {
      roomId: room.id,
      code: room.code,
      status: room.status,
      hostPlayerId: room.hostPlayerId,
      hostNickname: host?.nickname ?? null,
      playerCount: members.length,
      targetPlayerCount: room.targetPlayerCount,
      createdAt: room.createdAt,
      updatedAt: room.updatedAt,
      finishedAt: room.finishedAt,
      dissolvedAt: room.dissolvedAt,
      closedAt: room.closedAt,
    };
  }

  private gameSummary(gameId: string): GameSummary | null {
    const game = this.store.games.get(gameId);
    if (!game) return null;
    const room = this.store.rooms.get(game.roomId);
    const participants = this.participantsOf(game.id);
    const winner = participants.find(item => item.playerId === game.winnerPlayerId);
    return {
      gameId: game.id,
      roomId: game.roomId,
      roomCode: room?.code ?? '',
      gameNo: game.gameNo,
      status: game.status,
      startPlayerId: game.startPlayerId,
      winnerPlayerId: game.winnerPlayerId,
      winnerNickname: winner?.nickname ?? null,
      participantCount: participants.length,
      createdAt: game.createdAt,
      endedAt: game.endedAt,
      durationMs: game.endedAt === null ? null : Math.max(0, game.endedAt - game.createdAt),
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
    const items = [...this.store.rooms.values()]
      .filter(room => {
        if (query.code && room.code !== query.code.toUpperCase()) return false;
        if (query.status && (query.status === 'active_game' ? !['playing', 'voting'].includes(room.status) : room.status !== query.status)) return false;
        if (query.from !== undefined && room.createdAt < query.from) return false;
        if (query.to !== undefined && room.createdAt > query.to) return false;
        return true;
      })
      .map(room => this.roomSummary(room.id))
      .filter((item): item is RoomSummary => item !== null)
      .sort((a, b) => b.createdAt - a.createdAt || a.roomId.localeCompare(b.roomId));
    return paginate(items, query.page, query.pageSize);
  }

  async getRoomDetail(roomId: string): Promise<RoomDetail | null> {
    const summary = this.roomSummary(roomId);
    const room = this.store.rooms.get(roomId);
    if (!summary || !room) return null;
    const state = parseSnapshotState(room.snapshot);
    const games = [...this.store.games.values()]
      .filter(game => game.roomId === roomId)
      .sort((a, b) => b.gameNo - a.gameNo)
      .map(game => this.gameSummary(game.id))
      .filter((item): item is GameSummary => item !== null);
    return {
      ...summary,
      members: parseRoomMembers(room.snapshot),
      vote: parseRoomVote(room.snapshot),
      lastVote: state.lastVote ?? null,
      lastGame: state.lastGame ?? null,
      recoveryError: room.recoveryError,
      games,
    };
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
    const items = [...this.store.games.values()]
      .filter(game => {
        if (query.gameId && !game.id.includes(query.gameId)) return false;
        const room = this.store.rooms.get(game.roomId);
        if (query.roomCode && room?.code !== query.roomCode.toUpperCase()) return false;
        if (query.status && game.status !== query.status) return false;
        if (query.winnerPlayerId && game.winnerPlayerId !== query.winnerPlayerId) return false;
        if (query.from !== undefined && game.createdAt < query.from) return false;
        if (query.to !== undefined && game.createdAt > query.to) return false;
        return true;
      })
      .map(game => this.gameSummary(game.id))
      .filter((item): item is GameSummary => item !== null)
      .sort((a, b) => b.createdAt - a.createdAt || a.gameId.localeCompare(b.gameId));
    return paginate(items, query.page, query.pageSize);
  }

  async getGameDetail(gameId: string): Promise<GameDetail | null> {
    const summary = this.gameSummary(gameId);
    const game = this.store.games.get(gameId);
    if (!summary || !game) return null;
    const stats = new Map<string, { count: number; lastStateVersion: number }>();
    for (const action of this.store.actions.values()) {
      if (action.gameId !== gameId) continue;
      const current = stats.get(action.actionType) ?? { count: 0, lastStateVersion: 0 };
      current.count += 1;
      current.lastStateVersion = Math.max(current.lastStateVersion, action.stateVersion);
      stats.set(action.actionType, current);
    }
    return {
      ...summary,
      participants: this.participantsOf(gameId).map(item => ({
        playerId: item.playerId,
        seat: item.seat,
        nickname: item.nickname,
      })),
      resultSummary: game.resultSummary,
      publicEvents: game.publicEvents,
      actionStats: [...stats.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([actionType, value]) => ({
          actionType,
          count: value.count,
          lastStateVersion: value.lastStateVersion,
        })),
      winnerDisqualified: game.winnerDisqualified,
      winnerDisqualifiedReason: game.winnerDisqualifiedReason,
    };
  }

  async recentRooms(limit: number): Promise<RoomSummary[]> {
    return [...this.store.rooms.values()]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map(room => this.roomSummary(room.id))
      .filter((item): item is RoomSummary => item !== null);
  }

  async recentGames(limit: number): Promise<GameSummary[]> {
    return [...this.store.games.values()]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map(game => this.gameSummary(game.id))
      .filter((item): item is GameSummary => item !== null);
  }
}
