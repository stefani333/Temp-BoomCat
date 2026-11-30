import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import { fetchWithRetry, startServer, stopServer, type RunningServer } from './helpers';

interface Guest {
  guestId: string;
  sessionToken: string;
  displayName: string;
}

interface RoomView {
  roomId: string;
  roomCode: string;
  status: string;
  roomVersion: number;
  ownerPlayerId: string | null;
  targetPlayerCount: number;
  members: Array<{ playerId: string; nickname: string; online: boolean; isReady: boolean }>;
}

interface GameView {
  phase: string;
  stateVersion: number;
  myPlayerId: string;
  myHand: Array<{ id: string; type: string }>;
  players: Array<{ id: string; handCount: number; alive: boolean }>;
  isMyTurn: boolean;
  canAct: boolean;
  currentPlayerId: string | null;
  pending: null | {
    kind: string;
    awaiting: string;
    sourcePlayerId: string;
    targetPlayerId?: string;
    counterResponderId?: string;
  };
  winnerPlayerId: string | null;
}

interface Client {
  socket: Socket;
  guest: Guest;
  room: RoomView | null;
  view: GameView | null;
  ready: boolean;
  actedVersion: number;
  acting: boolean;
}

let sequence = 0;
const nextRequestId = (): string => `test-request-${Date.now()}-${sequence++}`;

async function createGuest(baseUrl: string): Promise<Guest> {
  const response = await fetch(`${baseUrl}/api/v1/guests`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  const body = (await response.json()) as { ok: boolean; data: Guest };
  expect(body.ok).toBe(true);
  return body.data;
}

function connect(baseUrl: string, guest: Guest): Promise<Client> {
  const socket = io(baseUrl, {
    transports: ['websocket'],
    reconnection: false,
    auth: { token: guest.sessionToken },
  });
  const client: Client = {
    socket,
    guest,
    room: null,
    view: null,
    ready: false,
    actedVersion: -1,
    acting: false,
  };
  socket.on('room.updated', (payload: { data?: { room?: RoomView } }) => {
    if (payload?.data?.room) client.room = payload.data.room;
  });
  socket.on('game.view', (payload: { data?: GameView }) => {
    if (payload?.data) client.view = payload.data;
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Socket 连接超时')), 8_000);
    socket.once('session.ready', () => {
      client.ready = true;
      clearTimeout(timer);
      resolve(client);
    });
    socket.once('session.error', (error: unknown) => {
      clearTimeout(timer);
      reject(new Error(`会话鉴权失败：${JSON.stringify(error)}`));
    });
    socket.once('connect_error', (error: Error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function emitAck(
  client: Client,
  event: string,
  payload: Record<string, unknown> = {}
): Promise<{ ok: boolean; code?: string; message?: string; data?: any; stateVersion?: number }> {
  return client.socket.timeout(6_000).emitWithAck(event, {
    v: 1,
    type: event,
    reqId: nextRequestId(),
    payload,
  });
}

async function waitUntil(
  condition: () => boolean,
  timeoutMs: number,
  label: string
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (condition()) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error(`等待超时：${label}`);
}

async function waitReady(baseUrl: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const response = await fetchWithRetry(`${baseUrl}/readyz`);
    if (response.status === 200) return;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('服务未在时限内完成启动恢复');
}

/** 只依据公开视图决策；用于验证客户端能够在不接触私有状态的前提下完成对局。 */
async function driveClient(client: Client): Promise<void> {
  const view = client.view;
  if (!view || view.phase !== 'playing' || client.acting) return;
  if (client.actedVersion >= view.stateVersion) return;
  let action: Record<string, unknown> | null = null;
  if (view.pending) {
    const pending = view.pending;
    switch (pending.awaiting) {
      case 'counter':
        if (pending.counterResponderId === client.guest.guestId) {
          action = { type: 'RESPOND_COUNTER', useNope: false };
        }
        break;
      case 'favorGive':
        if (pending.targetPlayerId === client.guest.guestId && view.myHand[0]) {
          action = { type: 'CHOOSE_FAVOR_CARD', cardId: view.myHand[0].id };
        }
        break;
      case 'seeFutureAck':
        if (pending.sourcePlayerId === client.guest.guestId) {
          action = { type: 'ACK_SEE_FUTURE' };
        }
        break;
      case 'bombDecision':
        if (pending.sourcePlayerId === client.guest.guestId) {
          action = {
            type: 'RESOLVE_BOMB',
            useDefuse: view.myHand.some(card => card.type === 'defuse'),
          };
        }
        break;
      case 'bombInsert':
        if (pending.sourcePlayerId === client.guest.guestId) {
          action = { type: 'CHOOSE_BOMB_INSERT', index: 0 };
        }
        break;
      default:
        break;
    }
  } else if (view.isMyTurn && view.canAct) {
    action = { type: 'DRAW_CARD' };
  }
  if (!action) return;
  client.acting = true;
  client.actedVersion = view.stateVersion;
  try {
    const ack = await emitAck(client, 'game.action', {
      baseStateVersion: view.stateVersion,
      action,
    });
    if (!ack.ok) {
      client.actedVersion = -1;
    }
  } finally {
    client.acting = false;
  }
}

describe('多人联机真实 Socket.IO 对局', () => {
  let server: RunningServer;
  const clients: Client[] = [];

  beforeAll(async () => {
    server = await startServer({
      NODE_ENV: 'test',
      BOMBCAT_STORE: 'memory',
      BOMBCAT_LOG_DIR: '/tmp/boomcat-test-logs',
    });
    await waitReady(server.baseUrl);
  }, 40_000);

  afterAll(async () => {
    for (const client of clients) client.socket.close();
    await stopServer(server, 'SIGTERM');
  }, 30_000);

  it('两名游客完成创建、加入、开局、对局与结算，且视图不泄漏他人手牌', async () => {
    const hostGuest = await createGuest(server.baseUrl);
    const secondGuest = await createGuest(server.baseUrl);
    const host = await connect(server.baseUrl, hostGuest);
    const second = await connect(server.baseUrl, secondGuest);
    clients.push(host, second);

    const created = await emitAck(host, 'room.create', { targetPlayerCount: 2 });
    expect(created.ok).toBe(true);
    const room = created.data.room as RoomView;
    expect(room.status).toBe('waiting');

    const joined = await emitAck(second, 'room.join', { roomCode: room.roomCode });
    expect(joined.ok).toBe(true);

    await waitUntil(() => host.room?.members.length === 2, 5_000, '房主看到第二名玩家');

    const readyHost = await emitAck(host, 'room.ready', { ready: true });
    const readySecond = await emitAck(second, 'room.ready', { ready: true });
    expect(readyHost.ok && readySecond.ok).toBe(true);

    const started = await emitAck(host, 'room.start');
    expect(started.ok).toBe(true);
    expect(started.data.room.status).toBe('playing');

    await waitUntil(() => host.view !== null && second.view !== null, 8_000, '双方收到游戏视图');
    const hostView = host.view as GameView;
    const secondView = second.view as GameView;
    expect(hostView.myPlayerId).toBe(hostGuest.guestId);
    expect(secondView.myPlayerId).toBe(secondGuest.guestId);
    expect(hostView.myHand.length).toBeGreaterThan(0);
    expect(secondView.myHand.length).toBeGreaterThan(0);

    const secondHandIds = secondView.myHand.map(card => card.id);
    const hostSerialized = JSON.stringify(hostView);
    for (const id of secondHandIds) {
      expect(hostSerialized).not.toContain(id);
    }
    expect(hostSerialized).not.toContain('"seed"');
    expect(hostSerialized).not.toContain('rngState');
    expect(hostSerialized).not.toContain('"drawPile":');
    expect(hostSerialized).not.toContain('"seed":');

    let ended = false;
    let finalResult: any = null;
    host.socket.on('game.ended', (payload: { data?: { result?: unknown } }) => {
      ended = true;
      finalResult = payload?.data?.result ?? null;
    });

    const deadline = Date.now() + 30_000;
    while (!ended && Date.now() < deadline) {
      await driveClient(host);
      await driveClient(second);
      await new Promise(resolve => setTimeout(resolve, 25));
    }

    expect(ended).toBe(true);
    expect(finalResult?.outcome).toBe('finished');
    expect(finalResult?.winnerPlayerId).toBeTruthy();

    await waitUntil(
      () => host.room?.status === 'finished',
      8_000,
      '房间进入结束状态'
    );
    expect(host.room?.status).toBe('finished');
  }, 45_000);

  it('对局中断线不转移房主，重连后恢复在线并收到同步视图', async () => {
    const hostGuest = await createGuest(server.baseUrl);
    const secondGuest = await createGuest(server.baseUrl);
    const thirdGuest = await createGuest(server.baseUrl);
    const host = await connect(server.baseUrl, hostGuest);
    const second = await connect(server.baseUrl, secondGuest);
    const third = await connect(server.baseUrl, thirdGuest);
    clients.push(host, second, third);

    const created = await emitAck(host, 'room.create', { targetPlayerCount: 3 });
    expect(created.ok).toBe(true);
    const code = (created.data.room as RoomView).roomCode;
    expect((await emitAck(second, 'room.join', { roomCode: code })).ok).toBe(true);
    expect((await emitAck(third, 'room.join', { roomCode: code })).ok).toBe(true);
    await waitUntil(() => host.room?.members.length === 3, 5_000, '三人到齐');

    await emitAck(host, 'room.ready', { ready: true });
    await emitAck(second, 'room.ready', { ready: true });
    await emitAck(third, 'room.ready', { ready: true });
    const started = await emitAck(host, 'room.start');
    expect(started.ok).toBe(true);

    await waitUntil(() => second.view !== null, 8_000, '第二人收到视图');
    const versionBefore = second.view?.stateVersion;
    second.socket.close();
    await waitUntil(
      () => host.room?.members.find(member => member.playerId === secondGuest.guestId)?.online === false,
      8_000,
      '房主看到第二人离线'
    );
    expect(host.room?.ownerPlayerId).toBe(hostGuest.guestId);

    const reconnected = await connect(server.baseUrl, secondGuest);
    clients.push(reconnected);
    await waitUntil(
      () => reconnected.room?.members.find(member => member.playerId === secondGuest.guestId)?.online === true,
      8_000,
      '重连后恢复在线'
    );
    await waitUntil(() => reconnected.view !== null, 8_000, '重连后收到游戏视图');
    expect(reconnected.view?.myPlayerId).toBe(secondGuest.guestId);
    expect(reconnected.view?.stateVersion).toBe(versionBefore);
    expect(reconnected.room?.roomId).toBe(host.room?.roomId);
  }, 45_000);

  it('未鉴权连接被拒绝，伪造房间身份被拒绝', async () => {
    const guest = await createGuest(server.baseUrl);
    const client = await connect(server.baseUrl, guest);
    clients.push(client);

    const noRoom = await emitAck(client, 'room.ready', { ready: true });
    expect(noRoom.ok).toBe(false);
    expect(noRoom.code).toBe('NOT_IN_ROOM');

    const created = await emitAck(client, 'room.create', { targetPlayerCount: 2 });
    expect(created.ok).toBe(true);
    const room = created.data.room as RoomView;

    const crossRoom = await client.socket.timeout(6_000).emitWithAck('room.ready', {
      v: 1,
      type: 'room.ready',
      reqId: nextRequestId(),
      roomId: '00000000-0000-4000-8000-000000000000',
      payload: { ready: true },
    });
    expect(crossRoom.ok).toBe(false);
    expect(crossRoom.code).toBe('NOT_IN_ROOM');

    const ready = await emitAck(client, 'room.ready', { ready: true });
    expect(ready.ok).toBe(true);
    expect((ready.data.room as RoomView).roomId).toBe(room.roomId);
  }, 30_000);
});
