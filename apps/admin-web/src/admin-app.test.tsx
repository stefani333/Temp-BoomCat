import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { AuthProvider } from './auth';

interface MockOptions {
  admin?: {
    adminId: string;
    username: string;
    displayName: string;
    role: 'super_admin' | 'operator' | 'viewer';
    permissions: string[];
  } | null;
  routes?: Record<string, () => Response | Promise<Response>>;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({ ok: status < 400, data }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function errorResponse(code: string, message: string, status: number): Response {
  return new Response(JSON.stringify({ ok: false, error: { code, message } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const SUPER_ADMIN = {
  adminId: 'admin-1',
  username: 'root',
  displayName: '超级管理员',
  role: 'super_admin' as const,
  permissions: [
    'dashboard.read',
    'players.read',
    'rooms.read',
    'games.read',
    'statistics.read',
    'audit.read',
    'audit.export',
    'system.read',
    'admins.read',
    'admins.manage',
    'roles.read',
    'roles.manage',
  ],
};

const VIEWER = {
  adminId: 'admin-2',
  username: 'viewer',
  displayName: '只读',
  role: 'viewer' as const,
  permissions: ['dashboard.read', 'players.read', 'rooms.read', 'games.read', 'statistics.read'],
};

const EMPTY_PAGE = { items: [], total: 0, page: 1, pageSize: 20 };

const EMPTY_DASHBOARD = {
  range: { from: Date.now() - 86_400_000, to: Date.now(), timeZone: 'Asia/Shanghai' },
  totals: {
    roomTotal: 0,
    gameTotal: 0,
    finishedGameTotal: 0,
    completionRate: null,
    averageDurationMs: null,
    onlineRoomCount: 0,
    waitingRoomCount: 0,
  },
  daily: [],
  roomSizeDistribution: [],
  gameStatusDistribution: [],
  recentRooms: [],
  recentGames: [],
  recentEvents: [],
};

function installFetch(options: MockOptions) {
  const handler = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    if (url.endsWith('/api/admin/v1/auth/me')) {
      if (!options.admin) return errorResponse('ADMIN_AUTH_REQUIRED', '请先登录后台', 401);
      return jsonResponse({ admin: options.admin });
    }
    if (url.endsWith('/api/admin/v1/auth/login') && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { username?: string; password?: string };
      if (body.username === 'root' && body.password === 'Bombcat-Admin-2026!') {
        return jsonResponse({ admin: SUPER_ADMIN, expiresAt: Date.now() + 3_600_000 });
      }
      return errorResponse('ADMIN_INVALID_CREDENTIALS', '账号或密码不正确', 401);
    }
    if (url.endsWith('/api/admin/v1/auth/logout')) return jsonResponse({ ok: true });
    for (const [suffix, factory] of Object.entries(options.routes ?? {})) {
      if (url.includes(suffix)) return factory();
    }
    return errorResponse('RESOURCE_NOT_FOUND', '接口未在测试中定义', 404);
  });
  vi.stubGlobal('fetch', handler);
  return handler;
}

function renderApp() {
  return render(
    <AuthProvider>
      <App />
    </AuthProvider>
  );
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('后台登录与会话', () => {
  it('未登录时展示登录页，错误密码给出提示', async () => {
    installFetch({ admin: null });
    window.history.replaceState(null, '', '/login');
    renderApp();

    expect(await screen.findByRole('button', { name: '登录' })).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('请输入账号'), { target: { value: 'root' } });
    fireEvent.change(screen.getByPlaceholderText('请输入密码'), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: '登录' }));
    expect(await screen.findByText('账号或密码不正确')).toBeTruthy();
  });

  it('登录成功后进入概览页', async () => {
    installFetch({
      admin: null,
      routes: {
        '/dashboard': () => jsonResponse(EMPTY_DASHBOARD),
        '/system': () =>
          jsonResponse({
            version: '0.1.0',
            uptimeSeconds: 10,
            storageMode: 'memory',
            ready: true,
            database: 'up',
            migrations: 'ok',
            migrationPending: [],
            migrationUnexpected: [],
            recovery: { recoveredRooms: 0, recoveredGames: 0, isolatedRooms: 0 },
            health: { status: 'ok' },
            timeZone: 'Asia/Shanghai',
            auditRetentionDays: 90,
          }),
      },
    });
    window.history.replaceState(null, '', '/login');
    renderApp();

    fireEvent.change(await screen.findByPlaceholderText('请输入账号'), { target: { value: 'root' } });
    fireEvent.change(screen.getByPlaceholderText('请输入密码'), {
      target: { value: 'Bombcat-Admin-2026!' },
    });
    fireEvent.click(screen.getByRole('button', { name: '登录' }));

    expect(await screen.findByText('房间总数')).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));
  });

  it('未登录访问受保护路由会回到登录页', async () => {
    installFetch({ admin: null });
    window.history.replaceState(null, '', '/players');
    renderApp();
    expect(await screen.findByRole('button', { name: '登录' })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/login'));
  });

  it('退出登录后回到登录页', async () => {
    installFetch({
      admin: SUPER_ADMIN,
      routes: { '/dashboard': () => jsonResponse(EMPTY_DASHBOARD) },
    });
    window.history.replaceState(null, '', '/dashboard');
    renderApp();
    expect(await screen.findByRole('button', { name: '退出登录' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '退出登录' }));
    expect(await screen.findByRole('button', { name: '登录' })).toBeTruthy();
  });
});

describe('后台列表与权限', () => {
  it('玩家列表展示数据', async () => {
    installFetch({
      admin: SUPER_ADMIN,
      routes: {
        '/players?': () =>
          jsonResponse({
            items: [
              {
                playerId: '3f2a9c1d-1111-4111-8111-111111111111',
                nickname: '玩家A',
                nicknameSource: 'room',
                status: 'active',
                createdAt: Date.now(),
                lastSeenAt: Date.now(),
                roomCount: 1,
                gameCount: 2,
              },
            ],
            total: 1,
            page: 1,
            pageSize: 20,
          }),
      },
    });
    window.history.replaceState(null, '', '/players');
    renderApp();
    expect(await screen.findByText('玩家A')).toBeTruthy();
    expect(screen.getByText('最近昵称')).toBeTruthy();
  });

  it('列表为空时显示空状态', async () => {
    installFetch({
      admin: SUPER_ADMIN,
      routes: { '/players?': () => jsonResponse(EMPTY_PAGE) },
    });
    window.history.replaceState(null, '', '/players');
    renderApp();
    expect(await screen.findByText('当前筛选条件下没有玩家')).toBeTruthy();
  });

  it('接口失败时展示错误与重试', async () => {
    installFetch({
      admin: SUPER_ADMIN,
      routes: {
        '/rooms?': () => errorResponse('INTERNAL_ERROR', '服务端处理失败，请稍后重试', 500),
      },
    });
    window.history.replaceState(null, '', '/rooms');
    renderApp();
    expect(await screen.findByText('加载失败')).toBeTruthy();
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy();
  });

  it('只读角色看不到审计与管理员入口，直接访问显示 403', async () => {
    installFetch({ admin: VIEWER });
    window.history.replaceState(null, '', '/dashboard');
    renderApp();
    expect(await screen.findByText('概览')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '审计日志' })).toBeNull();
    expect(screen.queryByRole('button', { name: '管理员' })).toBeNull();

    window.history.replaceState(null, '', '/admins');
    window.dispatchEvent(new Event('admin:navigate'));
    expect(await screen.findByText('没有访问权限')).toBeTruthy();
  });

  it('无审计权限不显示导出按钮', async () => {
    installFetch({
      admin: VIEWER,
      routes: { '/audit-logs?': () => jsonResponse(EMPTY_PAGE) },
    });
    window.history.replaceState(null, '', '/audit-logs');
    renderApp();
    expect(await screen.findByText('没有访问权限')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '导出当前筛选' })).toBeNull();
  });
});

describe('运营概览', () => {
  it('窗口重新获得焦点时更新概览', async () => {
    let requests = 0;
    installFetch({ admin: VIEWER, routes: {
      '/dashboard': () => {
        requests++;
        return jsonResponse(EMPTY_DASHBOARD);
      },
    } });
    window.history.replaceState(null, '', '/dashboard');
    renderApp();
    await waitFor(() => expect(requests).toBeGreaterThan(0));
    const before = requests;
    fireEvent.focus(window);
    await waitFor(() => expect(requests).toBeGreaterThan(before));
  });

  it('使用接口的每日数据和状态分布，切换指标时保留日期', async () => {
    installFetch({
      admin: VIEWER,
      routes: {
        '/dashboard': () => jsonResponse({
          ...EMPTY_DASHBOARD,
          daily: [{ date: '2026-12-21', gamesStarted: 12, gamesFinished: 9, roomsCreated: 5 }],
          gameStatusDistribution: [{ key: 'finished', count: 9 }, { key: 'playing', count: 3 }],
        }),
      },
    });
    window.history.replaceState(null, '', '/dashboard');
    renderApp();
    if (import.meta.env.MODE !== 'studio') {
      expect(await screen.findByText('对局数量趋势')).toBeTruthy();
      return;
    }
    expect(await screen.findByLabelText('2026-12-21 12')).toBeTruthy();
    expect(screen.getByText('已结束')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '完赛' }));
    expect(screen.getByLabelText('2026-12-21 9')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '建房' }));
    expect(screen.getByLabelText('2026-12-21 5')).toBeTruthy();
  });
});

it('系统接口不可用时仍可按概览快照追溯房间', async () => {
  const fetcher = installFetch({ admin: SUPER_ADMIN, routes: {
    '/dashboard': () => jsonResponse(EMPTY_DASHBOARD),
    '/system': () => errorResponse('INTERNAL_ERROR', '服务异常', 503),
    '/rooms?': () => jsonResponse(EMPTY_PAGE),
  } });
  window.history.replaceState(null, '', '/dashboard');
  renderApp();
  fireEvent.click(await screen.findByText('房间总数'));
  await waitFor(() => expect(fetcher.mock.calls.some(([url]) =>
    String(url).includes('/rooms?from=') && String(url).includes('to=' + EMPTY_DASHBOARD.range.to)
  )).toBe(true));
});

it('玩家详情可直接追溯房间并关闭对应抽屉', async () => {
  installFetch({ admin: VIEWER, routes: {
    '/players?': () => jsonResponse(EMPTY_PAGE),
    '/players/p1': () => jsonResponse({ playerId: 'p1', sessions: [], games: [], rooms: [{ roomId: 'r1', code: 'ABC123' }] }),
    '/rooms?': () => jsonResponse(EMPTY_PAGE),
    '/rooms/r1': () => jsonResponse({ code: 'ABC123', members: [], games: [] }),
  } });
  window.history.replaceState(null, '', '/players?detail=p1');
  renderApp();
  fireEvent.click(await screen.findByRole('button', { name: 'ABC123' }));
  expect(await screen.findByText('房间详情')).toBeTruthy();
  expect(window.location.search).toContain('detail=r1');
  fireEvent.keyDown(window, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByText('房间详情')).toBeNull());
});

it('退出请求失败时保留界面并提示重试', async () => {
  const fetcher = installFetch({ admin: VIEWER, routes: { '/dashboard': () => jsonResponse(EMPTY_DASHBOARD) } });
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  window.history.replaceState(null, '', '/dashboard');
  renderApp();
  await screen.findByText('房间总数');
  fetcher.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(screen.getByRole('button', { name: '退出登录' }));
  await waitFor(() => expect(alert).toHaveBeenCalled());
  expect(screen.getByText('房间总数')).toBeTruthy();
});

it('回车提交查询并将条件写入地址栏', async () => {
  const fetcher = installFetch({ admin: VIEWER, routes: { '/players?': () => jsonResponse(EMPTY_PAGE) } });
  window.history.replaceState(null, '', '/players');
  renderApp();
  const field = await screen.findByPlaceholderText('支持 ID 与昵称关键词');
  fireEvent.change(field, { target: { value: 'Milo' } });
  fireEvent.submit(field.closest('form')!);
  await waitFor(() => expect(fetcher.mock.calls.some(([url]) => String(url).includes('keyword=Milo'))).toBe(true));
  expect(window.location.search).toContain('keyword=Milo');
});
