import {
  StaleGameVersionError,
  StaleRoomVersionError,
  type FinishGamePatch,
  type GameActionRecord,
  type GameParticipantRecord,
  type GameRecord,
  type GuestRecord,
  type GuestSessionRecord,
  type RoomRecord,
  type Store,
  type TransactionContext,
} from './types';

/** 参与者快照在内存中的存储形态：按对局 ID 分组。 */
export interface StoredParticipant extends GameParticipantRecord {
  gameId: string;
  createdAt: number;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

class MemoryTransaction implements TransactionContext {
  constructor(private readonly store: MemoryStore) {}

  async lockRoom(roomId: string): Promise<RoomRecord | null> {
    const record = this.store.rooms.get(roomId);
    return record ? clone(record) : null;
  }

  async lockRoomByCode(code: string): Promise<RoomRecord | null> {
    const id = this.store.roomCodeIndex.get(code);
    return id ? this.lockRoom(id) : null;
  }

  async findRoom(roomId: string): Promise<RoomRecord | null> {
    return this.lockRoom(roomId);
  }

  async findRoomByCode(code: string): Promise<RoomRecord | null> {
    return this.lockRoomByCode(code);
  }

  async insertRoom(record: RoomRecord): Promise<void> {
    if (this.store.rooms.has(record.id)) {
      throw new Error(`房间已存在：${record.id}`);
    }
    if (this.store.roomCodeIndex.has(record.code)) {
      throw new Error(`房间号已存在：${record.code}`);
    }
    this.store.rooms.set(record.id, clone(record));
    this.store.roomCodeIndex.set(record.code, record.id);
  }

  async updateRoom(record: RoomRecord, expectedVersion: number): Promise<void> {
    const current = this.store.rooms.get(record.id);
    if (!current) {
      throw new Error(`房间不存在：${record.id}`);
    }
    if (current.roomVersion !== expectedVersion) {
      throw new StaleRoomVersionError(record.id, expectedVersion, current.roomVersion);
    }
    this.store.rooms.set(record.id, clone(record));
    this.store.roomCodeIndex.set(record.code, record.id);
  }

  async insertGame(game: GameRecord): Promise<void> {
    for (const existing of this.store.games.values()) {
      if (existing.roomId === game.roomId && existing.gameNo === game.gameNo) {
        throw new Error(`同一房间对局编号已存在：${game.roomId}#${game.gameNo}`);
      }
      if (existing.roomId === game.roomId && existing.status === 'playing' && game.status === 'playing') {
        throw new Error(`同一房间已有进行中对局：${game.roomId}`);
      }
    }
    this.store.games.set(game.id, clone(game));
  }

  async findPlayingGameByRoom(roomId: string): Promise<GameRecord | null> {
    const game = [...this.store.games.values()].find(
      item => item.roomId === roomId && item.status === 'playing'
    );
    return game ? clone(game) : null;
  }

  async insertGameParticipants(
    gameId: string,
    participants: GameParticipantRecord[]
  ): Promise<void> {
    const existing = this.store.participants.get(gameId) ?? [];
    const byPlayer = new Map(existing.map(item => [item.playerId, item]));
    for (const participant of participants) {
      if (byPlayer.has(participant.playerId)) continue;
      byPlayer.set(participant.playerId, {
        gameId,
        playerId: participant.playerId,
        seat: participant.seat,
        nickname: participant.nickname,
        createdAt: Date.now(),
      });
    }
    this.store.participants.set(gameId, [...byPlayer.values()]);
  }

  async lockGame(gameId: string): Promise<GameRecord | null> {
    const game = this.store.games.get(gameId);
    return game ? clone(game) : null;
  }

  async updateGameState(
    gameId: string,
    expectedVersion: number,
    state: object,
    stateVersion: number
  ): Promise<void> {
    const game = this.store.games.get(gameId);
    if (!game) throw new Error(`对局不存在：${gameId}`);
    if (game.stateVersion !== expectedVersion) {
      throw new StaleGameVersionError(gameId, expectedVersion, game.stateVersion);
    }
    game.state = clone(state);
    game.stateVersion = stateVersion;
    game.endedAt = null;
  }

  async finishGame(gameId: string, patch: FinishGamePatch): Promise<void> {
    const game = this.store.games.get(gameId);
    if (!game) throw new Error(`对局不存在：${gameId}`);
    game.status = patch.status;
    game.state = null;
    game.winnerPlayerId = patch.winnerPlayerId;
    game.winnerDisqualified = patch.winnerDisqualified;
    game.winnerDisqualifiedReason = patch.winnerDisqualifiedReason;
    game.resultSummary = clone(patch.resultSummary);
    game.publicEvents = clone(patch.publicEvents);
    game.endedAt = patch.endedAt;
  }

  async findAction(
    gameId: string,
    playerId: string,
    reqId: string
  ): Promise<GameActionRecord | null> {
    const record = this.store.actions.get(`${gameId}:${playerId}:${reqId}`);
    return record ? clone(record) : null;
  }

  async insertAction(record: GameActionRecord): Promise<boolean> {
    const key = `${record.gameId}:${record.playerId}:${record.reqId}`;
    if (this.store.actions.has(key)) return false;
    this.store.actions.set(key, clone(record));
    return true;
  }
}

/**
 * 测试与本地无数据库模式使用的内存实现。
 * 事务通过全局串行队列模拟，保证并发调用不会交错写入；不用于生产。
 */
export class MemoryStore implements Store {
  readonly rooms = new Map<string, RoomRecord>();

  readonly roomCodeIndex = new Map<string, string>();

  readonly games = new Map<string, GameRecord>();

  readonly actions = new Map<string, GameActionRecord>();

  readonly participants = new Map<string, StoredParticipant[]>();

  readonly guests = new Map<string, GuestRecord>();

  readonly sessions = new Map<string, GuestSessionRecord>();

  private queue: Promise<unknown> = Promise.resolve();

  async transaction<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> {
    const run = this.queue.then(() => work(new MemoryTransaction(this)));
    this.queue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private tx(): MemoryTransaction {
    return new MemoryTransaction(this);
  }

  async lockRoom(roomId: string): Promise<RoomRecord | null> {
    return this.tx().lockRoom(roomId);
  }

  async lockRoomByCode(code: string): Promise<RoomRecord | null> {
    return this.tx().lockRoomByCode(code);
  }

  async findRoom(roomId: string): Promise<RoomRecord | null> {
    return this.lockRoom(roomId);
  }

  async findRoomByCode(code: string): Promise<RoomRecord | null> {
    return this.lockRoomByCode(code);
  }

  async insertRoom(record: RoomRecord): Promise<void> {
    return this.transaction(tx => tx.insertRoom(record));
  }

  async updateRoom(record: RoomRecord, expectedVersion: number): Promise<void> {
    return this.transaction(tx => tx.updateRoom(record, expectedVersion));
  }

  async insertGame(game: GameRecord): Promise<void> {
    return this.transaction(tx => tx.insertGame(game));
  }

  async insertGameParticipants(
    gameId: string,
    participants: GameParticipantRecord[]
  ): Promise<void> {
    return this.transaction(tx => tx.insertGameParticipants(gameId, participants));
  }

  async lockGame(gameId: string): Promise<GameRecord | null> {
    return this.tx().lockGame(gameId);
  }

  async updateGameState(
    gameId: string,
    expectedVersion: number,
    state: object,
    stateVersion: number
  ): Promise<void> {
    return this.transaction(tx => tx.updateGameState(gameId, expectedVersion, state, stateVersion));
  }

  async finishGame(gameId: string, patch: FinishGamePatch): Promise<void> {
    return this.transaction(tx => tx.finishGame(gameId, patch));
  }

  async findAction(
    gameId: string,
    playerId: string,
    reqId: string
  ): Promise<GameActionRecord | null> {
    return this.tx().findAction(gameId, playerId, reqId);
  }

  async insertAction(record: GameActionRecord): Promise<boolean> {
    return this.transaction(tx => tx.insertAction(record));
  }

  async listRecoverableRooms(): Promise<RoomRecord[]> {
    return [...this.rooms.values()]
      .filter(room => ['waiting', 'playing', 'voting', 'finished'].includes(room.status))
      .map(clone);
  }

  async listDueVoteRooms(now: number): Promise<RoomRecord[]> {
    return [...this.rooms.values()]
      .filter(
        room =>
          room.status === 'voting'
          && room.voteDeadlineAt !== null
          && room.voteDeadlineAt <= now
      )
      .map(clone);
  }

  async listCleanupCandidateRooms(): Promise<RoomRecord[]> {
    return [...this.rooms.values()]
      .filter(room => ['waiting', 'finished', 'dissolved'].includes(room.status))
      .map(clone);
  }

  async findPlayingGameByRoom(roomId: string): Promise<GameRecord | null> {
    const game = [...this.games.values()].find(
      item => item.roomId === roomId && item.status === 'playing'
    );
    return game ? clone(game) : null;
  }

  async findLatestGameByRoom(roomId: string): Promise<GameRecord | null> {
    const games = [...this.games.values()]
      .filter(item => item.roomId === roomId)
      .sort((a, b) => b.gameNo - a.gameNo);
    return games[0] ? clone(games[0]) : null;
  }

  async listPlayingGames(): Promise<GameRecord[]> {
    return [...this.games.values()].filter(game => game.status === 'playing').map(clone);
  }

  async findGame(gameId: string): Promise<GameRecord | null> {
    const game = this.games.get(gameId);
    return game ? clone(game) : null;
  }

  async listRoomsByGuest(guestId: string): Promise<RoomRecord[]> {
    return [...this.rooms.values()]
      .filter(room => {
        const snapshot = room.snapshot as {
          state?: { players?: Array<{ playerId?: string }> };
        } | null;
        const players = snapshot?.state?.players;
        return Array.isArray(players) && players.some(player => player.playerId === guestId);
      })
      .map(clone);
  }

  async createGuest(record: GuestRecord): Promise<void> {
    this.guests.set(record.id, clone(record));
  }

  async findGuest(guestId: string): Promise<GuestRecord | null> {
    const guest = this.guests.get(guestId);
    return guest ? clone(guest) : null;
  }

  async createSession(record: GuestSessionRecord): Promise<void> {
    for (const session of this.sessions.values()) {
      if (session.tokenHash === record.tokenHash) {
        throw new Error('令牌哈希已存在');
      }
    }
    this.sessions.set(record.id, clone(record));
  }

  async findSessionByTokenHash(tokenHash: string): Promise<GuestSessionRecord | null> {
    const session = [...this.sessions.values()].find(item => item.tokenHash === tokenHash);
    return session ? clone(session) : null;
  }

  async touchSession(sessionId: string, at: number): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session) session.lastSeenAt = at;
  }

  async touchGuest(guestId: string, at: number): Promise<void> {
    const guest = this.guests.get(guestId);
    if (guest) guest.createdAt = guest.createdAt;
  }

  async deleteExpiredGames(before: number): Promise<number> {
    let deleted = 0;
    for (const [id, game] of this.games) {
      if (
        (game.status === 'finished' || game.status === 'abandoned')
        && game.endedAt !== null
        && game.endedAt < before
      ) {
        this.games.delete(id);
        this.participants.delete(id);
        for (const key of [...this.actions.keys()]) {
          if (key.startsWith(`${id}:`)) this.actions.delete(key);
        }
        deleted += 1;
      }
    }
    return deleted;
  }

  async close(): Promise<void> {
    // 内存实现没有需要释放的资源。
  }
}
