import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import { join } from 'path';
import { TypeOrmStore } from '../src/persistence/typeorm-store';
import {
  GameActionEntity,
  GameEntity,
  GuestEntity,
  GuestSessionEntity,
  RoomEntity,
} from '../src/entities';
import { StaleRoomVersionError } from '../src/persistence/types';
import type { RoomRecord } from '../src/persistence/types';

/**
 * PostgreSQL 集成验证。
 * 默认跳过：仓库与自动化环境没有获得授权可写的独立测试数据库。
 * 启用条件（缺一不可）：
 *   BOMBCAT_TEST_DB_CONFIRM=1
 *   BOMBCAT_TEST_DATABASE_URL=postgres://.../bombcat_test_xxx
 * 数据库名必须包含 test，避免误连开发或生产库。
 */
const url = process.env.BOMBCAT_TEST_DATABASE_URL ?? '';
const confirmed = process.env.BOMBCAT_TEST_DB_CONFIRM === '1';
const nameLooksLikeTest = /test/i.test(new URL(url || 'postgres://localhost/none').pathname);
const enabled = confirmed && Boolean(url) && nameLooksLikeTest;

const roomId = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';

const room: RoomRecord = {
  id: roomId,
  code: 'TST234',
  status: 'waiting',
  hostPlayerId: null,
  targetPlayerCount: 2,
  roomVersion: 0,
  snapshot: { schemaVersion: 1, roomId, state: {} },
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

describe.skipIf(!enabled)('PostgreSQL 仓储集成', () => {
  let dataSource: DataSource;
  let store: TypeOrmStore;

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'postgres',
      url,
      // 必须与 TypeOrmStore 使用同一份实体类，避免 dist 与 src 两份类导致元数据找不到。
      entities: [GuestEntity, GuestSessionEntity, RoomEntity, GameEntity, GameActionEntity],
      migrations: [join(process.cwd(), 'dist', 'migration', '*.js')],
      synchronize: false,
      logging: false,
    });
    await dataSource.initialize();
    await dataSource.runMigrations();
    store = new TypeOrmStore(dataSource);
    await dataSource.query(
      `DELETE FROM game_actions WHERE room_id IN (SELECT id FROM rooms WHERE code = 'TST234');
       DELETE FROM games WHERE room_id IN (SELECT id FROM rooms WHERE code = 'TST234');
       DELETE FROM rooms WHERE code = 'TST234';`
    );
  }, 30_000);

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      // 带参数的查询走扩展协议，不能一次提交多条语句，必须逐条执行。
      await dataSource.query('DELETE FROM game_actions WHERE room_id = $1', [roomId]);
      await dataSource.query('DELETE FROM games WHERE room_id = $1', [roomId]);
      await dataSource.query('DELETE FROM rooms WHERE id = $1', [roomId]);
      await dataSource.destroy();
    }
  }, 30_000);

  it('插入房间并按版本条件更新', async () => {
    await store.transaction(tx => tx.insertRoom(room));
    const loaded = await store.findRoomByCode('TST234');
    expect(loaded?.roomVersion).toBe(0);
    await store.transaction(async tx => {
      const current = await tx.lockRoom(roomId);
      if (!current) throw new Error('missing');
      await tx.updateRoom({ ...current, roomVersion: 1, status: 'waiting' }, 0);
    });
    await expect(
      store.transaction(async tx => {
        const current = await tx.lockRoom(roomId);
        if (!current) throw new Error('missing');
        await tx.updateRoom({ ...current, roomVersion: 3 }, 0);
      })
    ).rejects.toBeInstanceOf(StaleRoomVersionError);
  });

  it('种子超出无符号 32 位时数据库拒绝写入', async () => {
    await expect(
      store.transaction(tx =>
        tx.insertGame({
          id: '11111111-2222-4333-8444-555555555555',
          roomId,
          gameNo: 1,
          startPlayerId: null,
          status: 'finished',
          stateSchemaVersion: 3,
          state: null,
          stateVersion: 0,
          seed: 4_294_967_296,
          winnerPlayerId: null,
          winnerDisqualified: false,
          winnerDisqualifiedReason: null,
          resultSummary: null,
          publicEvents: [],
          createdAt: 1_800_000_000_000,
          endedAt: 1_800_000_000_001,
        })
      )
    ).rejects.toThrow();
  });

  it('动作记录唯一键保证幂等', async () => {
    const gameId = '22222222-3333-4444-8555-666666666666';
    await store.transaction(tx =>
      tx.insertGame({
        id: gameId,
        roomId,
        gameNo: 2,
        startPlayerId: null,
        status: 'playing',
        stateSchemaVersion: 3,
        state: { schemaVersion: 3, gameId, roomId, state: {} },
        stateVersion: 0,
        seed: 123,
        winnerPlayerId: null,
        winnerDisqualified: false,
        winnerDisqualifiedReason: null,
        resultSummary: null,
        publicEvents: [],
        createdAt: 1_800_000_000_000,
        endedAt: null,
      })
    );
    const action = {
      gameId,
      roomId,
      playerId: '33333333-4444-4555-8666-777777777777',
      reqId: 'request-0001',
      actionType: 'DRAW_CARD',
      stateVersion: 1,
      resultCode: 'OK',
      actionPayload: {},
      result: { stateVersion: 1 },
    };
    expect(await store.insertAction(action)).toBe(true);
    expect(await store.insertAction(action)).toBe(false);
  });

  it('开启 TLS 后对不支持 SSL 的服务端连接失败，证明 SSL 配置真实生效', async () => {
    const tlsSource = new DataSource({
      type: 'postgres',
      url,
      ssl: { rejectUnauthorized: true },
      entities: [],
      connectTimeoutMS: 3000,
    });
    await expect(tlsSource.initialize()).rejects.toThrow(/SSL/i);
    if (tlsSource.isInitialized) {
      await tlsSource.destroy();
    }
  }, 30_000);
});
