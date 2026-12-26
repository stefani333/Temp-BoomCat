import { DataSource, EntityManager } from 'typeorm';
import type { DatabaseService } from '../service/database.service';
import { GameActionEntity, GameEntity, GuestEntity, GuestSessionEntity, RoomEntity } from '../entities';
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

function date(value: number | null): Date | null {
  return value === null ? null : new Date(value);
}

/**
 * 原始 SQL 返回 snake_case 列名，实体映射返回 camelCase 属性名；
 * 统一按两种形态取值，避免 SELECT * 的读路径在真实 PostgreSQL 上读空。
 */
function field(row: Record<string, unknown>, camel: string, snake: string): any {
  return Object.prototype.hasOwnProperty.call(row, camel) ? row[camel] : row[snake];
}

function toMs(value: Date | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

function toRoomRecord(row: RoomEntity): RoomRecord {
  const source = row as unknown as Record<string, unknown>;
  return {
    id: field(source, 'id', 'id'),
    code: field(source, 'code', 'code'),
    status: field(source, 'status', 'status'),
    hostPlayerId: field(source, 'hostPlayerId', 'host_player_id'),
    targetPlayerCount: field(source, 'targetPlayerCount', 'target_player_count'),
    roomVersion: Number(field(source, 'roomVersion', 'row_version')),
    snapshot: field(source, 'snapshot', 'snapshot'),
    createdAt: toMs(field(source, 'createdAt', 'created_at')) as number,
    updatedAt: toMs(field(source, 'updatedAt', 'updated_at')) as number,
    waitingStartedAt: toMs(field(source, 'waitingStartedAt', 'waiting_started_at')),
    waitingEmptySince: toMs(field(source, 'waitingEmptySince', 'waiting_empty_since')),
    finishedAt: toMs(field(source, 'finishedAt', 'finished_at')),
    dissolvedAt: toMs(field(source, 'dissolvedAt', 'dissolved_at')),
    closedAt: toMs(field(source, 'closedAt', 'closed_at')),
    voteDeadlineAt: toMs(field(source, 'voteDeadlineAt', 'vote_deadline_at')),
    recoveryError: field(source, 'recoveryError', 'recovery_error'),
  };
}

function toGameRecord(row: GameEntity): GameRecord {
  const source = row as unknown as Record<string, unknown>;
  return {
    id: field(source, 'id', 'id'),
    roomId: field(source, 'roomId', 'room_id'),
    gameNo: field(source, 'gameNo', 'game_no'),
    startPlayerId: field(source, 'startPlayerId', 'start_player_id'),
    status: field(source, 'status', 'status'),
    stateSchemaVersion: field(source, 'stateSchemaVersion', 'state_schema_version'),
    state: field(source, 'state', 'state'),
    stateVersion: Number(field(source, 'stateVersion', 'state_version')),
    seed: Number(field(source, 'seed', 'seed')),
    winnerPlayerId: field(source, 'winnerPlayerId', 'winner_player_id'),
    winnerDisqualified: field(source, 'winnerDisqualified', 'winner_disqualified'),
    winnerDisqualifiedReason: field(source, 'winnerDisqualifiedReason', 'winner_disqualified_reason'),
    resultSummary: field(source, 'resultSummary', 'result_summary'),
    publicEvents: field(source, 'publicEvents', 'public_events'),
    createdAt: toMs(field(source, 'createdAt', 'created_at')) as number,
    endedAt: toMs(field(source, 'endedAt', 'ended_at')),
  };
}

function toSessionRecord(row: GuestSessionEntity): GuestSessionRecord {
  const source = row as unknown as Record<string, unknown>;
  return {
    id: field(source, 'id', 'id'),
    guestId: field(source, 'guestId', 'guest_id'),
    tokenHash: field(source, 'tokenHash', 'token_hash'),
    createdAt: toMs(field(source, 'createdAt', 'created_at')) as number,
    expiresAt: toMs(field(source, 'expiresAt', 'expires_at')) as number,
    revokedAt: toMs(field(source, 'revokedAt', 'revoked_at')),
    lastSeenAt: toMs(field(source, 'lastSeenAt', 'last_seen_at')) as number,
  };
}

class TypeOrmTransaction implements TransactionContext {
  constructor(private readonly manager: EntityManager) {}

  private rooms() {
    return this.manager.getRepository(RoomEntity);
  }

  async lockRoom(roomId: string): Promise<RoomRecord | null> {
    const rows: RoomEntity[] = await this.manager.query(
      'SELECT * FROM rooms WHERE id = $1 FOR UPDATE',
      [roomId]
    );
    return rows[0] ? toRoomRecord(rows[0]) : null;
  }

  async lockRoomByCode(code: string): Promise<RoomRecord | null> {
    const rows: RoomEntity[] = await this.manager.query(
      'SELECT * FROM rooms WHERE code = $1 FOR UPDATE',
      [code]
    );
    return rows[0] ? toRoomRecord(rows[0]) : null;
  }

  async findRoom(roomId: string): Promise<RoomRecord | null> {
    const rows: RoomEntity[] = await this.manager.query('SELECT * FROM rooms WHERE id = $1', [roomId]);
    return rows[0] ? toRoomRecord(rows[0]) : null;
  }

  async findRoomByCode(code: string): Promise<RoomRecord | null> {
    const rows: RoomEntity[] = await this.manager.query('SELECT * FROM rooms WHERE code = $1', [code]);
    return rows[0] ? toRoomRecord(rows[0]) : null;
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
      const rows: RoomEntity[] = await this.manager.query(
        'SELECT row_version FROM rooms WHERE id = $1',
        [record.id]
      );
      throw new StaleRoomVersionError(
        record.id,
        expectedVersion,
        rows[0] ? Number(rows[0].rowVersion ?? (rows[0] as any).row_version) : -1
      );
    }
  }

  async insertGame(game: GameRecord): Promise<void> {
    await this.manager.getRepository(GameEntity).insert({      id: game.id,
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
    const rows: GameEntity[] = await this.manager.query(
      `SELECT * FROM games WHERE room_id = $1 AND status = 'playing' LIMIT 1`,
      [roomId]
    );
    return rows[0] ? toGameRecord(rows[0]) : null;
  }

  async insertGameParticipants(
    gameId: string,
    participants: GameParticipantRecord[]
  ): Promise<void> {
    if (participants.length === 0) return;
    const values: string[] = [];
    const params: unknown[] = [gameId];
    for (const participant of participants) {
      params.push(participant.playerId, participant.seat, participant.nickname);
      values.push(`($1, $${params.length - 2}, $${params.length - 1}, $${params.length})`);
    }
    await this.manager.query(
      `INSERT INTO game_participants (game_id, player_id, seat, nickname)
       VALUES ${values.join(', ')}
       ON CONFLICT (game_id, player_id) DO NOTHING`,
      params
    );
  }

  async lockGame(gameId: string): Promise<GameRecord | null> {
    const rows: GameEntity[] = await this.manager.query(
      'SELECT * FROM games WHERE id = $1 FOR UPDATE',
      [gameId]
    );
    return rows[0] ? toGameRecord(rows[0]) : null;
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
      const rows: GameEntity[] = await this.manager.query(
        'SELECT state_version FROM games WHERE id = $1',
        [gameId]
      );
      throw new StaleGameVersionError(
        gameId,
        expectedVersion,
        rows[0] ? Number(rows[0].stateVersion ?? (rows[0] as any).state_version) : -1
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
  constructor(
    private readonly dataSource: DataSource | null,
    private readonly databaseService?: DatabaseService
  ) {}

  /**
   * 统一取连接入口。
   * 运行时必须经由 DatabaseService 按需取连接，避免连接池重建后仍使用已销毁的实例；
   * 仅测试会直接注入固定 DataSource。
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

  async transaction<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> {
    return this.withDataSource(dataSource =>
      dataSource.transaction(async manager => work(new TypeOrmTransaction(manager)))
    );
  }

  async lockRoom(roomId: string): Promise<RoomRecord | null> {
    return this.transaction(tx => tx.lockRoom(roomId));
  }

  async lockRoomByCode(code: string): Promise<RoomRecord | null> {
    return this.transaction(tx => tx.lockRoomByCode(code));
  }

  async findRoom(roomId: string): Promise<RoomRecord | null> {
    return this.withDataSource(async dataSource =>
      new TypeOrmTransaction(dataSource.manager).findRoom(roomId)
    );
  }

  async findRoomByCode(code: string): Promise<RoomRecord | null> {
    return this.withDataSource(async dataSource =>
      new TypeOrmTransaction(dataSource.manager).findRoomByCode(code)
    );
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
    return this.withDataSource(async dataSource =>
      new TypeOrmTransaction(dataSource.manager).findAction(gameId, playerId, reqId)
    );
  }

  async insertAction(record: GameActionRecord): Promise<boolean> {
    return this.transaction(tx => tx.insertAction(record));
  }

  private async rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.withDataSource(async dataSource => dataSource.query(sql, params) as Promise<T[]>);
  }

  private async readRows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.withDataSource(async dataSource => dataSource.query(sql, params) as Promise<T[]>, true);
  }

  async listRecoverableRooms(): Promise<RoomRecord[]> {
    const rows = await this.readRows<RoomEntity>(
      `SELECT * FROM rooms WHERE status IN ('waiting', 'playing', 'voting', 'finished') ORDER BY created_at ASC`
    );
    return rows.map(toRoomRecord);
  }

  async listDueVoteRooms(now: number): Promise<RoomRecord[]> {
    const rows = await this.readRows<RoomEntity>(
      `SELECT * FROM rooms
       WHERE status = 'voting' AND vote_deadline_at IS NOT NULL AND vote_deadline_at <= to_timestamp($1 / 1000.0)
       ORDER BY vote_deadline_at ASC`,
      [now]
    );
    return rows.map(toRoomRecord);
  }

  async listCleanupCandidateRooms(): Promise<RoomRecord[]> {
    const rows = await this.readRows<RoomEntity>(
      `SELECT * FROM rooms WHERE status IN ('waiting', 'finished', 'dissolved') AND closed_at IS NULL ORDER BY created_at ASC`
    );
    return rows.map(toRoomRecord);
  }

  async findPlayingGameByRoom(roomId: string): Promise<GameRecord | null> {
    const rows = await this.readRows<GameEntity>(
      `SELECT * FROM games WHERE room_id = $1 AND status = 'playing' LIMIT 1`,
      [roomId]
    );
    return rows[0] ? toGameRecord(rows[0]) : null;
  }

  async findLatestGameByRoom(roomId: string): Promise<GameRecord | null> {
    const rows = await this.readRows<GameEntity>(
      `SELECT * FROM games WHERE room_id = $1 ORDER BY game_no DESC LIMIT 1`,
      [roomId]
    );
    return rows[0] ? toGameRecord(rows[0]) : null;
  }

  async listPlayingGames(): Promise<GameRecord[]> {
    const rows = await this.readRows<GameEntity>(
      `SELECT * FROM games WHERE status = 'playing' ORDER BY created_at ASC`
    );
    return rows.map(toGameRecord);
  }

  async findGame(gameId: string): Promise<GameRecord | null> {
    const rows = await this.readRows<GameEntity>(`SELECT * FROM games WHERE id = $1`, [gameId]);
    return rows[0] ? toGameRecord(rows[0]) : null;
  }

  async listRoomsByGuest(guestId: string): Promise<RoomRecord[]> {
    const rows = await this.readRows<RoomEntity>(
      `SELECT * FROM rooms
       WHERE closed_at IS NULL AND snapshot->'state'->'players' @> $1::jsonb
       ORDER BY created_at DESC`,
      [JSON.stringify([{ playerId: guestId }])]
    );
    return rows.map(toRoomRecord);
  }

  async createGuest(record: GuestRecord): Promise<void> {
    await this.withDataSource(dataSource =>
      dataSource.query(
        `INSERT INTO guests (id, status, created_at, last_seen_at) VALUES ($1, $2, $3, $3)`,
        [record.id, record.status, new Date(record.createdAt)]
      )
    );
  }

  async findGuest(guestId: string): Promise<GuestRecord | null> {
    const rows = await this.readRows<GuestEntity>(`SELECT * FROM guests WHERE id = $1`, [guestId]);
    const row = rows[0];
    return row
      ? {
          id: row.id,
          status: row.status,
          createdAt: toMs(field(row as unknown as Record<string, unknown>, 'createdAt', 'created_at')) as number,
        }
      : null;
  }

  async createSession(record: GuestSessionRecord): Promise<void> {
    await this.withDataSource(dataSource =>
      dataSource.query(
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
      )
    );
  }

  async findSessionByTokenHash(tokenHash: string): Promise<GuestSessionRecord | null> {
    const rows = await this.readRows<GuestSessionEntity>(
      `SELECT * FROM guest_sessions WHERE token_hash = $1 LIMIT 1`,
      [tokenHash]
    );
    return rows[0] ? toSessionRecord(rows[0]) : null;
  }

  async touchSession(sessionId: string, at: number): Promise<void> {
    await this.withDataSource(dataSource =>
      dataSource.query(`UPDATE guest_sessions SET last_seen_at = $2 WHERE id = $1`, [
        sessionId,
        new Date(at),
      ])
    );
  }

  async touchGuest(guestId: string, at: number): Promise<void> {
    await this.withDataSource(dataSource =>
      dataSource.query(`UPDATE guests SET last_seen_at = $2 WHERE id = $1`, [
        guestId,
        new Date(at),
      ])
    );
  }

  async deleteExpiredGames(before: number): Promise<number> {
    const result: any = await this.withDataSource(dataSource =>
      dataSource.query(
        `DELETE FROM games
         WHERE status IN ('finished', 'abandoned') AND ended_at IS NOT NULL AND ended_at < $1
         RETURNING id`,
        [new Date(before)]
      )
    );
    // TypeORM 对带 RETURNING 的 DELETE 返回 [rows, affected]，这里统一取删除行数。
    if (Array.isArray(result) && Array.isArray(result[0])) {
      return result[0].length;
    }
    return Array.isArray(result) ? result.length : 0;
  }

  async close(): Promise<void> {
    // 运行时的连接池由 DatabaseService 统一持有与销毁，仓储关闭时不重复销毁。
    if (this.databaseService) return;
    if (this.dataSource?.isInitialized) {
      await this.dataSource.destroy();
    }
  }
}
