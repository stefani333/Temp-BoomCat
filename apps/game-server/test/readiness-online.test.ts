import { existsSync, readFileSync } from 'fs';
import { Client } from 'pg';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fetchWithRetry, startServer, stopServer, type RunningServer } from './helpers';

const envFile = join(process.cwd(), '.env.local');

function readLocalEnv(): Record<string, string> {
  if (!existsSync(envFile)) {
    return {};
  }
  return readFileSync(envFile, 'utf8')
    .split('\n')
    .filter(line => line.trim() && !line.trim().startsWith('#'))
    .reduce<Record<string, string>>((acc, line) => {
      const index = line.indexOf('=');
      if (index > 0) {
        acc[line.slice(0, index).trim()] = line.slice(index + 1).trim();
      }
      return acc;
    }, {});
}

const localEnv = readLocalEnv();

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
 * 数据库不可达时整组跳过，不阻塞无数据库环境。
 */
describe('game-server 数据库可用时的就绪检查', () => {
  let server: RunningServer | null = null;

  beforeAll(async () => {
    if (!(await isDatabaseReachable())) {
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
