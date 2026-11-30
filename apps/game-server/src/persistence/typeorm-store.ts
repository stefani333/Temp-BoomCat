import { DataSource, EntityManager } from 'typeorm';
import { GameActionEntity, GameEntity, GuestEntity, GuestSessionEntity, RoomEntity } from '../entities';
import {
  StaleGameVersionError,
  StaleRoomVersionError,
  type FinishGamePatch,
  type GameActionRecord,
  type GameRecord,
  type GuestRecord,
  type GuestSessionRecord,
  type RoomRecord,
  type Store,
  type TransactionContext,
} from './types';

function ms(value: Date | null | undefined): number | null {
  return value ? value.getTime() : null;
}

function date(value: number | null): Date | null {
  return value === null ? null : new Date(value);
}

function toRoomRecord(row: RoomEntity): RoomRecord {
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    hostPlayerId: row.hostPlayerId,
    targetPlayerCount: row.targetPlayerCount,
    roomVersion: Number(row.rowVersion),
    snapshot: row.snapshot,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
    waitingStartedAt: ms(row.waitingStartedAt),
    waitingEmptySince: ms(row.waitingEmptySince),
    finishedAt: ms(row.finishedAt),
    dissolvedAt: ms(row.dissolvedAt),
    closedAt: ms(row.closedAt),
    voteDeadlineAt: ms(row.voteDeadlineAt),
    recoveryError: row.recoveryError,
  };
}

function toGameRecord(row: GameEntity): GameRecord {
  return {
    id: row.id,
    roomId: row.roomId,
    gameNo: row.gameNo,
    startPlayerId: row.startPlayerId,
    status: row.status,
    stateSchemaVersion: row.stateSchemaVersion,
    state: row.state,
    stateVersion: Number(row.stateVersion),
    seed: Number(row.seed),
    winnerPlayerId: row.winnerPlayerId,
    winnerDisqualified: row.winnerDisqualified,
    winnerDisqualifiedReason: row.winnerDisqualifiedReason,
    resultSummary: row.resultSummary,
    publicEvents: row.publicEvents,
    createdAt: row.createdAt.getTime(),
    endedAt: ms(row.endedAt),
  };
}

function toSessionRecord(row: GuestSessionEntity): GuestSessionRecord {
  return {
    id: row.id,
    guestId: row.guestId,
    tokenHash: row.tokenHash,
    createdAt: row.createdAt.getTime(),
    expiresAt: row.expiresAt.getTime(),
    revokedAt: ms(row.revokedAt),
    lastSeenAt: row.lastSeenAt.getTime(),
  };
}

class TypeOrmTransaction implements TransactionContext {
  constructor(private readonly manager: EntityManager) {}

  private rooms() {
    return this.manager.getRepository(RoomEntity);
  }

  async lockRoom(roomId: string): Promise<RoomRecord | null> {
    const row = await this.rooms().findOne({
      where: { id: roomId },
      lock: { mode: 'pessimistic_write' },
    });
    return row ? toRoomRecord(row) : null;
  }

  async lockRoomByCode(code: string): Promise<RoomRecord | null> {
    const row = await this.rooms().findOne({
      where: { code },
      lock: { mode: 'pessimistic_write' },
    });
    return row ? toRoomRecord(row) : null;
  }

  async findRoom(roomId: string): Promise<RoomRecord | null> {
    const row = await this.rooms().findOne({ where: { id: roomId } });
    return row ? toRoomRecord(row) : null;
  }

  async findRoomByCode(code: string): Promise<RoomRecord | null> {
    const row = await this.rooms().findOne({ where: { code } });
    return row ? toRoomRecord(row) : null;
  }

  async insertRoom(record: RoomRecord): Promise<void> {
    await this.rooms().insert({
      id: record.id,
      code: record.code,
      status: record.status,
      hostPlayerId: record.hostPlayerId,
      targetPlayerCount: record.targetPlayerCount,
      rowVersion: String(record.roomVersion),
      snapshot: record.snapshot,
      createdAt: new Date(record.createdAt),
      updatedAt: new Date(record.updatedAt),
      waitingStartedAt: date(record.waitingStartedAt),
      waitingEmptySince: date(record.waitingEmptySince),
      finishedAt: date(record.finishedAt),
      dissolvedAt: date(record.dissolvedAt),
      closedAt: date(record.closedAt),
      voteDeadlineAt: date(record.voteDeadlineAt),
      recoveryError: record.recoveryError,
    });
  }

  async updateRoom(record: RoomRecord, expectedVersion: number): Promise<void> {
    const result = await this.rooms()
      .createQueryBuilder()
      .update(RoomEntity)
      .set({
        code: record.code,
        status: record.status,
        hostPlayerId: record.hostPlayerId,
        targetPlayerCount: record.targetPlayerCount,
        rowVersion: String(record.roomVersion),
        snapshot: record.snapshot,
        updatedAt: new Date(record.updatedAt),
        waitingStartedAt: date(record.waitingStartedAt),
        waitingEmptySince: date(record.waitingEmptySince),
        finishedAt: date(record.finishedAt),
        dissolvedAt: date(record.dissolvedAt),
        closedAt: date(record.closedAt),
        voteDeadlineAt: date(record.voteDeadlineAt),
        recoveryError: record.recoveryError,
      })
      .where('id = :id AND row_version = :expected::bigint', {
        id: record.id,
        expected: String(expectedVersion),
      })
      .execute();

    if (!result.affected) {
      const current = await this.rooms().findOne({ where: { id: record.id } });
      throw new StaleRoomVersionError(
        record.id,
        expectedVersion,
        current ? Number(current.rowVersion) : -1
      );
    }
  }

  async insertGame(game: GameRecord): Promise<void> {
    await this.manager.getRepository(GameEntity).insert({
      id: game.id,
      roomId: game.roomId,
      gameNo: game.gameNo,
      startPlayerId: game.startPlayerId,
      status: game.status,
      stateSchemaVersion: game.stateSchemaVersion,
      state: game.state,
      stateVersion: String(game.stateVersion),
      seed: String(game.seed),
      winnerPlayerId: game.winnerPlayerId,
      winnerDisqualified: game.winnerDisqualified,
      winnerDisqualifiedReason: game.winnerDisqualifiedReason,
      resultSummary: game.resultSummary,
      publicEvents: game.publicEvents,
      createdAt: new Date(game.createdAt),
      endedAt: date(game.endedAt),
    });
  }

  async findPlayingGameByRoom(roomId: string): Promise<GameRecord | null> {
    const row = await this.manager.getRepository(GameEntity).findOne({
      where: { roomId, status: 'playing' },
    });
    return row ? toGameRecord(row) : null;
  }

  async lockGame(gameId: string): Promise<GameRecord | null> {
    const row = await this.manager.getRepository(GameEntity).findOne({
      where: { id: gameId },
      lock: { mode: 'pessimistic_write' },
    });
    return row ? toGameRecord(row) : null;
  }

  async updateGameState(
    gameId: string,
    expectedVersion: number,
    state: object,
    stateVersion: number
  ): Promise<void> {
    const result = await this.manager
      .getRepository(GameEntity)
      .createQueryBuilder()
      .update(GameEntity)
      .set({
        state,
        stateVersion: String(stateVersion),
        updatedAt: new Date(),
      })
      .where('id = :id AND state_version = :expected::bigint', {
        id: gameId,
        expected: String(expectedVersion),
      })
      .execute();

    if (!result.affected) {
      const current = await this.manager
        .getRepository(GameEntity)
        .findOne({ where: { id: gameId } });
      throw new StaleGameVersionError(
        gameId,
        expectedVersion,
        current ? Number(current.stateVersion) : -1
      );
    }
  }

  async finishGame(gameId: string, patch: FinishGamePatch): Promise<void> {
    await this.manager
      .getRepository(GameEntity)
      .createQueryBuilder()
      .update(GameEntity)
      .set({
        status: patch.status,
        state: null,
        winnerPlayerId: patch.winnerPlayerId,
        winnerDisqualified: patch.winnerDisqualified,
        winnerDisqualifiedReason: patch.winnerDisqualifiedReason,
        resultSummary: patch.resultSummary,
        publicEvents: patch.publicEvents,
        endedAt: new Date(patch.endedAt),
        updatedAt: new Date(),
      })
      .where('id = :id', { id: gameId })
      .execute();
  }

  async findAction(
    gameId: string,
    playerId: string,
    reqId: string
  ): Promise<GameActionRecord | null> {
    const row = await this.manager.getRepository(GameActionEntity).findOne({
      where: { gameId, playerId, reqId },
    });
    if (!row) return null;
    return {
      gameId: row.gameId,
      roomId: row.roomId,
      playerId: row.playerId,
      reqId: row.reqId,
      actionType: row.actionType,
      stateVersion: Number(row.stateVersion),
      resultCode: row.resultCode,
      actionPayload: row.actionPayload,
      result: row.result,
    };
  }

  async insertAction(record: GameActionRecord): Promise<boolean> {
    const rows: Array<{ id: string }> = await this.manager.query(
      `INSERT INTO game_actions
        (game_id, room_id, player_id, req_id, action_type, state_version, result_code, action_payload, result)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb)
       ON CONFLICT (game_id, player_id, req_id) DO NOTHING
       RETURNING id`,
      [
        record.gameId,
        record.roomId,
        record.playerId,
        record.reqId,
        record.actionType,
        String(record.stateVersion),
        record.resultCode,
        JSON.stringify(record.actionPayload ?? null),
        JSON.stringify(record.result ?? null),
      ]
    );
    return rows.length > 0;
  }
}

/** PostgreSQL 实现：房间写入使用行锁 + 版本条件更新，动作幂等依赖数据库唯一键。 */
export class TypeOrmStore implements Store {
  constructor(private readonly dataSource: DataSource) {}

  async transaction<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> {
    return this.dataSource.transaction(async manager => work(new TypeOrmTransaction(manager)));
  }

  private tx(): TypeOrmTransaction {
    // 只读查询也走短事务，避免在连接池外直接使用 manager。
    return new TypeOrmTransaction(this.dataSource.manager);
  }

  async lockRoom(roomId: string): Promise<RoomRecord | null> {
    return this.transaction(tx => tx.lockRoom(roomId));
  }

  async lockRoomByCode(code: string): Promise<RoomRecord | null> {
    return this.transaction(tx => tx.lockRoomByCode(code));
  }

  async findRoom(roomId: string): Promise<RoomRecord | null> {
    return this.tx().findRoom(roomId);
  }

  async findRoomByCode(code: string): Promise<RoomRecord | null> {
    return this.tx().findRoomByCode(code);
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

  async lockGame(gameId: string): Promise<GameRecord | null> {
    return this.transaction(tx => tx.lockGame(gameId));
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

  private async rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.dataSource.query(sql, params);
  }

  async listRecoverableRooms(): Promise<RoomRecord[]> {
    const rows = await this.rows<RoomEntity>(
      `SELECT * FROM rooms WHERE status IN ('waiting', 'playing', 'voting', 'finished') ORDER BY created_at ASC`
    );
    return rows.map(toRoomRecord);
  }

  async listDueVoteRooms(now: number): Promise<RoomRecord[]> {
    const rows = await this.rows<RoomEntity>(
      `SELECT * FROM rooms
       WHERE status = 'voting' AND vote_deadline_at IS NOT NULL AND vote_deadline_at <= to_timestamp($1 / 1000.0)
       ORDER BY vote_deadline_at ASC`,
      [now]
    );
    return rows.map(toRoomRecord);
  }

  async listCleanupCandidateRooms(): Promise<RoomRecord[]> {
    const rows = await this.rows<RoomEntity>(
      `SELECT * FROM rooms WHERE status IN ('waiting', 'finished', 'dissolved') AND closed_at IS NULL ORDER BY created_at ASC`
    );
    return rows.map(toRoomRecord);
  }

  async findPlayingGameByRoom(roomId: string): Promise<GameRecord | null> {
    const rows = await this.rows<GameEntity>(
      `SELECT * FROM games WHERE room_id = $1 AND status = 'playing' LIMIT 1`,
      [roomId]
    );
    return rows[0] ? toGameRecord(rows[0]) : null;
  }

  async findLatestGameByRoom(roomId: string): Promise<GameRecord | null> {
    const rows = await this.rows<GameEntity>(
      `SELECT * FROM games WHERE room_id = $1 ORDER BY game_no DESC LIMIT 1`,
      [roomId]
    );
    return rows[0] ? toGameRecord(rows[0]) : null;
  }

  async listPlayingGames(): Promise<GameRecord[]> {
    const rows = await this.rows<GameEntity>(
      `SELECT * FROM games WHERE status = 'playing' ORDER BY created_at ASC`
    );
    return rows.map(toGameRecord);
  }

  async findGame(gameId: string): Promise<GameRecord | null> {
    const rows = await this.rows<GameEntity>(`SELECT * FROM games WHERE id = $1`, [gameId]);
    return rows[0] ? toGameRecord(rows[0]) : null;
  }

  async listRoomsByGuest(guestId: string): Promise<RoomRecord[]> {
    const rows = await this.rows<RoomEntity>(
      `SELECT * FROM rooms
       WHERE closed_at IS NULL AND snapshot->'state'->'players' @> $1::jsonb
       ORDER BY created_at DESC`,
      [JSON.stringify([{ playerId: guestId }])]
    );
    return rows.map(toRoomRecord);
  }

  async createGuest(record: GuestRecord): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO guests (id, status, created_at, last_seen_at) VALUES ($1, $2, $3, $3)`,
      [record.id, record.status, new Date(record.createdAt)]
    );
  }

  async findGuest(guestId: string): Promise<GuestRecord | null> {
    const rows = await this.rows<GuestEntity>(`SELECT * FROM guests WHERE id = $1`, [guestId]);
    const row = rows[0];
    return row
      ? { id: row.id, status: row.status, createdAt: row.createdAt.getTime() }
      : null;
  }

  async createSession(record: GuestSessionRecord): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO guest_sessions (id, guest_id, token_hash, created_at, expires_at, revoked_at, last_seen_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        record.id,
        record.guestId,
        record.tokenHash,
        new Date(record.createdAt),
        new Date(record.expiresAt),
        date(record.revokedAt),
        new Date(record.lastSeenAt),
      ]
    );
  }

  async findSessionByTokenHash(tokenHash: string): Promise<GuestSessionRecord | null> {
    const rows = await this.rows<GuestSessionEntity>(
      `SELECT * FROM guest_sessions WHERE token_hash = $1 LIMIT 1`,
      [tokenHash]
    );
    return rows[0] ? toSessionRecord(rows[0]) : null;
  }

  async touchSession(sessionId: string, at: number): Promise<void> {
    await this.dataSource.query(`UPDATE guest_sessions SET last_seen_at = $2 WHERE id = $1`, [
      sessionId,
      new Date(at),
    ]);
  }

  async touchGuest(guestId: string, at: number): Promise<void> {
    await this.dataSource.query(`UPDATE guests SET last_seen_at = $2 WHERE id = $1`, [
      guestId,
      new Date(at),
    ]);
  }

  async deleteExpiredGames(before: number): Promise<number> {
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `DELETE FROM games
       WHERE status IN ('finished', 'abandoned') AND ended_at IS NOT NULL AND ended_at < $1
       RETURNING id`,
      [new Date(before)]
    );
    return rows.length;
  }

  async close(): Promise<void> {
    if (this.dataSource.isInitialized) {
      await this.dataSource.destroy();
    }
  }
}
