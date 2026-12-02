import { afterAll, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import { Client } from 'pg';
import { fetchWithRetry, startServer, stopServer, type RunningServer } from './helpers';
import { pgServerEnv, pgWriteTestsEnabled, resolvePgTestEnv, type PgTestEnv } from './postgres-test-support';

const env: PgTestEnv | null = resolvePgTestEnv();

interface Guest {
  guestId: string;
  sessionToken: string;
  displayName: string;
}

interface Probe {
  socket: Socket;
  guest: Guest;
  room: any;
  view: any;
}

let sequence = 0;
const nextRequestId = (): string => `m6-recovery-${Date.now()}-${sequence++}`;

async function createGuest(baseUrl: string): Promise<Guest> {
  const response = await fetch(`${baseUrl}/api/v1/guests`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ displayName: 'm6-recovery' }),
  });
  const body = (await response.json()) as { ok: boolean; data: Guest };
  expect(body.ok).toBe(true);
  return body.data;
}

function connect(baseUrl: string, guest: Guest): Promise<Probe> {
  const socket = io(baseUrl, {
    transports: ['websocket'],
    reconnection: false,
    auth: { token: guest.sessionToken },
  });
  const probe: Probe = { socket, guest, room: null, view: null };
  socket.on('room.updated', (payload: { data?: { room?: unknown } }) => {
    if (payload?.data?.room) probe.room = payload.data.room;
  });
  socket.on('game.view', (payload: { data?: unknown }) => {
    if (payload?.data) probe.view = payload.data;
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Socket 连接超时')), 10_000);
    socket.once('session.ready', () => {
      clearTimeout(timer);
      resolve(probe);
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

async function emitAck(probe: Probe, event: string, payload: Record<string, unknown> = {}): Promise<any> {
  return probe.socket.timeout(8_000).emitWithAck(event, {
    v: 1,
    type: event,
    reqId: nextRequestId(),
    payload,
  });
}

async function waitUntil(condition: () => boolean, timeoutMs: number, label: string): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (condition()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error(`等待超时：${label}`);
}

async function waitReady(baseUrl: string): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const response = await fetchWithRetry(`${baseUrl}/readyz`);
    if (response.status === 200) return;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('服务未在时限内完成启动恢复');
}

describe.skipIf(!pgWriteTestsEnabled || !env)('PostgreSQL 真实重启恢复', () => {
  const target = env as PgTestEnv;
  const sockets: Socket[] = [];
  let first: RunningServer | null = null;
  let second: RunningServer | null = null;
  let db: Client | null = null;
  let createdGuests: Guest[] = [];
  let roomId = '';

  afterAll(async () => {
    for (const socket of sockets) socket.close();
    if (first) await stopServer(first, 'SIGTERM');
    if (second) await stopServer(second, 'SIGTERM');
    if (db) {
      if (roomId) {
        await db.query('DELETE FROM game_actions WHERE room_id = $1', [roomId]);
        await db.query('DELETE FROM games WHERE room_id = $1', [roomId]);
        await db.query('DELETE FROM rooms WHERE id = $1', [roomId]);
      }
      for (const guest of createdGuests) {
        await db.query('DELETE FROM guest_sessions WHERE guest_id = $1', [guest.guestId]);
        await db.query('DELETE FROM guests WHERE id = $1', [guest.guestId]);
      }
      await db.end();
    }
  }, 60_000);

  it('停服重启后从 PostgreSQL 恢复房间与对局，并支持玩家重连同步视图', async () => {
    db = new Client({ connectionString: target.url });
    await db.connect();
    // 清理上一次失败运行可能遗留的标记房间，避免恢复阶段加载历史残留。
    await db.query(
      `DELETE FROM game_actions WHERE room_id IN (
         SELECT id FROM rooms WHERE snapshot->'state'->'players' @> '[{"nickname":"m6-recovery"}]'::jsonb
       )`
    );
    await db.query(
      `DELETE FROM games WHERE room_id IN (
         SELECT id FROM rooms WHERE snapshot->'state'->'players' @> '[{"nickname":"m6-recovery"}]'::jsonb
       )`
    );
    await db.query(
      `DELETE FROM rooms WHERE snapshot->'state'->'players' @> '[{"nickname":"m6-recovery"}]'::jsonb`
    );

    first = await startServer(pgServerEnv(target));
    await waitReady(first.baseUrl);

    createdGuests = [await createGuest(first.baseUrl), await createGuest(first.baseUrl)];
    const host = await connect(first.baseUrl, createdGuests[0]);
    const guest = await connect(first.baseUrl, createdGuests[1]);
    sockets.push(host.socket, guest.socket);

    const created = await emitAck(host, 'room.create', { targetPlayerCount: 2 });
    expect(created.ok).toBe(true);
    roomId = created.data.room.roomId;
    const roomCode = created.data.room.roomCode;
    expect((await emitAck(guest, 'room.join', { roomCode })).ok).toBe(true);
    await waitUntil(() => host.room?.members?.length === 2, 10_000, '两人到齐');
    expect((await emitAck(host, 'room.ready', { ready: true })).ok).toBe(true);
    expect((await emitAck(guest, 'room.ready', { ready: true })).ok).toBe(true);
    expect((await emitAck(host, 'room.start')).ok).toBe(true);

    await waitUntil(() => host.view && guest.view, 15_000, '双方收到对局视图');
    const current = host.view.isMyTurn ? host : guest;
    const beforeVersion = current.view.stateVersion;
    const acted = await emitAck(current, 'game.action', {
      baseStateVersion: beforeVersion,
      action: { type: 'DRAW_CARD' },
    });
    expect(acted.ok).toBe(true);
    await waitUntil(
      () => current.view.stateVersion > beforeVersion || current.view.pending !== null,
      10_000,
      '动作生效'
    );

    const persisted = await db.query(
      `SELECT status, row_version, recovery_error FROM rooms WHERE id = $1`,
      [roomId]
    );
    expect(persisted.rows[0].status).toBe('playing');
    expect(persisted.rows[0].recovery_error).toBeNull();
    const games = await db.query(
      `SELECT id, status, state, state_version FROM games WHERE room_id = $1 AND status = 'playing'`,
      [roomId]
    );
    expect(games.rowCount).toBe(1);
    expect(games.rows[0].state).not.toBeNull();
    const versionInDb = Number(games.rows[0].state_version);
    const actions = await db.query('SELECT count(*)::int AS total FROM game_actions WHERE room_id = $1', [roomId]);
    expect(actions.rows[0].total).toBeGreaterThanOrEqual(1);

    expect(await stopServer(first, 'SIGTERM')).toBe(0);
    first = null;

    second = await startServer(pgServerEnv(target));
    await waitReady(second.baseUrl);

    const recovered = await db.query(
      `SELECT status, snapshot, recovery_error FROM rooms WHERE id = $1`,
      [roomId]
    );
    expect(recovered.rows[0].status).toBe('playing');
    expect(recovered.rows[0].recovery_error).toBeNull();
    const players = recovered.rows[0].snapshot.state.players as Array<{
      playerId: string;
      connection: string;
      connectionId: string | null;
    }>;
    expect(players).toHaveLength(2);
    for (const player of players) {
      expect(player.connection).toBe('offline');
      expect(player.connectionId).toBeNull();
    }
    const stateAfter = await db.query(
      'SELECT state_version FROM games WHERE room_id = $1 AND status = $2',
      [roomId, 'playing']
    );
    expect(Number(stateAfter.rows[0].state_version)).toBe(versionInDb);

    const reconnected = await connect(second.baseUrl, createdGuests[0]);
    sockets.push(reconnected.socket);
    expect(reconnected.guest.guestId).toBe(createdGuests[0].guestId);
    await waitUntil(() => reconnected.room?.roomId === roomId, 10_000, '重连后收到房间');
    const self = (reconnected.room.members as Array<{ playerId: string; online: boolean }>).find(
      member => member.playerId === createdGuests[0].guestId
    );
    expect(self?.online).toBe(true);
    await waitUntil(() => reconnected.view !== null, 10_000, '重连后收到对局视图');
    expect(reconnected.view.myPlayerId).toBe(createdGuests[0].guestId);
    expect(reconnected.view.stateVersion).toBe(versionInDb);
    expect(reconnected.view.myHand.length).toBeGreaterThan(0);
  }, 120_000);
});
