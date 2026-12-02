import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import { join } from 'path';
import { TypeOrmStore } from '../src/persistence/typeorm-store';
import { GameActionEntity, GameEntity, GuestEntity, GuestSessionEntity, RoomEntity } from '../src/entities';
import {
  StaleGameVersionError,
  StaleRoomVersionError,
  type GameRecord,
  type RoomRecord,
} from '../src/persistence/types';
import { pgWriteTestsEnabled, resolvePgTestEnv, type PgTestEnv } from './postgres-test-support';

const env: PgTestEnv | null = resolvePgTestEnv();

const roomA = '6f1c1a10-0000-4000-8000-0000000000a1';
const roomB = '6f1c1a10-0000-4000-8000-0000000000b2';
const guestA = '6f1c1a10-0000-4000-8000-0000000000c3';
const guestB = '6f1c1a10-0000-4000-8000-0000000000d4';
const sessionA = '6f1c1a10-0000-4000-8000-0000000000e5';
const gameA = '6f1c1a10-0000-4000-8000-0000000000f6';
const gameOld = '6f1c1a10-0000-4000-8000-000000000107';
const gameRecent = '6f1c1a10-0000-4000-8000-000000000118';

function baseRoom(id: string, code: string): RoomRecord {
  return {
    id,
    code,
    status: 'waiting',
    hostPlayerId: guestA,
    targetPlayerCount: 2,
    roomVersion: 0,
    snapshot: {
      schemaVersion: 1,
      roomId: id,
      state: {
        players: [{ playerId: guestA, nickname: '炸弹猫', connection: 'online' }],
        note: '中文与符号 !@#$%^&*()',
        nested: { list: [1, 2, 3], empty: null },
      },
    },
    createdAt: 1_800_000_000_000,
    updatedAt: 1_800_000_000_000,
    waitingStartedAt: 1_800_000_000_000,
    waitingEmptySince: null,
    finishedAt: null,
    dissolvedAt: null,
    closedAt: null,
    voteDeadlineAt: null,
    recoveryError: null,
  };
}

function baseGame(overrides: Partial<GameRecord>): GameRecord {
  return {
    id: gameA,
    roomId: roomA,
    gameNo: 1,
    startPlayerId: guestA,
    status: 'playing',
    stateSchemaVersion: 3,
    state: { schemaVersion: 3, gameId: gameA, roomId: roomA, state: { version: 1 } },
    stateVersion: 0,
    seed: 4_294_967_295,
    winnerPlayerId: null,
    winnerDisqualified: false,
    winnerDisqualifiedReason: null,
    resultSummary: null,
    publicEvents: [],
    createdAt: 1_800_000_000_000,
    endedAt: null,
    ...overrides,
  };
}

async function cleanup(dataSource: DataSource): Promise<void> {
  await dataSource.query('DELETE FROM game_actions WHERE room_id IN ($1, $2)', [roomA, roomB]);
  await dataSource.query('DELETE FROM games WHERE room_id IN ($1, $2)', [roomA, roomB]);
  await dataSource.query('DELETE FROM rooms WHERE id IN ($1, $2)', [roomA, roomB]);
  await dataSource.query('DELETE FROM guest_sessions WHERE guest_id IN ($1, $2)', [guestA, guestB]);
  await dataSource.query('DELETE FROM guests WHERE id IN ($1, $2)', [guestA, guestB]);
}

describe.skipIf(!pgWriteTestsEnabled || !env)('PostgreSQL 仓储与事务', () => {
  const target = env as PgTestEnv;
  let dataSource: DataSource;
  let store: TypeOrmStore;

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'postgres',
      url: target.url,
      entities: [GuestEntity, GuestSessionEntity, RoomEntity, GameEntity, GameActionEntity],
      migrations: [join(process.cwd(), 'dist', 'migration', '*.js')],
      synchronize: false,
      logging: false,
    });
    await dataSource.initialize();
    await dataSource.runMigrations();
    await cleanup(dataSource);
    store = new TypeOrmStore(dataSource);
  }, 60_000);

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await cleanup(dataSource);
      await dataSource.destroy();
    }
  }, 60_000);

  it('guests 与 guest_sessions 真实读写并按令牌哈希查询', async () => {
    await store.createGuest({ id: guestA, status: 'active', createdAt: 1_800_000_000_000 });
    expect(await store.findGuest(guestA)).toEqual({
      id: guestA,
      status: 'active',
      createdAt: 1_800_000_000_000,
    });

    const tokenHash = 'a'.repeat(64);
    await store.createSession({
      id: sessionA,
      guestId: guestA,
      tokenHash,
      createdAt: 1_800_000_000_000,
      expiresAt: 1_800_000_000_000 + 30 * 24 * 3600 * 1000,
      revokedAt: null,
      lastSeenAt: 1_800_000_000_000,
    });
    const session = await store.findSessionByTokenHash(tokenHash);
    expect(session?.guestId).toBe(guestA);
    expect(session?.revokedAt).toBeNull();

    await store.touchSession(sessionA, 1_800_000_100_000);
    await store.touchGuest(guestA, 1_800_000_100_000);
    const rows = await dataSource.query(
      `SELECT s.last_seen_at AS session_seen, g.last_seen_at AS guest_seen
       FROM guest_sessions s JOIN guests g ON g.id = s.guest_id WHERE s.id = $1`,
      [sessionA]
    );
    expect(rows[0].session_seen.getTime()).toBe(1_800_000_100_000);
    expect(rows[0].guest_seen.getTime()).toBe(1_800_000_100_000);
  }, 30_000);

  it('rooms 快照 JSON 往返一致且版本条件更新拒绝过期写入', async () => {
    await store.insertRoom(baseRoom(roomA, 'M6A234'));
    const loaded = await store.findRoomByCode('M6A234');
    expect(loaded?.snapshot).toEqual(baseRoom(roomA, 'M6A234').snapshot);
    expect(loaded?.roomVersion).toBe(0);

    await store.updateRoom({ ...loaded!, roomVersion: 1 }, 0);
    expect((await store.findRoom(roomA))?.roomVersion).toBe(1);
    await expect(store.updateRoom({ ...loaded!, roomVersion: 2 }, 0)).rejects.toBeInstanceOf(
      StaleRoomVersionError
    );
  }, 30_000);

  it('games 真实读写、状态版本更新与结束清理', async () => {
    await store.transaction(tx => tx.insertGame(baseGame({})));
    const playing = await store.findPlayingGameByRoom(roomA);
    expect(playing?.state).toEqual(baseGame({}).state);
    expect(playing?.seed).toBe(4_294_967_295);

    await store.updateGameState(gameA, 0, { schemaVersion: 3, state: { version: 2 } }, 1);
    expect((await store.findGame(gameA))?.stateVersion).toBe(1);
    await expect(
      store.updateGameState(gameA, 0, { schemaVersion: 3, state: { version: 3 } }, 2)
    ).rejects.toBeInstanceOf(StaleGameVersionError);

    await store.finishGame(gameA, {
      status: 'finished',
      winnerPlayerId: guestA,
      winnerDisqualified: false,
      winnerDisqualifiedReason: null,
      resultSummary: { outcome: 'finished' },
      publicEvents: [{ type: 'game.ended' }],
      endedAt: 1_800_000_200_000,
    });
    const finished = await store.findGame(gameA);
    expect(finished?.status).toBe('finished');
    expect(finished?.state).toBeNull();
    expect(finished?.publicEvents).toEqual([{ type: 'game.ended' }]);
    expect(finished?.endedAt).toBe(1_800_000_200_000);
    expect(await store.findPlayingGameByRoom(roomA)).toBeNull();
  }, 30_000);

  it('game_actions 唯一键幂等且可读回结果', async () => {
    const record = {
      gameId: gameA,
      roomId: roomA,
      playerId: guestA,
      reqId: 'm6-request-0001',
      actionType: 'DRAW_CARD',
      stateVersion: 1,
      resultCode: 'OK',
      actionPayload: { nested: { value: '中文' } },
      result: { stateVersion: 2 },
    };
    expect(await store.insertAction(record)).toBe(true);
    expect(await store.insertAction(record)).toBe(false);
    const loaded = await store.findAction(gameA, guestA, 'm6-request-0001');
    expect(loaded?.actionPayload).toEqual({ nested: { value: '中文' } });
    expect(loaded?.result).toEqual({ stateVersion: 2 });
  }, 30_000);

  it('listRoomsByGuest 依据快照中的 playerId 过滤', async () => {
    const rooms = await store.listRoomsByGuest(guestA);
    expect(rooms.map(item => item.id)).toContain(roomA);
    expect(rooms).toHaveLength(1);
  }, 30_000);

  it('deleteExpiredGames 只删除超过保留期限的已结束对局', async () => {
    await store.transaction(tx => tx.insertRoom(baseRoom(roomB, 'M6B234')));
    await store.transaction(tx =>
      tx.insertGame(baseGame({ id: gameOld, roomId: roomB, gameNo: 2, status: 'finished', state: null, endedAt: 1_700_000_000_000 }))
    );
    await store.transaction(tx =>
      tx.insertGame(baseGame({ id: gameRecent, roomId: roomB, gameNo: 3, status: 'finished', state: null, endedAt: 1_800_000_000_000 }))
    );
    const removed = await store.deleteExpiredGames(1_750_000_000_000);
    expect(removed).toBe(1);
    expect(await store.findGame(gameOld)).toBeNull();
    expect(await store.findGame(gameRecent)).not.toBeNull();
  }, 30_000);

  it('SELECT FOR UPDATE 期间并发写入被锁等待并有超时保护', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const holder = dataSource.transaction(async manager => {
      await manager.getRepository(RoomEntity).findOne({
        where: { id: roomA },
        lock: { mode: 'pessimistic_write' },
      });
      await gate;
    });
    await new Promise(resolve => setTimeout(resolve, 150));
    await expect(
      dataSource.transaction(async manager => {
        await manager.query("SET LOCAL lock_timeout = '150ms'");
        await manager.getRepository(RoomEntity).findOne({
          where: { id: roomA },
          lock: { mode: 'pessimistic_write' },
        });
      })
    ).rejects.toThrow(/lock timeout/i);
    release();
    await holder;
  }, 30_000);

  it('并发提交同一请求只写入一条幂等记录', async () => {
    const record = {
      gameId: gameA,
      roomId: roomA,
      playerId: guestA,
      reqId: 'm6-request-concurrent',
      actionType: 'DRAW_CARD',
      stateVersion: 2,
      resultCode: 'OK',
      actionPayload: {},
      result: { stateVersion: 3 },
    };
    const results = await Promise.all([store.insertAction(record), store.insertAction(record)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const rows = await dataSource.query(
      'SELECT count(*)::int AS total FROM game_actions WHERE game_id = $1 AND player_id = $2 AND req_id = $3',
      [gameA, guestA, 'm6-request-concurrent']
    );
    expect(rows[0].total).toBe(1);
  }, 30_000);

  it('并发开局只允许一局处于进行中', async () => {
    const results = await Promise.allSettled([
      store.transaction(tx => tx.insertGame(baseGame({ id: '6f1c1a10-0000-4000-8000-000000000129', roomId: roomB, gameNo: 4 }))),
      store.transaction(tx => tx.insertGame(baseGame({ id: '6f1c1a10-0000-4000-8000-00000000013a', roomId: roomB, gameNo: 5 }))),
    ]);
    expect(results.filter(item => item.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(item => item.status === 'rejected')).toHaveLength(1);
  }, 30_000);

  it('事务失败不留下部分写入', async () => {
    await expect(
      store.transaction(async tx => {
        await tx.insertRoom(baseRoom('6f1c1a10-0000-4000-8000-00000000014b', 'M6C234'));
        throw new Error('rollback-insert');
      })
    ).rejects.toThrow('rollback-insert');
    expect(await store.findRoom('6f1c1a10-0000-4000-8000-00000000014b')).toBeNull();

    // 使用上一用例创建的唯一进行中对局，避免对已结束对局写入非空 state 触发约束。
    const playing = await store.findPlayingGameByRoom(roomB);
    expect(playing).not.toBeNull();
    const before = await store.findGame(playing!.id);
    await expect(
      store.transaction(async tx => {
        const locked = await tx.lockGame(playing!.id);
        await tx.updateGameState(playing!.id, locked!.stateVersion, { schemaVersion: 3, state: { version: 9 } }, locked!.stateVersion + 1);
        throw new Error('rollback-update');
      })
    ).rejects.toThrow('rollback-update');
    const after = await store.findGame(playing!.id);
    expect(after?.stateVersion).toBe(before?.stateVersion);
    expect(after?.state).toEqual(before?.state);
  }, 30_000);
});
