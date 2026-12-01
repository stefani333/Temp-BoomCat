import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { Client } from 'pg';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fetchWithRetry, startServer, stopServer, type RunningServer } from './helpers';
import { isTestDatabaseName } from '../src/db/database-guard';

const envFile = join(process.cwd(), '.env.local');
const probeMigrationFile = join(process.cwd(), 'dist/migration/1795799999000-probe-unlisted.js');
const phantomName = 'PhantomProbe1795799999999';

function readLocalEnv(): Record<string, string> {
  if (!existsSync(envFile)) {
    return {};
  }
  const parsed = readFileSync(envFile, 'utf8')
    .split('\n')
    .filter(line => line.trim() && !line.trim().startsWith('#'))
    .reduce<Record<string, string>>((acc, line) => {
      const index = line.indexOf('=');
      if (index > 0) {
        acc[line.slice(0, index).trim()] = line.slice(index + 1).trim();
      }
      return acc;
    }, {});
  // 自动化验证优先使用独立测试库，避免 readiness/drift 用例读写开发库。
  const testDbName = process.env.BOMBCAT_TEST_DB_NAME;
  if (testDbName) {
    parsed.BOMBCAT_DB_NAME = testDbName;
  }
  return parsed;
}

const localEnv = readLocalEnv();

// 只对独立测试库执行在线校验：drift 用例会写入并删除 migrations 探针行，不允许落到开发库。
function isTestDatabase(): boolean {
  return isTestDatabaseName(localEnv.BOMBCAT_DB_NAME);
}

async function withDatabase<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({
    host: localEnv.BOMBCAT_DB_HOST,
    port: Number(localEnv.BOMBCAT_DB_PORT ?? 5432),
    user: localEnv.BOMBCAT_DB_USER,
    password: localEnv.BOMBCAT_DB_PASSWORD,
    database: localEnv.BOMBCAT_DB_NAME,
    connectionTimeoutMillis: 2000,
  });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function databaseReachable(): Promise<boolean> {
  if (!localEnv.BOMBCAT_DB_HOST) {
    return false;
  }
  try {
    await withDatabase(client => client.query('SELECT 1'));
    return true;
  } catch {
    return false;
  }
}

/**
 * D1 运行时验证：迁移文件已加载但未登记到 EXPECTED_MIGRATIONS。
 * 只在 dist 放置探针文件，不落库、不改源码，测试后删除。
 */
describe('game-server 迁移文件未登记时的就绪检查', () => {
  let server: RunningServer;

  beforeAll(async () => {
    // 无正式迁移时 tsc 不会产出 dist/migration 目录，探针文件需要先确保目录存在。
    mkdirSync(join(process.cwd(), 'dist/migration'), { recursive: true });
    writeFileSync(
      probeMigrationFile,
      [
        '"use strict";',
        'Object.defineProperty(exports, "__esModule", { value: true });',
        'class ProbeUnlisted1795799999000 {',
        '  constructor() { this.name = "ProbeUnlisted1795799999000"; }',
        '  async up() {}',
        '  async down() {}',
        '}',
        'exports.ProbeUnlisted1795799999000 = ProbeUnlisted1795799999000;',
      ].join('\n'),
      'utf8'
    );

    server = await startServer({
      BOMBCAT_DB_HOST: '127.0.0.1',
      BOMBCAT_DB_PORT: '1',
      BOMBCAT_DB_CONNECT_TIMEOUT_MS: '1000',
      BOMBCAT_LOG_DIR: join(process.cwd(), 'logs'),
    });
  }, 30_000);

  afterAll(async () => {
    await stopServer(server, 'SIGTERM');
    rmSync(probeMigrationFile, { force: true });
  });

  it('数据库不可用时仍优先报告 database_unavailable', async () => {
    const response = await fetchWithRetry(`${server.baseUrl}/readyz`);
    expect(response.status).toBe(503);
    const body = (await response.json()) as { reason: string };
    expect(body.reason).toBe('database_unavailable');
  }, 20_000);

  it('数据库可用时报 migrations_unexpected 并列出未登记迁移', async context => {
    if (!isTestDatabase() || !(await databaseReachable())) {
      context.skip();
    }
    await stopServer(server, 'SIGTERM');
    server = await startServer({
      ...localEnv,
      NODE_ENV: 'development',
      BOMBCAT_LOG_DIR: join(process.cwd(), 'logs'),
    });

    const response = await fetchWithRetry(`${server.baseUrl}/readyz`);
    expect(response.status).toBe(503);
    const body = (await response.json()) as {
      checks: { migrations: string };
      reason: string;
      migrations: { pending: string[]; unexpectedInDatabase: string[]; unlisted: string[] };
    };
    expect(body.checks.migrations).toBe('unexpected');
    expect(body.reason).toBe('migrations_unexpected');
    expect(body.migrations.unlisted).toContain('ProbeUnlisted1795799999000');
    expect(body.migrations.pending).toEqual([]);
  }, 30_000);
});

/**
 * D1 运行时验证：数据库中已执行、但代码中已不存在的迁移。
 * 临时写入一行探针记录并在测试结束前删除，不触碰任何既有数据与表结构。
 */
describe('game-server 数据库存在未加载迁移时的就绪检查', () => {
  let server: RunningServer | null = null;
  let inserted = false;
  let baselineCount = 0;

  beforeAll(async () => {
    if (!isTestDatabase() || !(await databaseReachable())) {
      return;
    }
    await withDatabase(async client => {
      const count = await client.query('SELECT count(*)::int AS total FROM migrations');
      baselineCount = count.rows[0].total as number;
    });
    await withDatabase(client =>
      client.query('INSERT INTO migrations (timestamp, name) VALUES ($1, $2)', [
        1795799999999,
        phantomName,
      ])
    );
    inserted = true;
    server = await startServer({
      ...localEnv,
      NODE_ENV: 'development',
      BOMBCAT_LOG_DIR: join(process.cwd(), 'logs'),
    });
  }, 40_000);

  afterAll(async () => {
    if (server) {
      await stopServer(server, 'SIGTERM');
    }
    if (inserted) {
      await withDatabase(async client => {
        await client.query('DELETE FROM migrations WHERE name = $1', [phantomName]);
        const count = await client.query('SELECT count(*)::int AS total FROM migrations');
        expect(count.rows[0].total).toBe(baselineCount);
      });
    }
  });

  it('readyz 返回 503 且 reason 为 migrations_unexpected', async context => {
    if (!server) {
      context.skip();
    }
    const response = await fetchWithRetry(`${server!.baseUrl}/readyz`);
    expect(response.status).toBe(503);
    const body = (await response.json()) as {
      checks: { migrations: string };
      reason: string;
      migrations: { pending: string[]; unexpectedInDatabase: string[] };
    };
    expect(body.checks.migrations).toBe('unexpected');
    expect(body.reason).toBe('migrations_unexpected');
    expect(body.migrations.unexpectedInDatabase).toContain(phantomName);
    expect(body.migrations.pending).toEqual([]);
  }, 30_000);
});
