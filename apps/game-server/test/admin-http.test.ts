import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fetchWithRetry,
  startServer,
  stopServer,
  type RunningServer,
} from './helpers';
import { RoomClient, createGuest, waitReady, waitUntil } from './multiplayer-test-client';

const ROOT_USER = 'rootops';
const ROOT_PASSWORD = 'Bombcat-Admin-2026!';
const LOCK_USER = 'lockme';
const LOCK_PASSWORD = 'Bombcat-Lock-Pass-1!';

interface Session {
  cookie: string;
  csrf: string;
}

function parseCookies(response: Response): Session {
  const headers = response.headers.getSetCookie();
  const values = new Map<string, string>();
  for (const header of headers) {
    const pair = header.split(';')[0] ?? '';
    const index = pair.indexOf('=');
    if (index > 0) values.set(pair.slice(0, index), pair.slice(index + 1));
  }
  const session = values.get('bombcat.admin.session') ?? '';
  const csrf = values.get('bombcat.admin.csrf') ?? '';
  return {
    cookie: `bombcat.admin.session=${session}; bombcat.admin.csrf=${csrf}`,
    csrf,
  };
}

async function login(
  baseUrl: string,
  username: string,
  password: string,
  headers: Record<string, string> = {}
): Promise<Response> {
  const response = await fetch(`${baseUrl}/api/admin/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ username, password }),
  });
  return response;
}

async function adminFetch(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    session?: Session;
    body?: unknown;
    bearer?: string;
    forwardedFor?: string;
  } = {}
): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.session) {
    headers.cookie = options.session.cookie;
    headers['x-admin-csrf'] = options.session.csrf;
  }
  if (options.bearer) headers.authorization = `Bearer ${options.bearer}`;
  if (options.forwardedFor) headers['x-forwarded-for'] = options.forwardedFor;
  return fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
}

async function json<T = any>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

describe('后台 HTTP 接口安全与只读查询', () => {
  let server: RunningServer;
  let root: Session;
  let viewer: Session;
  let operator: Session;

  beforeAll(async () => {
    server = await startServer({
      BOMBCAT_STORE: 'memory',
      BOMBCAT_ALLOW_MEMORY_STORE: '1',
      BOMBCAT_ADMIN_IP_ALLOWLIST: '127.0.0.1,::1',
      BOMBCAT_ADMIN_BOOTSTRAP_USERNAME: ROOT_USER,
      BOMBCAT_ADMIN_BOOTSTRAP_PASSWORD: ROOT_PASSWORD,
      BOMBCAT_ADMIN_BOOTSTRAP_CONFIRM: '1',
      BOMBCAT_ADMIN_COOKIE_SECURE: '0',
      BOMBCAT_ADMIN_LOGIN_PER_MIN: '100',
      BOMBCAT_ADMIN_MAX_FAILED: '4',
    });
    await waitReady(server.baseUrl);
    root = parseCookies(await login(server.baseUrl, ROOT_USER, ROOT_PASSWORD));


    const created = await adminFetch(server.baseUrl, '/api/admin/v1/admins', {
      method: 'POST',
      session: root,
      body: {
        username: 'viewer1',
        password: 'Viewer-Password-1!',
        displayName: '只读一号',
        role: 'viewer',
      },
    });
    expect(created.status).toBe(200);
    const createdOperator = await adminFetch(server.baseUrl, '/api/admin/v1/admins', {
      method: 'POST',
      session: root,
      body: {
        username: 'operator1',
        password: 'Operator-Password-1!',
        displayName: '运营一号',
        role: 'operator',
      },
    });
    expect(createdOperator.status).toBe(200);
    const createdLock = await adminFetch(server.baseUrl, '/api/admin/v1/admins', {
      method: 'POST',
      session: root,
      body: {
        username: LOCK_USER,
        password: LOCK_PASSWORD,
        displayName: '锁定测试',
        role: 'viewer',
      },
    });
    expect(createdLock.status).toBe(200);

    viewer = parseCookies(await login(server.baseUrl, 'viewer1', 'Viewer-Password-1!'));
    operator = parseCookies(await login(server.baseUrl, 'operator1', 'Operator-Password-1!'));
  });

  afterAll(async () => {
    if (server) await stopServer(server);
  });

  it('未登录访问后台接口返回 401', async () => {
    const response = await adminFetch(server.baseUrl, '/api/admin/v1/players');
    expect(response.status).toBe(401);
    const body = await json(response);
    expect(body.error.code).toBe('ADMIN_AUTH_REQUIRED');
  });

  it('游客令牌不能访问后台接口', async () => {
    const guest = await createGuest(server.baseUrl);
    const response = await adminFetch(server.baseUrl, '/api/admin/v1/players', {
      bearer: guest.sessionToken,
    });
    expect(response.status).toBe(401);
  });

  it('管理员登录成功并下发会话与 CSRF Cookie', async () => {
    expect(root.cookie).toContain('bombcat.admin.session=');
    expect(root.csrf.length).toBeGreaterThan(10);
    const me = await adminFetch(server.baseUrl, '/api/admin/v1/auth/me', { session: root });
    expect(me.status).toBe(200);
    const body = await json(me);
    expect(body.data.admin.username).toBe(ROOT_USER);
  });

  it('错误密码被拒绝，连续失败后锁定', async () => {
    const wrong = await login(server.baseUrl, ROOT_USER, 'Wrong-Password-1!');
    expect(wrong.status).toBe(401);

    for (let attempt = 0; attempt < 4; attempt += 1) {
      await login(server.baseUrl, LOCK_USER, 'Wrong-Password-1!');
    }
    const locked = await login(server.baseUrl, LOCK_USER, LOCK_PASSWORD);
    expect(locked.status).toBe(423);
    const body = await json(locked);
    expect(body.error.code).toBe('ADMIN_LOCKED');
  });

  it('只读角色不能修改管理员，运营不能读取管理员列表', async () => {
    const list = await adminFetch(server.baseUrl, '/api/admin/v1/admins', { session: root });
    const admins = (await json(list)).data.items as Array<{ adminId: string; username: string }>;
    const target = admins.find(item => item.username === LOCK_USER);
    const denied = await adminFetch(server.baseUrl, `/api/admin/v1/admins/${target?.adminId}`, {
      method: 'PATCH',
      session: viewer,
      body: { status: 'disabled' },
    });
    expect(denied.status).toBe(403);

    const operatorDenied = await adminFetch(server.baseUrl, '/api/admin/v1/admins', {
      session: operator,
    });
    expect(operatorDenied.status).toBe(403);
  });

  it('管理员不能修改自己的角色或状态', async () => {
    const me = await adminFetch(server.baseUrl, '/api/admin/v1/auth/me', { session: root });
    const adminId = (await json(me)).data.admin.adminId as string;
    const response = await adminFetch(server.baseUrl, `/api/admin/v1/admins/${adminId}`, {
      method: 'PATCH',
      session: root,
      body: { role: 'viewer' },
    });
    expect(response.status).toBe(403);
    const body = await json(response);
    expect(body.error.code).toBe('ADMIN_SELF_CHANGE_FORBIDDEN');
  });

  it('审计导出仅授权角色可用，且导出行为被记录', async () => {
    const denied = await adminFetch(server.baseUrl, '/api/admin/v1/audit-logs/export', {
      session: operator,
    });
    expect(denied.status).toBe(403);

    const exported = await adminFetch(server.baseUrl, '/api/admin/v1/audit-logs/export', {
      session: root,
    });
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-type')).toContain('text/csv');
    const csv = await exported.text();
    expect(csv.split('\n')[0]).toContain('event_type');

    const audit = await adminFetch(
      server.baseUrl,
      '/api/admin/v1/audit-logs?eventType=audit.export&pageSize=50',
      { session: root }
    );
    const body = await json(audit);
    expect(body.data.items.length).toBeGreaterThan(0);
    expect(body.data.items[0].eventType).toBe('audit.export');
  });

  it('不存在普通业务数据导出接口', async () => {
    for (const path of ['/api/admin/v1/players/export', '/api/admin/v1/statistics/export']) {
      const response = await adminFetch(server.baseUrl, path, { session: root });
      expect(response.status).toBe(404);
      expect(response.headers.get('content-type') ?? '').not.toContain('text/csv');
    }
  });

  it('玩家详情不返回令牌与会话哈希', async () => {
    const guest = await createGuest(server.baseUrl);
    const list = await adminFetch(server.baseUrl, '/api/admin/v1/players?pageSize=100', {
      session: root,
    });
    const players = (await json(list)).data.items as Array<{ playerId: string }>;
    expect(players.some(item => item.playerId === guest.guestId)).toBe(true);

    const detail = await adminFetch(server.baseUrl, `/api/admin/v1/players/${guest.guestId}`, {
      session: root,
    });
    expect(detail.status).toBe(200);
    const text = await detail.text();
    expect(text).not.toContain(guest.sessionToken);
    expect(text).not.toContain('tokenHash');
    expect(text).not.toContain('passwordHash');
  });

  it('分页参数被服务端收敛到上限', async () => {
    const response = await adminFetch(
      server.baseUrl,
      '/api/admin/v1/players?page=0&pageSize=1000',
      { session: root }
    );
    const body = await json(response);
    expect(body.data.page).toBe(1);
    expect(body.data.pageSize).toBe(100);
  });

  it('请求追踪 ID 写入响应头并沉淀到审计记录', async () => {
    const traceId = 'acceptance-trace-' + Date.now();
    const response = await login(server.baseUrl, ROOT_USER, ROOT_PASSWORD, {
      'x-request-id': traceId,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('x-request-id')).toBe(traceId);

    const generated = await adminFetch(server.baseUrl, '/api/admin/v1/auth/me', { session: root });
    const generatedId = generated.headers.get('x-request-id');
    expect(generatedId).toBeTruthy();
    expect(generatedId).not.toBe(traceId);
    expect((generatedId ?? '').length).toBeLessThanOrEqual(64);

    // 超长或含非法字符的请求头必须被丢弃并重新生成，不能原样回写。
    const invalid = await fetch(`${server.baseUrl}/api/admin/v1/auth/me`, {
      headers: { 'x-request-id': 'x'.repeat(200) },
    });
    expect(invalid.headers.get('x-request-id')).not.toBe('x'.repeat(200));
    expect((invalid.headers.get('x-request-id') ?? '').length).toBeLessThanOrEqual(64);

    const audit = await adminFetch(
      server.baseUrl,
      '/api/admin/v1/audit-logs?eventType=auth.login.success&pageSize=50',
      { session: root }
    );
    const items = (await json(audit)).data.items as Array<{ requestId: string | null }>;
    expect(items.some(item => item.requestId === traceId)).toBe(true);
  });

  it('审计分页的 total 与返回条数一致', async () => {
    const read = async (query: string) =>
      (
        await json(
          await adminFetch(server.baseUrl, '/api/admin/v1/audit-logs?' + query, { session: root })
        )
      ).data as { items: Array<{ id: string }>; total: number; snapshot: number };
    const first = await read('pageSize=5&page=1');
    expect(first.total).toBeGreaterThan(0);
    expect(first.items).toHaveLength(Math.min(5, first.total));

    const lastPage = Math.ceil(first.total / 5);
    const last = await read(`pageSize=5&page=${lastPage}&snapshot=${first.snapshot}`);
    expect(last.total).toBe(first.total);
    expect(last.items).toHaveLength(first.total - (lastPage - 1) * 5);

    const beyond = await read(`pageSize=5&page=${lastPage + 1}&snapshot=${first.snapshot}`);
    expect(beyond.total).toBe(first.total);
    expect(beyond.items).toHaveLength(0);
  });

  it('实时开局后参与快照准确，对局详情不返回动作载荷', async () => {
    const guestA = await createGuest(server.baseUrl);
    const guestB = await createGuest(server.baseUrl);
    const clientA = new RoomClient(server.baseUrl, guestA, 'admin-a');
    const clientB = new RoomClient(server.baseUrl, guestB, 'admin-b');
    try {
      await clientA.ready();
      await clientB.ready();
      const created = await clientA.emit('room.create', { targetPlayerCount: 2, nickname: '甲' });
      expect(created.ok).toBe(true);
      const code = created.data.room.roomCode as string;
      const joined = await clientB.emit('room.join', { roomCode: code, nickname: '乙' });
      expect(joined.ok).toBe(true);
      await clientA.emit('room.ready', { ready: true });
      await clientB.emit('room.ready', { ready: true });
      const started = await clientA.emit('room.start');
      expect(started.ok).toBe(true);
      await waitUntil(() => Boolean(clientA.view), 5_000, '等待对局视图');
      const draw = await clientA.emit('game.action', {
        baseStateVersion: clientA.view.stateVersion,
        action: { type: 'DRAW_CARD' },
      });
      expect(draw.ok).toBe(true);

      const games = await adminFetch(
        server.baseUrl,
        `/api/admin/v1/games?roomCode=${code}&pageSize=10`,
        { session: root }
      );
      const gameItems = (await json(games)).data.items as Array<{ gameId: string }>;
      expect(gameItems.length).toBe(1);
      const detail = await adminFetch(
        server.baseUrl,
        `/api/admin/v1/games/${gameItems[0]?.gameId}`,
        { session: root }
      );
      expect(detail.status).toBe(200);
      const body = await json(detail);
      expect(body.data.participants).toHaveLength(2);
      expect(
        body.data.participants.map((item: { nickname: string }) => item.nickname).sort()
      ).toEqual(['乙', '甲']);
      expect(body.data.actionStats.length).toBeGreaterThan(0);
      const text = JSON.stringify(body.data);
      expect(text).not.toContain('actionPayload');
      expect(text).not.toContain('rngState');
      expect(text).not.toContain('drawPile');
      expect(text).not.toContain('seed');
    } finally {
      clientA.close();
      clientB.close();
    }
  });

  it('房间详情不返回连接标识与隐藏对局状态', async () => {
    const rooms = await adminFetch(server.baseUrl, '/api/admin/v1/rooms?pageSize=10', {
      session: root,
    });
    const items = (await json(rooms)).data.items as Array<{ roomId: string; status: string }>;
    const active = items.find(item => item.status === 'playing') ?? items[0];
    expect(active).toBeTruthy();
    const detail = await adminFetch(server.baseUrl, `/api/admin/v1/rooms/${active?.roomId}`, {
      session: root,
    });
    expect(detail.status).toBe(200);
    const text = await detail.text();
    expect(text).not.toContain('connectionId');
    expect(text).not.toContain('rngState');
  });

  it('系统状态不包含密钥、连接串与数据库密码', async () => {
    const response = await adminFetch(server.baseUrl, '/api/admin/v1/system', { session: root });
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain('password');
    expect(text).not.toContain('BOMBCAT_DB');
    expect(text).not.toContain('postgres://');
    expect(text).toContain('storageMode');
  });

  it('翻页时忽略查询本身新增的审计记录', async () => {
    const read = async (query: string) => (await json(await adminFetch(server.baseUrl,
      '/api/admin/v1/audit-logs?' + query, { session: root }))).data;
    const first = await read('pageSize=1');
    expect(first.snapshot).toBeGreaterThan(0);
    const next = await read('pageSize=1&page=2&snapshot=' + first.snapshot);
    expect(next.total).toBe(first.total);
    expect(next.items[0].id).not.toBe(first.items[0].id);
  });

  it('审计详情可读取且不包含认证凭据', async () => {
    const audit = await adminFetch(server.baseUrl, '/api/admin/v1/audit-logs?pageSize=1', {
      session: root,
    });
    const first = (await json(audit)).data.items[0] as { id: string };
    const detail = await adminFetch(server.baseUrl, `/api/admin/v1/audit-logs/${first.id}`, {
      session: root,
    });
    expect(detail.status).toBe(200);
    const text = await detail.text();
    expect(text).not.toContain('password');
    expect(text).not.toContain(ROOT_PASSWORD);
  });
});

describe('IP 白名单与代理头欺骗', () => {
  let server: RunningServer;

  beforeAll(async () => {
    server = await startServer({
      BOMBCAT_STORE: 'memory',
      BOMBCAT_ALLOW_MEMORY_STORE: '1',
      // 只允许一个并非直连来源的地址，用于验证 XFF 不能被无条件信任。
      BOMBCAT_ADMIN_IP_ALLOWLIST: '203.0.113.9',
      BOMBCAT_ADMIN_BOOTSTRAP_USERNAME: 'roottwo',
      BOMBCAT_ADMIN_BOOTSTRAP_PASSWORD: 'Bombcat-Admin-2026!',
      BOMBCAT_ADMIN_BOOTSTRAP_CONFIRM: '1',
      BOMBCAT_ADMIN_COOKIE_SECURE: '0',
    });
    await waitReady(server.baseUrl);
  });

  afterAll(async () => {
    if (server) await stopServer(server);
  });

  it('伪造 X-Forwarded-For 不能绕过白名单', async () => {
    const response = await fetch(`${server.baseUrl}/api/admin/v1/auth/login`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.9',
      },
      body: JSON.stringify({ username: 'roottwo', password: 'Bombcat-Admin-2026!' }),
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('ADMIN_IP_DENIED');
  });

  it('白名单拒绝不影响游戏端探针', async () => {
    const health = await fetchWithRetry(`${server.baseUrl}/healthz`);
    expect(health.status).toBe(200);
  });
});

describe('管理员会话过期', () => {
  let server: RunningServer;

  beforeAll(async () => {
    server = await startServer({
      BOMBCAT_STORE: 'memory',
      BOMBCAT_ALLOW_MEMORY_STORE: '1',
      BOMBCAT_ADMIN_IP_ALLOWLIST: '127.0.0.1,::1',
      BOMBCAT_ADMIN_BOOTSTRAP_USERNAME: 'shortttl',
      BOMBCAT_ADMIN_BOOTSTRAP_PASSWORD: 'Bombcat-Admin-2026!',
      BOMBCAT_ADMIN_BOOTSTRAP_CONFIRM: '1',
      BOMBCAT_ADMIN_COOKIE_SECURE: '0',
      BOMBCAT_ADMIN_SESSION_TTL_MS: '1200',
    });
    await waitReady(server.baseUrl);
  });

  afterAll(async () => {
    if (server) await stopServer(server);
  });

  it('会话到期后需要重新登录', async () => {
    const session = parseCookies(await login(server.baseUrl, 'shortttl', 'Bombcat-Admin-2026!'));
    const before = await adminFetch(server.baseUrl, '/api/admin/v1/auth/me', { session });
    expect(before.status).toBe(200);
    await new Promise(resolve => setTimeout(resolve, 1_500));
    const after = await adminFetch(server.baseUrl, '/api/admin/v1/auth/me', { session });
    expect(after.status).toBe(401);
  });
});
