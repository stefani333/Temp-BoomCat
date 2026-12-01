import { existsSync, readFileSync } from 'fs';
import { Client } from 'pg';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fetchWithRetry, startServer, stopServer, type RunningServer } from './helpers';
import { isTestDatabaseName } from '../src/db/database-guard';

const envFile = join(process.cwd(), '.env.local');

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

// 只对独立测试库执行在线校验：即便本机开发库可达，也不拿开发库做断言或写入。
function isTestDatabase(): boolean {
  return isTestDatabaseName(localEnv.BOMBCAT_DB_NAME);
}

async function isDatabaseReachable(): Promise<boolean> {
  if (!localEnv.BOMBCAT_DB_HOST) {
    return false;
  }
  const client = new Client({
    host: localEnv.BOMBCAT_DB_HOST,
    port: Number(localEnv.BOMBCAT_DB_PORT ?? 5432),
    user: localEnv.BOMBCAT_DB_USER,
    password: localEnv.BOMBCAT_DB_PASSWORD,
    database: localEnv.BOMBCAT_DB_NAME,
    connectionTimeoutMillis: 2000,
  });
  try {
    await client.connect();
    await client.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

/**
 * D1/D2 运行时验证：数据库可用、NODE_ENV=development 时按本地凭据加载并判定就绪。
 * 仅当 BOMBCAT_TEST_DB_NAME 指向测试库且数据库可达时执行，否则整组跳过。
 */
describe('game-server 数据库可用时的就绪检查', () => {
  let server: RunningServer | null = null;

  beforeAll(async () => {
    if (!isTestDatabase() || !(await isDatabaseReachable())) {
      return;
    }
    server = await startServer({
      ...localEnv,
      NODE_ENV: 'development',
      BOMBCAT_LOG_DIR: join(process.cwd(), 'logs'),
    });
  }, 30_000);

  afterAll(async () => {
    if (server) {
      await stopServer(server, 'SIGKILL');
    }
  });

  it('healthz 返回 200', async context => {
    if (!server) {
      context.skip();
    }
    const response = await fetchWithRetry(`${server!.baseUrl}/healthz`);
    expect(response.status).toBe(200);
  }, 20_000);

  it('readyz 返回 200 且迁移三方一致', async context => {
    if (!server) {
      context.skip();
    }
    const response = await fetchWithRetry(`${server!.baseUrl}/readyz`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      status: string;
      checks: { database: string; migrations: string };
      migrations: { pending: string[]; unexpectedInDatabase: string[]; unlisted: string[] };
    };
    expect(body.status).toBe('ready');
    expect(body.checks.database).toBe('up');
    expect(body.checks.migrations).toBe('ok');
    expect(body.migrations.pending).toEqual([]);
    expect(body.migrations.unexpectedInDatabase).toEqual([]);
    expect(body.migrations.unlisted).toEqual([]);
  }, 20_000);
});
