import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DataSource, type MigrationInterface, type QueryRunner } from 'typeorm';
import { Client } from 'pg';
import { join } from 'path';
import { GameActionEntity, GameEntity, GuestEntity, GuestSessionEntity, RoomEntity } from '../src/entities';
import { pgWriteTestsEnabled, resolvePgTestEnv, type PgTestEnv } from './postgres-test-support';

const env: PgTestEnv | null = resolvePgTestEnv();

/** 在独立 schema 内验证首次迁移，避免触碰 bombcat_test 中已存在的业务表。 */
function schemaName(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1_000_000).toString(36)}`;
}

function createSource(target: PgTestEnv, schema: string, migrations: DataSource['options']['migrations'] = [join(process.cwd(), 'dist', 'migration', '*.js')]): DataSource {
  return new DataSource({
    type: 'postgres',
    url: target.url,
    // 通过连接级 search_path 指向独立 schema，迁移与实体查询都不会落到 public。
    extra: { options: `-c search_path=${schema}` },
    entities: [],
    migrations,
    migrationsTableName: 'migrations',
    synchronize: false,
    logging: false,
  });
}

class FailingMigration1796200000001 implements MigrationInterface {
  name = 'FailingMigration1796200000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE TABLE "probe_partial" ("id" text PRIMARY KEY)');
    throw new Error('migration-boom');
  }

  async down(): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "probe_partial"');
  }
}

describe.skipIf(!pgWriteTestsEnabled || !env)('PostgreSQL 迁移验证', () => {
  const target = env as PgTestEnv;
  const firstSchema = schemaName('m6_mig');
  const failureSchema = schemaName('m6_fail');
  let admin: Client;
  let first: DataSource;
  let failure: DataSource;

  beforeAll(async () => {
    admin = new Client({ connectionString: target.url });
    await admin.connect();
    await admin.query(`CREATE SCHEMA "${firstSchema}"`);
    await admin.query(`CREATE SCHEMA "${failureSchema}"`);
    first = createSource(target, firstSchema);
    failure = createSource(target, failureSchema, [FailingMigration1796200000001]);
    await Promise.all([first.initialize(), failure.initialize()]);
  }, 60_000);

  afterAll(async () => {
    if (first?.isInitialized) await first.destroy();
    if (failure?.isInitialized) await failure.destroy();
    if (admin) {
      await admin.query(`DROP SCHEMA IF EXISTS "${firstSchema}" CASCADE`);
      await admin.query(`DROP SCHEMA IF EXISTS "${failureSchema}" CASCADE`);
      await admin.end();
    }
  }, 60_000);

  it('首次迁移创建全部表与关键约束', async () => {
    const applied = await first.runMigrations();
    expect(applied.map(item => item.name)).toEqual([
      'InitMultiplayer1796200000000',
      'AdminConsole1796300000000',
    ]);

    const tables = await admin.query<{ table_name: string }>(
      'SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY table_name',
      [firstSchema]
    );
    const tableNames = tables.rows.map(row => row.table_name);
    expect(tableNames).toEqual([
      'admin_audit_logs',
      'admin_sessions',
      'admin_users',
      'game_actions',
      'game_participants',
      'games',
      'guest_sessions',
      'guests',
      'migrations',
      'rooms',
    ]);
    // 关键业务表必须存在，避免后续迁移改动误删或改名。
    expect(tableNames).toEqual(
      expect.arrayContaining([
        'rooms',
        'games',
        'game_actions',
        'guests',
        'guest_sessions',
        'game_participants',
        'admin_users',
        'admin_sessions',
        'admin_audit_logs',
      ])
    );

    const constraints = await admin.query<{ conname: string }>(
      `SELECT conname FROM pg_constraint WHERE connamespace = (SELECT oid FROM pg_namespace WHERE nspname = $1)`,
      [firstSchema]
    );
    const names = constraints.rows.map(row => row.conname);
    expect(names).toEqual(
      expect.arrayContaining([
        'games_seed_range',
        'games_state_presence',
        'games_ended_at_presence',
        'rooms_code_charset',
      ])
    );

    const indexes = await admin.query<{ indexname: string }>(
      'SELECT indexname FROM pg_indexes WHERE schemaname = $1',
      [firstSchema]
    );
    expect(indexes.rows.map(row => row.indexname)).toEqual(
      expect.arrayContaining([
        'uq_rooms_code',
        'uq_guest_sessions_token_hash',
        'uq_games_room_no',
        'uq_games_one_playing',
        'uq_game_actions_request',
      ])
    );
  }, 60_000);

  it('重复执行迁移不产生新变更', async () => {
    const applied = await first.runMigrations();
    expect(applied).toEqual([]);
    const rows = await first.query('SELECT count(*)::int AS total FROM migrations');
    expect(rows[0].total).toBe(2);
  }, 30_000);

  it('迁移失败时整体回滚，不留下部分表', async () => {
    await expect(failure.runMigrations()).rejects.toThrow('migration-boom');
    const tables = await admin.query<{ table_name: string }>(
      'SELECT table_name FROM information_schema.tables WHERE table_schema = $1',
      [failureSchema]
    );
    expect(tables.rows.map(row => row.table_name)).not.toContain('probe_partial');
  }, 30_000);

  it('迁移后的列结构、可空性与实体定义一致', async () => {
    const source = new DataSource({
      type: 'postgres',
      url: target.url,
      extra: { options: `-c search_path=${firstSchema}` },
      entities: [GuestEntity, GuestSessionEntity, RoomEntity, GameEntity, GameActionEntity],
      synchronize: false,
    });
    await source.initialize();
    try {
      for (const entity of [GuestEntity, GuestSessionEntity, RoomEntity, GameEntity, GameActionEntity]) {
        const metadata = source.getMetadata(entity);
        const actual = await admin.query<{ column_name: string; is_nullable: string }>(
          'SELECT column_name, is_nullable FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 ORDER BY column_name',
          [firstSchema, metadata.tableName]
        );
        const expectedColumns = metadata.columns
          .map(column => column.databaseName)
          .sort();
        expect(actual.rows.map(row => row.column_name)).toEqual(expectedColumns);
        for (const column of metadata.columns) {
          const row = actual.rows.find(item => item.column_name === column.databaseName);
          expect(row?.is_nullable).toBe(column.isNullable ? 'YES' : 'NO');
        }
      }
    } finally {
      await source.destroy();
    }
  }, 60_000);
});
