import { existsSync } from 'fs';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fetchWithRetry, startServer, stopServer, type RunningServer } from './helpers';

const envFile = join(process.cwd(), '.env.local');

/**
 * D2 运行时验证：生产环境即使 .env.local 存在也不得加载。
 * 这里不传任何数据库环境变量，若生产误读本地文件，readyz 会连接成功而返回 200。
 */
describe('game-server 生产环境不加载本地凭据', () => {
  let server: RunningServer;

  beforeAll(async () => {
    server = await startServer({
      NODE_ENV: 'production',
      BOMBCAT_LOG_DIR: join(process.cwd(), 'logs'),
    });
  }, 30_000);

  afterAll(async () => {
    await stopServer(server, 'SIGTERM');
  });

  it.skipIf(!existsSync(envFile))('本地凭据文件存在（用于确证测试前提）', () => {
    expect(existsSync(envFile)).toBe(true);
  });

  it('healthz 返回 200', async () => {
    const response = await fetchWithRetry(`${server.baseUrl}/healthz`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string };
    expect(body.status).toBe('ok');
  }, 20_000);

  it('readyz 返回 503 且数据库不可用，说明未读取本地凭据', async () => {
    const response = await fetchWithRetry(`${server.baseUrl}/readyz`);
    expect(response.status).toBe(503);
    const body = (await response.json()) as {
      status: string;
      checks: { database: string; migrations: string };
      reason: string;
      migrations: unknown;
    };
    expect(body.status).toBe('not_ready');
    expect(body.checks.database).toBe('down');
    expect(body.reason).toBe('database_unavailable');
    expect(body.migrations).toBeNull();
  }, 20_000);

  it('收到 SIGTERM 后退出且退出码为 0', async () => {
    const code = await stopServer(server, 'SIGTERM');
    expect(code).toBe(0);
  }, 20_000);
});

/**
 * NODE_ENV 缺失时按生产处理，同样不得读取本地凭据。
 */
describe('game-server NODE_ENV 缺失时的安全默认', () => {
  let server: RunningServer;

  beforeAll(async () => {
    const { NODE_ENV: _omitted, ...rest } = process.env;
    server = await startServer({
      ...Object.fromEntries(
        Object.entries(rest).filter(([, value]) => value !== undefined)
      ),
      NODE_ENV: '',
      BOMBCAT_LOG_DIR: join(process.cwd(), 'logs'),
    });
  }, 30_000);

  afterAll(async () => {
    await stopServer(server, 'SIGTERM');
  });

  it('readyz 返回 503 且数据库不可用', async () => {
    const response = await fetchWithRetry(`${server.baseUrl}/readyz`);
    expect(response.status).toBe(503);
    const body = (await response.json()) as { reason: string };
    expect(body.reason).toBe('database_unavailable');
  }, 20_000);
});
