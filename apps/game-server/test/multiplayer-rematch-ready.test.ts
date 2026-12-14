import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, stopServer, type RunningServer } from './helpers';
import { createGuest, RoomClient, waitReady, waitUntil } from './multiplayer-test-client';

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

describe('准备与开局的请求超时与幂等', () => {
  let server: RunningServer;
  const clients: RoomClient[] = [];

  beforeAll(async () => {
    server = await startServer({
      NODE_ENV: 'test',
      BOMBCAT_STORE: 'memory',
      BOMBCAT_LOG_DIR: '/tmp/boomcat-ready-start-logs',
    });
    await waitReady(server.baseUrl);
  }, 40_000);

  afterAll(async () => {
    for (const client of clients) client.close();
    await stopServer(server, 'SIGTERM');
  }, 30_000);

  async function client(): Promise<RoomClient> {
    const instance = new RoomClient(server.baseUrl, await createGuest(server.baseUrl), 'ready');
    clients.push(instance);
    await instance.ready();
    return instance;
  }

  it('准备请求：广播先于 ACK、可取消、ACK 丢失后可按权威状态恢复且重复提交幂等', async () => {
    const host = await client();
    const second = await client();
    const created = await host.emit('room.create', { targetPlayerCount: 2 });
    const roomCode = created.data.room.roomCode;
    expect((await second.emit('room.join', { roomCode })).ok).toBe(true);
    await waitUntil(() => host.room?.members.length === 2, 5_000, '两人到齐');

    // 广播先于 ACK，且两者携带同一房间版本。
    const order: string[] = [];
    let broadcastVersion = -1;
    second.socket.once('room.updated', (payload: any) => {
      order.push('room.updated');
      broadcastVersion = payload?.data?.room?.roomVersion ?? -1;
    });
    const readyAck = await second.emit('room.ready', { ready: true });
    order.push('ack');
    expect(readyAck.ok).toBe(true);
    expect(order[0]).toBe('room.updated');
    expect(readyAck.data.room.roomVersion).toBe(broadcastVersion);

    // 正常取消准备。
    const cancel = await second.emit('room.ready', { ready: false });
    expect(cancel.ok).toBe(true);
    expect(
      cancel.data.room.members.find((member: any) => member.playerId === second.guest.guestId).isReady
    ).toBe(false);

    // 模拟 ACK 丢失：请求发出但不等待回包，服务端仍然执行成功。
    second.socket.emit('room.ready', {
      v: 1,
      type: 'room.ready',
      reqId: `lost-ack-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      payload: { ready: true },
    });
    await waitUntil(
      () => host.room?.members.some((member: any) => member.playerId === second.guest.guestId && member.isReady),
      5_000,
      '房主看到对方已准备'
    );

    // 客户端通过 room.sync 获取权威状态确认结果，而不是假设失败。
    const sync = await second.emit('room.sync');
    expect(sync.ok).toBe(true);
    const syncedMember = sync.data.room.members.find(
      (member: any) => member.playerId === second.guest.guestId
    );
    expect(syncedMember.isReady).toBe(true);

    // 重复提交同一目标值幂等：不翻转状态、不提升版本。
    const repeat = await second.emit('room.ready', { ready: true });
    expect(repeat.ok).toBe(true);
    expect(repeat.data.room.roomVersion).toBe(sync.data.room.roomVersion);
    expect(
      repeat.data.room.members.find((member: any) => member.playerId === second.guest.guestId).isReady
    ).toBe(true);
  }, 90_000);

  it('并发与重复开局只创建一局，重试返回同一 gameId；非法开局返回明确业务错误', async () => {
    const host = await client();
    const second = await client();
    const created = await host.emit('room.create', { targetPlayerCount: 2 });
    const roomCode = created.data.room.roomCode;
    expect((await second.emit('room.join', { roomCode })).ok).toBe(true);
    await waitUntil(() => host.room?.members.length === 2, 5_000, '两人到齐');

    // 条件不足：业务错误码明确，与网络超时可区分。
    const notReady = await host.emit('room.start');
    expect(notReady.ok).toBe(false);
    expect(notReady.code).toBe('NOT_READY');

    expect((await host.emit('room.ready', { ready: true })).ok).toBe(true);
    expect((await second.emit('room.ready', { ready: true })).ok).toBe(true);
    await waitUntil(
      () => host.room?.members.every((member: any) => member.isReady),
      5_000,
      '全员准备'
    );

    const nonHost = await second.emit('room.start');
    expect(nonHost.ok).toBe(false);
    expect(nonHost.code).toBe('NOT_HOST');

    // 两个开局请求并发到达：都成功且指向同一局。
    const [first, concurrent] = await Promise.all([
      host.emit('room.start'),
      host.emit('room.start'),
    ]);
    expect(first.ok).toBe(true);
    expect(concurrent.ok).toBe(true);
    expect(concurrent.data.gameId).toBe(first.data.gameId);
    expect(concurrent.data.stateVersion).toBe(first.data.stateVersion);

    // ACK 丢失后的再次重试同样幂等，不会创建第二局。
    const retry = await host.emit('room.start');
    expect(retry.ok).toBe(true);
    expect(retry.data.gameId).toBe(first.data.gameId);
    expect(retry.data.room.status).toBe('playing');

    // 对局中修改准备状态属于业务错误（不是网络超时），错误码明确。
    const readyInGame = await host.emit('room.ready', { ready: false });
    expect(readyInGame.ok).toBe(false);
    expect(readyInGame.code).toBe('ROOM_LOCKED');
  }, 90_000);

  it('断线重连后准备与开局恢复正常', async () => {
    const host = await client();
    const second = await client();
    const created = await host.emit('room.create', { targetPlayerCount: 2 });
    const roomCode = created.data.room.roomCode;
    expect((await second.emit('room.join', { roomCode })).ok).toBe(true);
    await waitUntil(() => host.room?.members.length === 2, 5_000, '两人到齐');

    host.close();
    await sleep(300);
    const reconnected = new RoomClient(server.baseUrl, host.guest, 'ready-again');
    clients.push(reconnected);
    await reconnected.ready();
    await waitUntil(() => reconnected.room?.members.length === 2, 8_000, '重连后恢复房间');
    // 房主掉线后房主身份按既有转移规则交给仍在线的玩家，重连回来的是普通成员。
    expect(reconnected.room.ownerPlayerId).toBe(second.guest.guestId);

    expect((await reconnected.emit('room.ready', { ready: true })).ok).toBe(true);
    expect((await second.emit('room.ready', { ready: true })).ok).toBe(true);
    await waitUntil(
      () => reconnected.room?.members.every((member: any) => member.isReady),
      5_000,
      '重连后双方准备'
    );
    const start = await second.emit('room.start');
    expect(start.ok).toBe(true);
    expect(start.data.room.status).toBe('playing');
  }, 90_000);
});
