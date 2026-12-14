import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, stopServer, type RunningServer } from './helpers';
import { createGuest, RoomClient, waitReady, waitUntil } from './multiplayer-test-client';

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

describe('再来一局发起资格', () => {
  let server: RunningServer;
  const clients: RoomClient[] = [];

  beforeAll(async () => {
    server = await startServer({
      NODE_ENV: 'test',
      BOMBCAT_STORE: 'memory',
      BOMBCAT_LOG_DIR: '/tmp/boomcat-rematch-logs',
    });
    await waitReady(server.baseUrl);
  }, 40_000);

  afterAll(async () => {
    for (const client of clients) client.close();
    await stopServer(server, 'SIGTERM');
  }, 30_000);

  async function client(): Promise<RoomClient> {
    const instance = new RoomClient(server.baseUrl, await createGuest(server.baseUrl), 'rematch');
    clients.push(instance);
    await instance.ready();
    return instance;
  }

  /** 创建一间等待中的房间并让所有人准备、开局、打完整局，返回 finished 房间。 */
  async function finishedRoom(count = 2): Promise<{
    host: RoomClient;
    others: RoomClient[];
    roomCode: string;
    winnerPlayerId: string | null;
  }> {
    const host = await client();
    const created = await host.emit('room.create', { targetPlayerCount: count, nickname: '房主' });
    expect(created.ok).toBe(true);
    const roomCode = created.data.room.roomCode;
    const others: RoomClient[] = [];
    for (let index = 1; index < count; index += 1) {
      const member = await client();
      expect((await member.emit('room.join', { roomCode, nickname: `玩家${index}` })).ok).toBe(true);
      others.push(member);
    }
    const all = [host, ...others];
    await waitUntil(() => host.room?.members.length === count, 5_000, '玩家到齐');
    for (const member of all) {
      expect((await member.emit('room.ready', { ready: true })).ok).toBe(true);
    }
    await waitUntil(
      () => host.room?.members.every((member: any) => member.isReady),
      5_000,
      '全员准备'
    );
    expect((await host.emit('room.start')).ok).toBe(true);
    await waitUntil(() => all.every(member => member.view), 8_000, '全部收到视图');

    const deadline = Date.now() + 40_000;
    while (host.room?.status !== 'finished' && Date.now() < deadline) {
      for (const member of all) await member.drive();
      await sleep(20);
    }
    expect(host.room?.status).toBe('finished');
    await waitUntil(
      () => others.every(member => member.room?.status === 'finished'),
      8_000,
      '全部看到结束状态'
    );
    return {
      host,
      others,
      roomCode,
      winnerPlayerId: host.room?.lastGame?.winnerPlayerId ?? null,
    };
  }

  it('上一局失败者（非房主）可以发起再来一局，回到原房间等待且不直接开局', async () => {
    const { host, others, roomCode, winnerPlayerId } = await finishedRoom(3);
    const actor = others.find(member => member.guest.guestId !== winnerPlayerId) ?? others[0];
    const before = actor.room;

    const ack = await actor.emit('room.rematch');
    expect(ack.ok).toBe(true);
    expect(ack.data.room.status).toBe('waiting');
    expect(ack.data.room.roomId).toBe(before.roomId);
    expect(ack.data.room.roomCode).toBe(roomCode);
    expect(ack.data.room.ownerPlayerId).toBe(host.guest.guestId);
    expect(ack.data.room.members.map((member: any) => member.seat)).toEqual([1, 2, 3]);
    expect(ack.data.room.members.map((member: any) => member.joinSequence)).toEqual([1, 2, 3]);
    expect(ack.data.room.members.every((member: any) => !member.isReady)).toBe(true);

    // 不直接开始下一局：全员停留在等待状态，没有新的对局视图。
    await waitUntil(
      () => [host, ...others].every(member => member.room?.status === 'waiting'),
      5_000,
      '全员回到等待房间'
    );
    expect(host.room.roomCode).toBe(roomCode);

    // 房主此时重复发起按幂等成功处理，不产生第二次状态转换。
    const repeat = await host.emit('room.rematch');
    expect(repeat.ok).toBe(true);
    expect(repeat.data.room.roomVersion).toBe(ack.data.room.roomVersion);
  }, 90_000);

  it('上一局胜利者也可以发起再来一局', async () => {
    const { host, others, winnerPlayerId } = await finishedRoom(2);
    const winner = [host, ...others].find(member => member.guest.guestId === winnerPlayerId) ?? host;
    const ack = await winner.emit('room.rematch');
    expect(ack.ok).toBe(true);
    expect(ack.data.room.status).toBe('waiting');
    expect(ack.data.room.members).toHaveLength(2);
  }, 90_000);

  it('多人几乎同时发起再来一局只产生一次状态转换', async () => {
    const { host, others } = await finishedRoom(3);
    const all = [host, ...others];
    const acks = await Promise.all(all.map(member => member.emit('room.rematch')));
    for (const ack of acks) {
      expect(ack.ok).toBe(true);
      expect(ack.data.room.status).toBe('waiting');
    }
    // 三次并发请求返回同一房间版本，说明只发生了一次 finished -> waiting 转换。
    const versions = new Set(acks.map(ack => ack.data.room.roomVersion));
    expect(versions.size).toBe(1);
    expect(new Set(acks.map(ack => ack.data.room.roomId))).toEqual(new Set([host.room.roomId]));
  }, 90_000);
});
