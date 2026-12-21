import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../src/persistence/memory-store';
import { MemoryAdminStore } from '../src/admin/store-memory';
import { AdminService, createAdminConfig } from '../src/admin/service';
import { hashPassword, validatePasswordPolicy, verifyPassword } from '../src/admin/password';
import {
  isIpInRanges,
  parseIpAllowlist,
  parseIpRange,
  resolveClientIp,
} from '../src/admin/ip-allowlist';
import type { AdminPrincipal, AdminUserRecord } from '../src/admin/store';
import type { GameRecord, RoomRecord } from '../src/persistence/types';

const BASE = Date.parse('2026-12-20T10:00:00.000Z');

function clockAt(start: number) {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

async function adminRecord(overrides: Partial<AdminUserRecord>): Promise<AdminUserRecord> {
  const now = BASE;
  const username = overrides.username ?? 'root';
  return {
    id: overrides.id ?? `00000000-0000-4000-8000-${Math.random().toString(16).slice(2, 14)}`,
    username,
    passwordHash: overrides.passwordHash ?? (await hashPassword('Bombcat-Test-Pass-1!')),
    displayName: overrides.displayName ?? username,
    role: overrides.role ?? 'super_admin',
    status: overrides.status ?? 'active',
    failedLoginAttempts: overrides.failedLoginAttempts ?? 0,
    lockedUntil: overrides.lockedUntil ?? null,
    lastLoginAt: overrides.lastLoginAt ?? null,
    passwordChangedAt: overrides.passwordChangedAt ?? now,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

function roomRecord(input: {
  id: string;
  code: string;
  status: string;
  hostPlayerId: string | null;
  players: Array<{ playerId: string; nickname: string; seat: number }>;
  createdAt: number;
  updatedAt?: number;
}): RoomRecord {
  return {
    id: input.id,
    code: input.code,
    status: input.status,
    hostPlayerId: input.hostPlayerId,
    targetPlayerCount: input.players.length,
    roomVersion: 3,
    snapshot: {
      schemaVersion: 1,
      roomId: input.id,
      state: {
        roomId: input.id,
        roomCode: input.code,
        status: input.status,
        ownerPlayerId: input.hostPlayerId,
        targetPlayerCount: input.players.length,
        players: input.players.map(player => ({
          playerId: player.playerId,
          nickname: player.nickname,
          seat: player.seat,
          joinSequence: player.seat,
          isReady: true,
          connection: 'online',
          connectionId: 'socket-hidden',
          eliminated: false,
          isSpectator: false,
          joinedAt: input.createdAt,
        })),
        nextJoinSequence: input.players.length + 1,
        roomVersion: 3,
        createdAt: input.createdAt,
        waitingStartedAt: input.createdAt,
        waitingEmptySince: null,
        currentGame: null,
        lastGame: null,
        vote: null,
        lastVote: null,
        finishedAt: null,
        dissolvedAt: null,
        closedAt: null,
      },
    },
    createdAt: input.createdAt,
    updatedAt: input.updatedAt ?? input.createdAt,
    waitingStartedAt: input.createdAt,
    waitingEmptySince: null,
    finishedAt: null,
    dissolvedAt: null,
    closedAt: null,
    voteDeadlineAt: null,
    recoveryError: null,
  };
}

function gameRecord(input: {
  id: string;
  roomId: string;
  gameNo: number;
  status: 'playing' | 'finished' | 'abandoned';
  createdAt: number;
  endedAt: number | null;
  winnerPlayerId: string | null;
}): GameRecord {
  return {
    id: input.id,
    roomId: input.roomId,
    gameNo: input.gameNo,
    startPlayerId: null,
    status: input.status,
    stateSchemaVersion: 3,
    state: null,
    stateVersion: 12,
    seed: 42,
    winnerPlayerId: input.winnerPlayerId,
    winnerDisqualified: false,
    winnerDisqualifiedReason: null,
    resultSummary: { outcome: input.status === 'finished' ? 'finished' : 'abandoned' },
    publicEvents: [{ seq: 1, kind: 'finish', message: '结束' }],
    createdAt: input.createdAt,
    endedAt: input.endedAt,
  };
}

async function buildService(options: { maxFailed?: number } = {}) {
  const clock = clockAt(BASE);
  const memory = new MemoryStore();
  const store = new MemoryAdminStore(memory, () => clock.now());
  const config = createAdminConfig({
    NODE_ENV: 'test',
    BOMBCAT_ADMIN_IP_ALLOWLIST: '127.0.0.1',
    BOMBCAT_ADMIN_MAX_FAILED: String(options.maxFailed ?? 5),
    BOMBCAT_ADMIN_SESSION_TTL_MS: '3600000',
    BOMBCAT_ADMIN_SESSION_IDLE_MS: '600000',
  } as NodeJS.ProcessEnv);
  const service = new AdminService({ store, clock, config });
  return { clock, memory, store, service };
}

describe('管理员密码策略与哈希', () => {
  it('拒绝弱密码并接受强密码', () => {
    expect(validatePasswordPolicy('short', 'ops').ok).toBe(false);
    expect(validatePasswordPolicy('alllowercase123!', 'ops').ok).toBe(false);
    expect(validatePasswordPolicy('NoSymbols12345', 'ops').ok).toBe(false);
    expect(validatePasswordPolicy('Bombcat-Admin-2026!', 'ops').ok).toBe(true);
    expect(validatePasswordPolicy('Bombcat-Admin-2026!', 'bombcat').ok).toBe(false);
  });

  it('哈希不可逆且可校验', async () => {
    const hash = await hashPassword('Bombcat-Admin-2026!');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(hash).not.toContain('Bombcat-Admin-2026!');
    await expect(verifyPassword(hash, 'Bombcat-Admin-2026!')).resolves.toBe(true);
    await expect(verifyPassword(hash, 'Wrong-Admin-2026!')).resolves.toBe(false);
    await expect(verifyPassword('broken', 'x')).resolves.toBe(false);
  });
});

describe('IP 白名单与代理头解析', () => {
  it('支持单 IP、CIDR 与 IPv6 精确匹配', () => {
    const ranges = parseIpAllowlist('127.0.0.1,10.0.0.0/8,::1');
    expect(ranges).toHaveLength(3);
    expect(isIpInRanges('127.0.0.1', ranges)).toBe(true);
    expect(isIpInRanges('10.1.2.3', ranges)).toBe(true);
    expect(isIpInRanges('11.1.2.3', ranges)).toBe(false);
    expect(isIpInRanges('::1', ranges)).toBe(true);
    expect(parseIpRange('300.1.1.1')).toBeNull();
    expect(parseIpRange('10.0.0.0/33')).toBeNull();
  });

  it('不可信来源伪造 X-Forwarded-For 不生效', () => {
    const resolved = resolveClientIp({
      remoteAddress: '198.51.100.7',
      forwardedFor: '203.0.113.9',
      trustedProxies: parseIpAllowlist('127.0.0.1'),
    });
    expect(resolved).toBe('198.51.100.7');
  });

  it('受信代理从右向左取第一个非受信地址', () => {
    const resolved = resolveClientIp({
      remoteAddress: '127.0.0.1',
      forwardedFor: '203.0.113.9, 10.0.0.5, 127.0.0.1',
      trustedProxies: parseIpAllowlist('127.0.0.1,10.0.0.0/8'),
    });
    expect(resolved).toBe('203.0.113.9');
  });

  it('IPv4 映射地址归一化', () => {
    const resolved = resolveClientIp({
      remoteAddress: '::ffff:127.0.0.1',
      forwardedFor: null,
      trustedProxies: [],
    });
    expect(resolved).toBe('127.0.0.1');
  });
});

describe('管理员认证、会话与权限', () => {
  it('正确密码登录，错误密码被拒绝，连续失败触发锁定', async () => {
    const { service, store, clock } = await buildService({ maxFailed: 3 });
    await store.createAdmin(await adminRecord({ username: 'ops', role: 'super_admin' }));
    const ok = await service.login('ops', 'Bombcat-Test-Pass-1!', {
      ip: '127.0.0.1',
      userAgent: 'vitest',
      requestId: 'req-1',
    });
    expect(ok.sessionToken.length).toBeGreaterThan(20);
    expect(ok.csrfToken.length).toBeGreaterThan(20);

    await expect(
      service.login('ops', 'Wrong-Password-1!', { ip: '127.0.0.1', userAgent: null, requestId: null })
    ).rejects.toMatchObject({ code: 'ADMIN_INVALID_CREDENTIALS' });
    await expect(
      service.login('ops', 'Wrong-Password-1!', { ip: '127.0.0.1', userAgent: null, requestId: null })
    ).rejects.toMatchObject({ code: 'ADMIN_INVALID_CREDENTIALS' });
    await expect(
      service.login('ops', 'Wrong-Password-1!', { ip: '127.0.0.1', userAgent: null, requestId: null })
    ).rejects.toMatchObject({ code: 'ADMIN_LOCKED' });
    await expect(
      service.login('ops', 'Bombcat-Test-Pass-1!', { ip: '127.0.0.1', userAgent: null, requestId: null })
    ).rejects.toMatchObject({ code: 'ADMIN_LOCKED' });

    clock.advance(16 * 60 * 1000);
    const after = await service.login('ops', 'Bombcat-Test-Pass-1!', {
      ip: '127.0.0.1',
      userAgent: null,
      requestId: null,
    });
    expect(after.admin.username).toBe('ops');
  });

  it('会话过期、空闲超时与撤销后不能继续访问', async () => {
    const { service, store, clock } = await buildService();
    await store.createAdmin(await adminRecord({ username: 'ops' }));
    const login = await service.login('ops', 'Bombcat-Test-Pass-1!', {
      ip: '127.0.0.1',
      userAgent: null,
      requestId: null,
    });
    await expect(service.authenticate(login.sessionToken)).resolves.not.toBeNull();

    clock.advance(11 * 60 * 1000);
    await expect(service.authenticate(login.sessionToken)).resolves.toBeNull();

    const second = await service.login('ops', 'Bombcat-Test-Pass-1!', {
      ip: '127.0.0.1',
      userAgent: null,
      requestId: null,
    });
    const principal = await service.authenticate(second.sessionToken);
    expect(principal).not.toBeNull();
    clock.advance(61 * 60 * 1000);
    await expect(service.authenticate(second.sessionToken)).resolves.toBeNull();
  });

  it('CSRF 令牌与会话绑定', async () => {
    const { service, store } = await buildService();
    await store.createAdmin(await adminRecord({ username: 'ops' }));
    const login = await service.login('ops', 'Bombcat-Test-Pass-1!', {
      ip: '127.0.0.1',
      userAgent: null,
      requestId: null,
    });
    await expect(service.verifyCsrf(login.sessionToken, login.csrfToken)).resolves.toBe(true);
    await expect(service.verifyCsrf(login.sessionToken, 'forged')).resolves.toBe(false);
    await expect(service.verifyCsrf('wrong-token', login.csrfToken)).resolves.toBe(false);
  });

  it('角色权限矩阵：只读不能导出审计，运营不能管理管理员', async () => {
    const { service, store } = await buildService();
    await store.createAdmin(await adminRecord({ username: 'viewer', role: 'viewer' }));
    const viewer = await service.login('viewer', 'Bombcat-Test-Pass-1!', {
      ip: '127.0.0.1',
      userAgent: null,
      requestId: null,
    });
    const viewerPrincipal = await service.authenticate(viewer.sessionToken);
    expect(viewerPrincipal?.permissions).not.toContain('audit.export');
    expect(viewerPrincipal?.permissions).not.toContain('audit.read');
    expect(viewerPrincipal?.permissions).not.toContain('admins.manage');
    await expect(
      service.listAuditForExport(viewerPrincipal as AdminPrincipal, {}, { requestId: null, ip: null })
    ).rejects.toMatchObject({ code: 'ADMIN_FORBIDDEN' });

    await store.createAdmin(await adminRecord({ username: 'operator', role: 'operator' }));
    const operator = await service.login('operator', 'Bombcat-Test-Pass-1!', {
      ip: '127.0.0.1',
      userAgent: null,
      requestId: null,
    });
    const operatorPrincipal = await service.authenticate(operator.sessionToken);
    expect(operatorPrincipal?.permissions).toContain('audit.read');
    expect(operatorPrincipal?.permissions).not.toContain('audit.export');
    await expect(service.listAdmins(operatorPrincipal as AdminPrincipal)).rejects.toMatchObject({
      code: 'ADMIN_FORBIDDEN',
    });
  });

  it('不允许停用最后一个有效超级管理员', async () => {
    const { service, store } = await buildService();
    const target = await adminRecord({ username: 'only-super', role: 'super_admin' });
    await store.createAdmin(target);
    const forged: AdminPrincipal = {
      adminId: 'forged-operator',
      username: 'forged',
      displayName: 'forged',
      role: 'operator',
      permissions: ['admins.manage'],
      sessionId: 'forged-session',
      expiresAt: BASE + 60_000,
    };
    await expect(
      service.updateAdmin(forged, target.id, { status: 'disabled' }, { requestId: null, ip: null })
    ).rejects.toMatchObject({ code: 'ADMIN_LAST_SUPER' });
    await expect(
      service.updateAdmin(forged, target.id, { role: 'viewer' }, { requestId: null, ip: null })
    ).rejects.toMatchObject({ code: 'ADMIN_LAST_SUPER' });
  });
});

describe('后台只读查询与统计一致性', () => {
  async function seed() {
    const { clock, memory, store, service } = await buildService();
    await store.createAdmin(await adminRecord({ username: 'root', role: 'super_admin' }));
    const login = await service.login('root', 'Bombcat-Test-Pass-1!', {
      ip: '127.0.0.1',
      userAgent: null,
      requestId: null,
    });
    const principal = (await service.authenticate(login.sessionToken)) as AdminPrincipal;

    memory.guests.set('player-a', { id: 'player-a', status: 'active', createdAt: BASE - 1000 });
    memory.guests.set('player-b', { id: 'player-b', status: 'active', createdAt: BASE - 2000 });
    memory.rooms.set(
      'room-1',
      roomRecord({
        id: 'room-1',
        code: 'ABC234',
        status: 'finished',
        hostPlayerId: 'player-a',
        players: [
          { playerId: 'player-a', nickname: '玩家A', seat: 1 },
          { playerId: 'player-b', nickname: '玩家B', seat: 2 },
        ],
        createdAt: BASE - 60_000,
      })
    );
    memory.rooms.set(
      'room-2',
      roomRecord({
        id: 'room-2',
        code: 'XYZ789',
        status: 'closed',
        hostPlayerId: 'player-b',
        players: [{ playerId: 'player-b', nickname: '玩家B', seat: 1 }],
        createdAt: BASE - 30_000,
        updatedAt: BASE - 20_000,
      })
    );
    memory.games.set(
      'game-1',
      gameRecord({
        id: 'game-1',
        roomId: 'room-1',
        gameNo: 1,
        status: 'finished',
        createdAt: BASE - 50_000,
        endedAt: BASE - 20_000,
        winnerPlayerId: 'player-a',
      })
    );
    memory.games.set(
      'game-2',
      gameRecord({
        id: 'game-2',
        roomId: 'room-1',
        gameNo: 2,
        status: 'abandoned',
        createdAt: BASE - 15_000,
        endedAt: BASE - 5_000,
        winnerPlayerId: null,
      })
    );
    memory.participants.set('game-1', [
      { gameId: 'game-1', playerId: 'player-a', seat: 1, nickname: '玩家A', createdAt: BASE - 50_000 },
      { gameId: 'game-1', playerId: 'player-b', seat: 2, nickname: '玩家B', createdAt: BASE - 50_000 },
    ]);
    memory.actions.set('game-1:a:req-1', {
      gameId: 'game-1',
      roomId: 'room-1',
      playerId: 'player-a',
      reqId: 'req-1',
      actionType: 'DRAW_CARD',
      stateVersion: 3,
      resultCode: 'OK',
      actionPayload: { secret: 'hidden' },
      result: { stateVersion: 3, finished: false },
    });
    return { clock, memory, store, service, principal };
  }

  it('概览与统计结果与原始数据一致', async () => {
    const { service, principal, clock } = await seed();
    const from = BASE - 3_600_000;
    const to = BASE;
    const dashboard = await service.dashboard(principal, from, to);
    expect(dashboard.totals.roomTotal).toBe(2);
    expect(dashboard.totals.gameTotal).toBe(2);
    expect(dashboard.totals.finishedGameTotal).toBe(1);
    expect(dashboard.totals.completionRate).toBeCloseTo(0.5);
    expect(dashboard.totals.averageDurationMs).toBe(20_000);
    expect(dashboard.daily.length).toBeGreaterThan(0);
    expect(dashboard.roomSizeDistribution).toEqual([
      { key: '1', count: 1 },
      { key: '2', count: 1 },
    ]);

    const statistics = await service.statistics(principal, from, to);
    expect(statistics.gameStatusDistribution).toEqual([
      { key: 'abandoned', count: 1 },
      { key: 'finished', count: 1 },
    ]);
    clock.advance(1000);
  });

  it('玩家列表与详情标注昵称来源且不泄露会话哈希', async () => {
    const { service, principal, memory } = await seed();
    memory.sessions.set('session-1', {
      id: 'session-1',
      guestId: 'player-a',
      tokenHash: 'super-secret-hash',
      createdAt: BASE - 5000,
      expiresAt: BASE + 5000,
      revokedAt: null,
      lastSeenAt: BASE - 1000,
    });
    const list = await service.listPlayers(principal, { page: '1', pageSize: '1000' });
    expect(list.page).toBe(1);
    expect(list.pageSize).toBe(100);
    const playerA = list.items.find(item => item.playerId === 'player-a');
    expect(playerA?.nickname).toBe('玩家A');
    expect(playerA?.nicknameSource).toBe('room');
    const detail = await service.playerDetail(principal, 'player-a', { requestId: null, ip: null });
    expect(detail.sessions[0]?.expired).toBe(false);
    expect(JSON.stringify(detail)).not.toContain('super-secret-hash');
    expect(JSON.stringify(detail)).not.toContain('tokenHash');
  });

  it('对局详情只返回参与者与动作类型计数，不返回动作载荷', async () => {
    const { service, principal } = await seed();
    const detail = await service.gameDetail(principal, 'game-1', { requestId: null, ip: null });
    expect(detail.participants).toEqual([
      { playerId: 'player-a', seat: 1, nickname: '玩家A' },
      { playerId: 'player-b', seat: 2, nickname: '玩家B' },
    ]);
    expect(detail.actionStats).toEqual([
      { actionType: 'DRAW_CARD', count: 1, lastStateVersion: 3 },
    ]);
    const serialised = JSON.stringify(detail);
    expect(serialised).not.toContain('actionPayload');
    expect(serialised).not.toContain('hidden');
    expect(serialised).not.toContain('rngState');
  });

  it('审计导出写入导出事件并受时间范围限制', async () => {
    const { service, principal } = await seed();
    const rows = await service.listAuditForExport(
      principal,
      { from: BASE - 60_000, to: BASE },
      { requestId: 'req-export', ip: '127.0.0.1' }
    );
    expect(rows.length).toBeGreaterThan(0);
    const audit = await service.listAudit(principal, { pageSize: '50' }, { requestId: null, ip: null });
    expect(audit.items.some(item => item.eventType === 'audit.export')).toBe(true);
    await expect(
      service.listAuditForExport(
        principal,
        { from: BASE - 40 * 24 * 3600_000, to: BASE },
        { requestId: null, ip: null }
      )
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });

  it('审计日志按 90 天保留期清理', async () => {
    const { service, store, clock } = await seed();
    await store.appendAdminAudit({
      adminId: null,
      actorUsername: 'old',
      eventType: 'auth.login.failure',
      targetType: null,
      targetId: null,
      result: 'failure',
      requestId: null,
      ip: null,
      detail: {},
      createdAt: BASE - 91 * 24 * 3600_000,
    });
    const removed = await service.purgeExpiredAuditLogs(clock.now());
    expect(removed).toBe(1);
  });
});
