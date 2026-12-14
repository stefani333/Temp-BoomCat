import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, stopServer, type RunningServer } from './helpers';
import {
  createGuest,
  RoomClient,
  waitReady,
  waitUntil,
} from './multiplayer-test-client';

describe('被移出后重新加入', () => {
  let server: RunningServer;
  const clients: RoomClient[] = [];

  beforeAll(async () => {
    server = await startServer({
      NODE_ENV: 'test',
      BOMBCAT_STORE: 'memory',
      BOMBCAT_LOG_DIR: '/tmp/boomcat-removal-logs',
    });
    await waitReady(server.baseUrl);
  }, 40_000);

  afterAll(async () => {
    for (const client of clients) client.close();
    await stopServer(server, 'SIGTERM');
  }, 30_000);

  async function client(): Promise<RoomClient> {
    const instance = new RoomClient(server.baseUrl, await createGuest(server.baseUrl), 'remove');
    clients.push(instance);
    await instance.ready();
    return instance;
  }

  it('被移出者释放座位后可以重新加入，准备状态与加入序号按新成员重置', async () => {
    const host = await client();
    const second = await client();
    const created = await host.emit('room.create', { targetPlayerCount: 2 });
    const roomCode = created.data.room.roomCode;
    expect((await second.emit('room.join', { roomCode })).ok).toBe(true);
    await waitUntil(() => host.room?.members.length === 2, 5_000, '两人到齐');
    expect((await second.emit('room.ready', { ready: true })).ok).toBe(true);
    await waitUntil(
      () => host.room?.members.some((member: any) => member.isReady),
      5_000,
      '房主看到对方已准备'
    );

    expect((await host.emit('room.remove', { playerId: second.guest.guestId })).ok).toBe(true);
    await waitUntil(() => second.removed, 5_000, '被移除者收到通知');
    await waitUntil(() => host.room?.members.length === 1, 5_000, '座位释放');

    const rejoined = await second.emit('room.join', { roomCode, nickname: '炸弹二号' });
    expect(rejoined.ok).toBe(true);
    await waitUntil(() => host.room?.members.length === 2, 5_000, '重新加入后人数恢复');
    const member = host.room.members.find(
      (item: any) => item.playerId === second.guest.guestId
    );
    expect(member.nickname).toBe('炸弹二号');
    expect(member.isReady).toBe(false);
    expect(member.seat).toBe(2);
    expect(member.joinSequence).toBe(3);
  }, 60_000);
});
