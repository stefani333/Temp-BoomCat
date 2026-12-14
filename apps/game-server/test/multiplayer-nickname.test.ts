import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, stopServer, type RunningServer } from './helpers';
import {
  createGuest,
  RoomClient,
  waitReady,
  waitUntil,
} from './multiplayer-test-client';

describe('游客昵称边界', () => {
  let server: RunningServer;
  const clients: RoomClient[] = [];

  beforeAll(async () => {
    server = await startServer({
      NODE_ENV: 'test',
      BOMBCAT_STORE: 'memory',
      BOMBCAT_LOG_DIR: '/tmp/boomcat-nickname-logs',
    });
    await waitReady(server.baseUrl);
  }, 40_000);

  afterAll(async () => {
    for (const client of clients) client.close();
    await stopServer(server, 'SIGTERM');
  }, 30_000);

  async function client(): Promise<RoomClient> {
    const instance = new RoomClient(server.baseUrl, await createGuest(server.baseUrl), 'nick');
    clients.push(instance);
    await instance.ready();
    return instance;
  }

  it('两名玩家可以使用相同昵称，昵称首尾空格被裁剪', async () => {
    const host = await client();
    const second = await client();
    const third = await client();
    const created = await host.emit('room.create', { targetPlayerCount: 3, nickname: ' 房主甲 ' });
    expect(created.ok).toBe(true);
    expect(created.data.room.members[0].nickname).toBe('房主甲');
    const roomCode = created.data.room.roomCode;

    expect((await second.emit('room.join', { roomCode, nickname: '小炸弹' })).ok).toBe(true);
    expect((await third.emit('room.join', { roomCode, nickname: ' 小炸弹 ' })).ok).toBe(true);

    await waitUntil(() => host.room?.members.length === 3, 5_000, '三人到齐');
    const sameNamed = host.room.members.filter((member: any) => member.nickname === '小炸弹');
    expect(sameNamed).toHaveLength(2);
    expect(new Set(sameNamed.map((member: any) => member.playerId)).size).toBe(2);
  }, 60_000);
});
