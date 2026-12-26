import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { startServer, stopServer } from './helpers';
import { RoomClient, createGuest, waitReady, waitUntil } from './multiplayer-test-client';

it('游客双人完赛后，后台核对玩家、房间、胜者、统计和管理员停用审计', async () => {
  const password = 'Test!' + randomUUID() + '9a';
  const server = await startServer({
    NODE_ENV: 'test', BOMBCAT_STORE: 'memory', BOMBCAT_SERVER_HOST: '127.0.0.1',
    BOMBCAT_ADMIN_BOOTSTRAP_USERNAME: 'smokeRoot', BOMBCAT_ADMIN_BOOTSTRAP_PASSWORD: password,
    BOMBCAT_ADMIN_BOOTSTRAP_CONFIRM: '1', BOMBCAT_ADMIN_COOKIE_SECURE: '0',
  });
  const clients: RoomClient[] = [];
  const base = server.baseUrl + '/api/admin/v1';
  async function signIn(username: string) {
    const response = await fetch(base + '/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    expect(response.status).toBe(200);
    const pairs = response.headers.getSetCookie().map(line => line.split(';')[0]!);
    const csrf = pairs.find(pair => pair.startsWith('bombcat.admin.csrf='))?.split('=')[1];
    expect(csrf).toBeTruthy();
    return async (path: string, method = 'GET', body?: unknown, status = 200) => {
      const res = await fetch(base + path, {
        method, body: JSON.stringify(body),
        headers: { cookie: pairs.join('; '), 'x-admin-csrf': csrf!, 'content-type': 'application/json' },
      });
      expect(res.status, method + ' ' + path).toBe(status);
      if (status === 200) return (await res.json()).data;
    };
  }
  try {
    await waitReady(server.baseUrl);
    const guests = await Promise.all([createGuest(server.baseUrl), createGuest(server.baseUrl)]);
    for (const guest of guests) {
      const client = new RoomClient(server.baseUrl, guest, 'smoke-' + clients.length);
      clients.push(client);
      await client.ready();
    }
    const host = clients[0]!;
    const created = await host.emit('room.create', { targetPlayerCount: 2, nickname: '甲' });
    expect(created.ok).toBe(true);
    const code = created.data.room.roomCode;
    expect((await clients[1]!.emit('room.join', { roomCode: code, nickname: '乙' })).ok).toBe(true);
    for (const c of clients) expect((await c.emit('room.ready', { ready: true })).ok).toBe(true);
    expect((await host.emit('room.start')).ok).toBe(true);
    await waitUntil(() => clients.every(c => c.view), 5000, '等待玩家视图');
    const deadline = Date.now() + 40000;
    while (host.room?.status !== 'finished' && Date.now() < deadline) {
      for (const c of clients) await c.drive();
      await delay(20);
    }
    await waitUntil(() => clients.every(c => c.room?.status === 'finished'), 5000, '双方完赛');
    const winner = host.room.lastGame.winnerPlayerId;
    expect(winner).toBeTruthy();
    const admin = await signIn('smokeRoot');
    const players = await admin('/players');
    expect(players.items.map((p: any) => p.playerId).sort()).toEqual(guests.map(g => g.guestId).sort());
    const room = (await admin('/rooms')).items[0];
    expect(room).toMatchObject({ code, status: 'finished' });
    const games = await admin('/games?roomCode=' + code);
    expect(games.items).toHaveLength(1);
    const game = games.items[0];
    expect(game).toMatchObject({ roomId: room.roomId, winnerPlayerId: winner, status: 'finished' });
    expect((await admin('/games/' + game.gameId)).participants).toHaveLength(2);
    const viewer = await admin('/admins', 'POST', {
      username: 'observer', displayName: '验收只读', password, role: 'viewer',
    });
    const read = await signIn('observer');
    await read('/auth/me');
    const path = '/admins/' + viewer.adminId;
    await read(path, 'PATCH', { status: 'disabled' }, 403);
    await admin(path, 'PATCH', { status: 'disabled' });
    await read('/auth/me', 'GET', undefined, 401);
    expect((await admin('/audit-logs')).items).toContainEqual(expect.objectContaining({
      targetId: viewer.adminId, eventType: 'admin.status.changed', result: 'success',
    }));
    await admin('/system');
    // 当前版本未提供这两个写接口。新增功能时改为验证实际生效及撤销。
    await admin('/players/' + guests[0].guestId + '/ban', 'POST', {}, 404);
    await admin('/system/config', 'PATCH', {}, 404);
    for (const route of ['/dashboard', '/statistics']) {
      const data = await admin(route);
      expect(data.gameStatusDistribution).toEqual([{ key: 'finished', count: 1 }]);
      for (const metric of ['roomsCreated', 'gamesStarted', 'gamesFinished']) {
        expect(data.daily.reduce((sum: number, day: any) => sum + day[metric], 0), metric).toBe(1);
      }
    }
  } finally {
    clients.forEach(c => c.close());
    await stopServer(server);
  }
}, 75000);
