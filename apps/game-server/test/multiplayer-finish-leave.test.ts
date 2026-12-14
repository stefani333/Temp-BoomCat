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
const nextRequestId = (): string => `m7-${Date.now()}-${sequence++}`;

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

class Probe {
  room: any = null;
  view: any = null;
  socket: Socket;
  acting = false;
  actedVersion = -1;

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
      this.room = null;
    });
    this.socket.on('game.view', (payload: any) => {
      if (payload?.data) this.view = payload.data;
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

  async drive(): Promise<void> {
    const view = this.view;
    if (!view || view.phase !== 'playing' || this.acting) return;
    if (this.actedVersion >= view.stateVersion) return;
    let action: Record<string, unknown> | null = null;
    if (view.pending) {
      const pending = view.pending;
      if (pending.awaiting === 'counter' && pending.counterResponderId === this.guest.guestId) {
        action = { type: 'RESPOND_COUNTER', useNope: false };
      } else if (
        pending.awaiting === 'favorGive' &&
        pending.targetPlayerId === this.guest.guestId &&
        view.myHand[0]
      ) {
        action = { type: 'CHOOSE_FAVOR_CARD', cardId: view.myHand[0].id };
      } else if (
        pending.awaiting === 'seeFutureAck' &&
        pending.sourcePlayerId === this.guest.guestId
      ) {
        action = { type: 'ACK_SEE_FUTURE' };
      } else if (
        pending.awaiting === 'bombDecision' &&
        pending.sourcePlayerId === this.guest.guestId
      ) {
        action = {
          type: 'RESOLVE_BOMB',
          useDefuse: view.myHand.some((card: { type: string }) => card.type === 'defuse'),
        };
      } else if (
        pending.awaiting === 'bombInsert' &&
        pending.sourcePlayerId === this.guest.guestId
      ) {
        action = { type: 'CHOOSE_BOMB_INSERT', index: 0 };
      }
    } else if (view.isMyTurn && view.canAct) {
      action = { type: 'DRAW_CARD' };
    }
    if (!action) return;
    this.acting = true;
    this.actedVersion = view.stateVersion;
    try {
      const ack = await this.emit('game.action', { baseStateVersion: view.stateVersion, action });
      if (!ack.ok) this.actedVersion = -1;
    } finally {
      this.acting = false;
    }
  }
}

describe('结束对局后返回大厅', () => {
  let server: RunningServer;
  const probes: Probe[] = [];

  beforeAll(async () => {
    server = await startServer({
      NODE_ENV: 'test',
      BOMBCAT_STORE: 'memory',
      BOMBCAT_LOG_DIR: '/tmp/boomcat-m7-logs',
    });
    await waitReady(server.baseUrl);
  }, 40_000);

  afterAll(async () => {
    for (const probe of probes) probe.close();
    await stopServer(server, 'SIGTERM');
  }, 30_000);

  async function setupFinishedRoom(count = 2): Promise<{ host: Probe; others: Probe[] }> {
    const host = new Probe(server.baseUrl, await createGuest(server.baseUrl));
    probes.push(host);
    await host.ready();
    const created = await host.emit('room.create', { targetPlayerCount: count, nickname: '房主' });
    expect(created.ok).toBe(true);
    const roomCode = created.data.room.roomCode;
    const others: Probe[] = [];
    for (let index = 1; index < count; index += 1) {
      const member = new Probe(server.baseUrl, await createGuest(server.baseUrl));
      probes.push(member);
      await member.ready();
      const joined = await member.emit('room.join', { roomCode, nickname: `玩家${index}` });
      expect(joined.ok).toBe(true);
      others.push(member);
    }
    const all = [host, ...others];
    await waitUntil(() => host.room?.members.length === count, 5_000, '玩家到齐');
    for (const member of all) await member.emit('room.ready', { ready: true });
    expect((await host.emit('room.start')).ok).toBe(true);
    await waitUntil(() => all.every(member => member.view), 8_000, '全部收到视图');

    const deadline = Date.now() + 40_000;
    while (host.room?.status !== 'finished' && Date.now() < deadline) {
      for (const member of all) await member.drive();
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    expect(host.room?.status).toBe('finished');
    await waitUntil(
      () => others.every(member => member.room?.status === 'finished'),
      8_000,
      '全部看到结束状态'
    );
    return { host, others };
  }

  it('双方分别返回大厅，重复离房按幂等成功处理', async () => {
    const { host, others } = await setupFinishedRoom();
    const second = others[0];

    const hostLeave = await host.emit('room.leave');
    expect(hostLeave.ok).toBe(true);
    expect(hostLeave.data.room.status).toBe('finished');
    expect(hostLeave.data.room.ownerPlayerId).toBe(second.guest.guestId);
    expect(hostLeave.data.room.members.map((member: any) => member.playerId)).toEqual([
      second.guest.guestId,
    ]);

    const secondLeave = await second.emit('room.leave');
    expect(secondLeave.ok).toBe(true);
    expect(secondLeave.data.room.status).toBe('dissolved');

    // 房间已解散后连接绑定被释放，再次离房必须按成功处理，而不是 NOT_IN_ROOM。
    const again = await second.emit('room.leave');
    expect(again.ok).toBe(true);
    expect(again.data.room).toBeNull();
  }, 90_000);

  it('一方返回大厅后，另一方仍可再来一局', async () => {
    const { host, others } = await setupFinishedRoom(3);
    const survivor = others[0];
    expect((await host.emit('room.leave')).ok).toBe(true);

    const rematch = await survivor.emit('room.rematch');
    expect(rematch.ok).toBe(true);
    expect(rematch.data.room.status).toBe('waiting');
    expect(rematch.data.room.ownerPlayerId).toBe(survivor.guest.guestId);
    expect(rematch.data.room.members).toHaveLength(2);
  }, 90_000);

  it('断线重连后仍能返回大厅', async () => {
    const { host, others } = await setupFinishedRoom();
    const second = others[0];
    host.close();
    await new Promise(resolve => setTimeout(resolve, 300));

    const reconnected = new Probe(server.baseUrl, host.guest);
    probes.push(reconnected);
    await reconnected.ready();
    const leave = await reconnected.emit('room.leave');
    expect(leave.ok).toBe(true);
    expect(leave.data.room.status).toBe('finished');
    expect((await second.emit('room.leave')).ok).toBe(true);
  }, 90_000);
});
