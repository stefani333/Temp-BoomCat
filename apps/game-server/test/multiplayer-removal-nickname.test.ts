import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import { fetchWithRetry, startServer, stopServer, type RunningServer } from './helpers';

interface Guest {
  guestId: string;
  sessionToken: string;
}

interface Ack {
  ok: boolean;
  code?: string;
  message?: string;
  data?: any;
}

let sequence = 0;
const nextRequestId = (): string => `m8-${Date.now()}-${sequence++}`;

async function createGuest(baseUrl: string): Promise<Guest> {
  const response = await fetch(`${baseUrl}/api/v1/guests`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  const body = (await response.json()) as { ok: boolean; data: Guest };
  return body.data;
}

async function waitReady(baseUrl: string): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const response = await fetchWithRetry(`${baseUrl}/readyz`);
    if (response.status === 200) return;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('服务未就绪');
}

async function waitUntil(condition: () => boolean, timeoutMs: number, label: string): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (condition()) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error(`等待超时：${label}`);
}

class Client {
  room: any = null;
  removed = false;
  socket: Socket;

  constructor(baseUrl: string, public guest: Guest) {
    this.socket = io(baseUrl, {
      transports: ['websocket'],
      reconnection: false,
      auth: { token: guest.sessionToken },
    });
    this.socket.on('room.updated', (payload: any) => {
      if (payload?.data?.room) this.room = payload.data.room;
    });
    this.socket.on('room.dissolved', (payload: any) => {
      if (payload?.data?.room) this.room = payload.data.room;
    });
    this.socket.on('room.removed', () => {
      this.removed = true;
      this.room = null;
    });
  }

  ready(): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('连接超时')), 10_000);
      this.socket.once('session.ready', () => {
        clearTimeout(timer);
        resolve();
      });
      this.socket.once('session.error', (error: unknown) => {
        clearTimeout(timer);
        reject(new Error(JSON.stringify(error)));
      });
    });
  }

  async emit(event: string, payload: Record<string, unknown> = {}): Promise<Ack> {
    return this.socket.timeout(6_000).emitWithAck(event, {
      v: 1,
      type: event,
      reqId: nextRequestId(),
      payload,
    });
  }

  close(): void {
    this.socket.close();
  }
}

describe('昵称与房主移除', () => {
  let server: RunningServer;
  const clients: Client[] = [];

  beforeAll(async () => {
    server = await startServer({
      NODE_ENV: 'test',
      BOMBCAT_STORE: 'memory',
      BOMBCAT_LOG_DIR: '/tmp/boomcat-m8-logs',
    });
    await waitReady(server.baseUrl);
  }, 40_000);

  afterAll(async () => {
    for (const client of clients) client.close();
    await stopServer(server, 'SIGTERM');
  }, 30_000);

  async function client(): Promise<Client> {
    const instance = new Client(server.baseUrl, await createGuest(server.baseUrl));
    clients.push(instance);
    await instance.ready();
    return instance;
  }

  it('加入房间使用玩家输入昵称，重新加入后其他玩家看到新昵称', async () => {
    const host = await client();
    const second = await client();
    const created = await host.emit('room.create', { targetPlayerCount: 4, nickname: '房主甲' });
    expect(created.ok).toBe(true);
    const roomCode = created.data.room.roomCode;

    const joined = await second.emit('room.join', { roomCode, nickname: '小炸弹' });
    expect(joined.ok).toBe(true);
    await waitUntil(
      () => host.room?.members.some((member: any) => member.nickname === '小炸弹'),
      5_000,
      '房主看到新玩家昵称'
    );
    expect(
      host.room.members.find((member: any) => member.playerId === second.guest.guestId).nickname
    ).toBe('小炸弹');

    expect((await second.emit('room.leave')).ok).toBe(true);
    const rejoined = await second.emit('room.join', { roomCode, nickname: '炸弹二号' });
    expect(rejoined.ok).toBe(true);
    await waitUntil(
      () => host.room?.members.some((member: any) => member.nickname === '炸弹二号'),
      5_000,
      '房主看到改名后的昵称'
    );

    const tooLong = await (await client()).emit('room.join', {
      roomCode,
      nickname: '长'.repeat(30),
    });
    expect(tooLong.ok).toBe(false);
    expect(tooLong.code).toBe('INVALID_NICKNAME');
    expect(tooLong.message).toContain('总长度4–16');

    const autoNamed = await (await client()).emit('room.join', { roomCode });
    expect(autoNamed.ok).toBe(true);
    const autoMember = autoNamed.data.room.members.at(-1);
    expect(autoMember.nickname).toMatch(/^玩家[0-9A-F]{4}$/);
  }, 60_000);

  it('等待期房主可移除在线且已准备的玩家', async () => {
    const host = await client();
    const second = await client();
    const created = await host.emit('room.create', { targetPlayerCount: 2 });
    const roomCode = created.data.room.roomCode;
    expect((await second.emit('room.join', { roomCode })).ok).toBe(true);
    await waitUntil(() => host.room?.members.length === 2, 5_000, '两人到齐');
    expect((await second.emit('room.ready', { ready: true })).ok).toBe(true);
    await waitUntil(
      () => host.room?.members.some((member: any) => member.playerId === second.guest.guestId && member.isReady),
      5_000,
      '房主看到对方已准备'
    );

    const removed = await host.emit('room.remove', { playerId: second.guest.guestId });
    expect(removed.ok).toBe(true);
    expect(removed.data.room.members.map((member: any) => member.playerId)).toEqual([
      host.guest.guestId,
    ]);
    expect(removed.data.room.ownerPlayerId).toBe(host.guest.guestId);
    await waitUntil(() => second.removed, 5_000, '被移除者收到通知');
    // 绑定已被服务端释放，被移除者离房按幂等成功处理。
    const leave = await second.emit('room.leave');
    expect(leave.ok).toBe(true);
    expect(leave.data.room).toBeNull();
  }, 60_000);

  it('非房主不能移除，房主不能移除自己，对局中不可移除', async () => {
    const host = await client();
    const second = await client();
    const third = await client();
    const created = await host.emit('room.create', { targetPlayerCount: 3 });
    const roomCode = created.data.room.roomCode;
    expect((await second.emit('room.join', { roomCode })).ok).toBe(true);
    expect((await third.emit('room.join', { roomCode })).ok).toBe(true);
    await waitUntil(() => host.room?.members.length === 3, 5_000, '三人到齐');

    const byMember = await second.emit('room.remove', { playerId: third.guest.guestId });
    expect(byMember.ok).toBe(false);
    expect(byMember.code).toBe('NOT_HOST');

    const self = await host.emit('room.remove', { playerId: host.guest.guestId });
    expect(self.ok).toBe(false);
    expect(self.code).toBe('TARGET_NOT_REMOVABLE');

    expect((await host.emit('room.ready', { ready: true })).ok).toBe(true);
    expect((await second.emit('room.ready', { ready: true })).ok).toBe(true);
    expect((await third.emit('room.ready', { ready: true })).ok).toBe(true);
    expect((await host.emit('room.start')).ok).toBe(true);
    await waitUntil(() => host.room?.status === 'playing', 8_000, '进入对局');

    const duringGame = await host.emit('room.remove', { playerId: third.guest.guestId });
    expect(duringGame.ok).toBe(false);
    expect(duringGame.code).toBe('ROOM_LOCKED');
  }, 60_000);
});
