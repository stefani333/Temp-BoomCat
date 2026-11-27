import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  connectSocket,
  fetchWithRetry,
  isPortClosed,
  startServer,
  stopServer,
  type RunningServer,
} from './helpers';

/**
 * D3：真实进程 + 真实端口 + 真实 Socket.IO 客户端连接，不使用任何 mock。
 * 测试结束后必须确认客户端已断开、应用进程已退出、端口已释放。
 */
describe('game-server Socket.IO 真实连接', () => {
  let server: RunningServer;

  beforeAll(async () => {
    server = await startServer({
      BOMBCAT_DB_HOST: '127.0.0.1',
      BOMBCAT_DB_PORT: '1',
      BOMBCAT_DB_CONNECT_TIMEOUT_MS: '1000',
      BOMBCAT_LOG_DIR: join(process.cwd(), 'logs'),
    });
  }, 30_000);

  afterAll(async () => {
    await stopServer(server, 'SIGTERM');
  });

  it('HTTP 健康检查在真实端口可用', async () => {
    const response = await fetchWithRetry(`${server.baseUrl}/healthz`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string };
    expect(body.status).toBe('ok');
  }, 20_000);

  it('Socket.IO 客户端可连接同一 HTTP 端口并正常断开', async () => {
    const probe = await connectSocket(server.baseUrl);
    expect(probe.connected).toBe(true);
    expect(probe.id.length).toBeGreaterThan(0);
    const disconnected = await probe.disconnect();
    expect(disconnected).toBe(true);
  }, 20_000);

  it('连接断开后同一端口仍可继续接受新连接', async () => {
    const probe = await connectSocket(server.baseUrl);
    expect(probe.connected).toBe(true);
    await probe.disconnect();
  }, 20_000);

  it('停止服务后端口释放且无残留进程', async () => {
    const exitCode = await stopServer(server, 'SIGTERM');
    expect(exitCode).toBe(0);
    expect(server.child.pid).toBeDefined();
    const closed = await isPortClosed(server.port);
    expect(closed).toBe(true);

    // stopServer 已等待退出事件，此处直接读退出状态，避免错过已触发的事件。
    const stillAlive =
      server.child.exitCode === null &&
      server.child.signalCode === null;
    expect(stillAlive).toBe(false);
  }, 20_000);
});
