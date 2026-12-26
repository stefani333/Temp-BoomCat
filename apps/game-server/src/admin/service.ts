import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { AppError } from '../common/errors';
import type { Clock } from '../common/clock';
import { hashPassword, validatePasswordPolicy, verifyPassword } from './password';
import {
  ADMIN_ROLE_LABELS,
  isAdminRole,
  permissionsForRole,
  roleDefinitions,
  type AdminPermission,
  type AdminRole,
} from './permissions';
import { AdminIpPolicy, parseIpAllowlist } from './ip-allowlist';
import type {
  AdminAuditQuery,
  AdminAuditRecord,
  AdminAuditResult,
  AdminPrincipal,
  AdminSessionRecord,
  AdminStore,
  AdminUserRecord,
  GameDetail,
  GameSummary,
  PageResult,
  PlayerDetail,
  PlayerSummary,
  RoomDetail,
  RoomSummary,
  StatisticsSnapshot,
} from './store';
import { resolveTimeZone } from './time';

export const ADMIN_SESSION_COOKIE = 'bombcat.admin.session';
export const ADMIN_CSRF_COOKIE = 'bombcat.admin.csrf';
export const ADMIN_CSRF_HEADER = 'x-admin-csrf';
export const AUDIT_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
export const AUDIT_EXPORT_MAX_RANGE_MS = 31 * 24 * 60 * 60 * 1000;
export const AUDIT_EXPORT_MAX_ROWS = 5000;
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export interface AdminConfig {
  sessionTtlMs: number;
  sessionIdleMs: number;
  maxFailedAttempts: number;
  lockMs: number;
  ipPolicy: AdminIpPolicy;
  cookieSecure: boolean;
  timeZone: string;
  loginRateLimit: number;
  bootstrap: {
    username: string | null;
    password: string | null;
    confirm: boolean;
  };
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/** 从环境变量构建后台配置；不读取、不记录任何密钥内容。 */
export function createAdminConfig(env: NodeJS.ProcessEnv = process.env): AdminConfig {
  const production = env.NODE_ENV === 'production';
  return {
    sessionTtlMs: positiveInt(env.BOMBCAT_ADMIN_SESSION_TTL_MS, 8 * 60 * 60 * 1000),
    sessionIdleMs: positiveInt(env.BOMBCAT_ADMIN_SESSION_IDLE_MS, 30 * 60 * 1000),
    maxFailedAttempts: positiveInt(env.BOMBCAT_ADMIN_MAX_FAILED, 5),
    lockMs: positiveInt(env.BOMBCAT_ADMIN_LOCK_MS, 15 * 60 * 1000),
    ipPolicy: new AdminIpPolicy({
      allowlist: parseIpAllowlist(env.BOMBCAT_ADMIN_IP_ALLOWLIST),
      trustedProxies: parseIpAllowlist(env.BOMBCAT_ADMIN_TRUSTED_PROXIES),
      // 生产环境白名单为空时拒绝所有请求，避免部署遗漏导致后台裸奔。
      allowWhenEmpty: !production,
    }),
    cookieSecure: env.BOMBCAT_ADMIN_COOKIE_SECURE === '0' ? false : production,
    timeZone: resolveTimeZone(env.BOMBCAT_ADMIN_TZ),
    loginRateLimit: positiveInt(env.BOMBCAT_ADMIN_LOGIN_PER_MIN, 10),
    bootstrap: {
      username: env.BOMBCAT_ADMIN_BOOTSTRAP_USERNAME?.trim() || null,
      password: env.BOMBCAT_ADMIN_BOOTSTRAP_PASSWORD || null,
      confirm: env.BOMBCAT_ADMIN_BOOTSTRAP_CONFIRM === '1',
    },
  };
}

export interface AdminView {
  adminId: string;
  username: string;
  displayName: string;
  role: AdminRole;
  roleLabel: string;
  status: 'active' | 'disabled';
  permissions: AdminPermission[];
  failedLoginAttempts: number;
  lockedUntil: number | null;
  lastLoginAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface LoginResult {
  admin: AdminView;
  sessionToken: string;
  csrfToken: string;
  expiresAt: number;
}

export interface LoginContext {
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export interface AuditContext {
  requestId: string | null;
  ip: string | null;
}

export interface AdminServiceOptions {
  store: AdminStore;
  clock: Clock;
  config?: AdminConfig;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function toView(record: AdminUserRecord): AdminView {
  return {
    adminId: record.id,
    username: record.username,
    displayName: record.displayName,
    role: record.role,
    roleLabel: ADMIN_ROLE_LABELS[record.role],
    status: record.status,
    permissions: permissionsForRole(record.role),
    failedLoginAttempts: record.failedLoginAttempts,
    lockedUntil: record.lockedUntil,
    lastLoginAt: record.lastLoginAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function pageSize(input: unknown): number {
  const value = Number(input ?? DEFAULT_PAGE_SIZE);
  if (!Number.isInteger(value) || value < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(value, MAX_PAGE_SIZE);
}

function page(input: unknown): number {
  const value = Number(input ?? 1);
  return Number.isInteger(value) && value >= 1 ? value : 1;
}

function readPackageVersion(): string {
  try {
    const raw = readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: string };
    return typeof parsed.version === 'string' ? parsed.version : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** 后台核心服务：认证、会话、权限、审计与只读查询。 */
export class AdminService {
  private readonly config: AdminConfig;

  private readonly dummyHash: Promise<string>;

  constructor(private readonly options: AdminServiceOptions) {
    this.config = options.config ?? createAdminConfig();
    this.dummyHash = hashPassword('Bombcat-Dummy-Password-9!');
  }

  get ipPolicy(): AdminIpPolicy {
    return this.config.ipPolicy;
  }

  get cookieSecure(): boolean {
    return this.config.cookieSecure;
  }

  get sessionTtlMs(): number {
    return this.config.sessionTtlMs;
  }

  get loginRateLimit(): number {
    return this.config.loginRateLimit;
  }

  get timeZone(): string {
    return this.config.timeZone;
  }

  get version(): string {
    return readPackageVersion();
  }

  private now(): number {
    return this.options.clock.now();
  }

  /**
   * 受控初始化：仅在没有任何管理员且显式确认时创建超级管理员。
   * 不在代码中写入默认密码，不提供任何注册接口。
   */
  async ensureBootstrapAdmin(): Promise<void> {
    const { username, password, confirm } = this.config.bootstrap;
    const existing = await this.options.store.listAdmins();
    if (existing.length > 0) return;
    if (!confirm || !username || !password) return;
    const policy = validatePasswordPolicy(password, username);
    if (!policy.ok) {
      throw new Error(`初始管理员密码不符合策略：${policy.errors.join('；')}`);
    }
    const now = this.now();
    const record: AdminUserRecord = {
      id: randomUUID(),
      username,
      passwordHash: await hashPassword(password),
      displayName: username,
      role: 'super_admin',
      status: 'active',
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
      passwordChangedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    await this.options.store.createAdmin(record);
    process.stdout.write(
      JSON.stringify({
        module: 'game-server',
        event: 'admin_bootstrap_created',
        username,
        role: 'super_admin',
      }) + '\n'
    );
  }

  private async writeAudit(input: {
    adminId: string | null;
    actorUsername: string | null;
    eventType: string;
    targetType?: string | null;
    targetId?: string | null;
    result: AdminAuditResult;
    context: AuditContext;
    detail?: Record<string, unknown>;
  }): Promise<void> {
    const record: AdminAuditRecord = {
      adminId: input.adminId,
      actorUsername: input.actorUsername,
      eventType: input.eventType,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      result: input.result,
      requestId: input.context.requestId,
      ip: input.context.ip,
      detail: input.detail ?? {},
      createdAt: this.now(),
    };
    await this.options.store.appendAdminAudit(record);
  }

  async login(usernameInput: unknown, passwordInput: unknown, context: LoginContext): Promise<LoginResult> {
    const username = typeof usernameInput === 'string' ? usernameInput.trim() : '';
    const password = typeof passwordInput === 'string' ? passwordInput : '';
    if (!username || !password) {
      throw new AppError('ADMIN_INVALID_CREDENTIALS', '账号或密码不正确', { httpStatus: 401 });
    }
    const record = await this.options.store.findAdminByUsername(username);
    if (!record) {
      await verifyPassword(await this.dummyHash, password);
      await this.writeAudit({
        adminId: null,
        actorUsername: username.slice(0, 64),
        eventType: 'auth.login.failure',
        result: 'failure',
        context: { requestId: context.requestId, ip: context.ip },
        detail: { reason: 'unknown_account' },
      });
      throw new AppError('ADMIN_INVALID_CREDENTIALS', '账号或密码不正确', { httpStatus: 401 });
    }
    const now = this.now();
    if (record.status !== 'active') {
      await this.writeAudit({
        adminId: record.id,
        actorUsername: record.username,
        eventType: 'auth.login.failure',
        result: 'denied',
        context: { requestId: context.requestId, ip: context.ip },
        detail: { reason: 'disabled' },
      });
      throw new AppError('ADMIN_INVALID_CREDENTIALS', '账号或密码不正确', { httpStatus: 401 });
    }
    if (record.lockedUntil !== null && record.lockedUntil > now) {
      await this.writeAudit({
        adminId: record.id,
        actorUsername: record.username,
        eventType: 'auth.login.locked',
        result: 'denied',
        context: { requestId: context.requestId, ip: context.ip },
      });
      throw new AppError('ADMIN_LOCKED', '登录失败次数过多，请稍后再试', { httpStatus: 423 });
    }
    const matched = await verifyPassword(record.passwordHash, password);
    if (!matched) {
      const attempts = record.failedLoginAttempts + 1;
      const locked = attempts >= this.config.maxFailedAttempts;
      await this.options.store.updateAdmin({
        ...record,
        failedLoginAttempts: locked ? 0 : attempts,
        lockedUntil: locked ? now + this.config.lockMs : record.lockedUntil,
        updatedAt: now,
      });
      await this.writeAudit({
        adminId: record.id,
        actorUsername: record.username,
        eventType: locked ? 'auth.login.locked' : 'auth.login.failure',
        result: locked ? 'denied' : 'failure',
        context: { requestId: context.requestId, ip: context.ip },
        detail: { attempts },
      });
      throw locked
        ? new AppError('ADMIN_LOCKED', '登录失败次数过多，请稍后再试', { httpStatus: 423 })
        : new AppError('ADMIN_INVALID_CREDENTIALS', '账号或密码不正确', { httpStatus: 401 });
    }

    const token = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(24).toString('base64url');
    const expiresAt = now + this.config.sessionTtlMs;
    const session: AdminSessionRecord = {
      id: randomUUID(),
      adminId: record.id,
      tokenHash: sha256(token),
      csrfTokenHash: sha256(csrfToken),
      createdAt: now,
      expiresAt,
      lastSeenAt: now,
      revokedAt: null,
      ip: context.ip,
      userAgent: context.userAgent ? context.userAgent.slice(0, 256) : null,
    };
    await this.options.store.createAdminSession(session);
    await this.options.store.updateAdmin({
      ...record,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: now,
      updatedAt: now,
    });
    await this.writeAudit({
      adminId: record.id,
      actorUsername: record.username,
      eventType: 'auth.login.success',
      result: 'success',
      context: { requestId: context.requestId, ip: context.ip },
    });
    return {
      admin: toView({ ...record, failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: now }),
      sessionToken: token,
      csrfToken,
      expiresAt,
    };
  }

  /** 解析会话；过期、撤销、空闲超时或账号停用一律返回 null。 */
  async authenticate(token: unknown): Promise<AdminPrincipal | null> {
    if (typeof token !== 'string' || token.length < 20) return null;
    const session = await this.options.store.findAdminSessionByTokenHash(sha256(token));
    if (!session) return null;
    const now = this.now();
    if (session.revokedAt !== null) return null;
    if (session.expiresAt <= now) {
      await this.options.store.revokeAdminSession(session.id, now);
      return null;
    }
    if (now - session.lastSeenAt > this.config.sessionIdleMs) {
      await this.options.store.revokeAdminSession(session.id, now);
      return null;
    }
    const admin = await this.options.store.findAdminById(session.adminId);
    if (!admin || admin.status !== 'active') return null;
    await this.options.store.touchAdminSession(session.id, now);
    return {
      adminId: admin.id,
      username: admin.username,
      displayName: admin.displayName,
      role: admin.role,
      permissions: permissionsForRole(admin.role),
      sessionId: session.id,
      expiresAt: session.expiresAt,
    };
  }

  /** CSRF 双提交校验：请求头必须与会话中保存的 CSRF 哈希匹配。 */
  async verifyCsrf(token: unknown, headerValue: unknown): Promise<boolean> {
    if (typeof token !== 'string' || typeof headerValue !== 'string') return false;
    const session = await this.options.store.findAdminSessionByTokenHash(sha256(token));
    if (!session) return false;
    const expected = Buffer.from(session.csrfTokenHash, 'hex');
    const actual = Buffer.from(sha256(headerValue), 'hex');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  requirePermission(principal: AdminPrincipal, permission: AdminPermission): void {
    if (!principal.permissions.includes(permission)) {
      throw new AppError('ADMIN_FORBIDDEN', '没有执行该操作的权限', { httpStatus: 403 });
    }
  }

  async logout(principal: AdminPrincipal, context: AuditContext): Promise<void> {
    await this.options.store.revokeAdminSession(principal.sessionId, this.now());
    await this.writeAudit({
      adminId: principal.adminId,
      actorUsername: principal.username,
      eventType: 'auth.logout',
      result: 'success',
      context,
    });
  }

  async recordDenied(
    principal: AdminPrincipal | null,
    permission: string,
    context: AuditContext,
    targetType?: string
  ): Promise<void> {
    await this.writeAudit({
      adminId: principal?.adminId ?? null,
      actorUsername: principal?.username ?? null,
      eventType: 'access.denied',
      targetType: targetType ?? null,
      result: 'denied',
      context,
      detail: { permission },
    });
  }

  async recordRead(
    principal: AdminPrincipal,
    targetType: string,
    targetId: string | null,
    context: AuditContext
  ): Promise<void> {
    await this.writeAudit({
      adminId: principal.adminId,
      actorUsername: principal.username,
      eventType: 'data.read.sensitive',
      targetType,
      targetId,
      result: 'success',
      context,
    });
  }

  // ===== 管理员管理 =====

  async listAdmins(principal: AdminPrincipal): Promise<AdminView[]> {
    this.requirePermission(principal, 'admins.read');
    const records = await this.options.store.listAdmins();
    return records.map(toView);
  }

  async createAdmin(
    principal: AdminPrincipal,
    input: { username?: unknown; password?: unknown; displayName?: unknown; role?: unknown },
    context: AuditContext
  ): Promise<AdminView> {
    this.requirePermission(principal, 'admins.manage');
    const username = typeof input.username === 'string' ? input.username.trim() : '';
    const displayName =
      typeof input.displayName === 'string' && input.displayName.trim()
        ? input.displayName.trim()
        : username;
    const role = input.role;
    if (!/^[A-Za-z0-9._-]{3,64}$/.test(username)) {
      throw new AppError('INVALID_ARGUMENT', '账号必须为 3 至 64 位字母、数字、点、下划线或短横线', {
        httpStatus: 400,
      });
    }
    if (displayName.length < 1 || displayName.length > 64) {
      throw new AppError('INVALID_ARGUMENT', '显示名称长度必须为 1 至 64', { httpStatus: 400 });
    }
    if (!isAdminRole(role)) {
      throw new AppError('INVALID_ARGUMENT', '角色不合法', { httpStatus: 400 });
    }
    const policy = validatePasswordPolicy(input.password, username);
    if (!policy.ok) {
      throw new AppError('INVALID_ARGUMENT', policy.errors.join('；'), { httpStatus: 400 });
    }
    if (await this.options.store.findAdminByUsername(username)) {
      throw new AppError('ADMIN_EXISTS', '管理员账号已存在', { httpStatus: 409 });
    }
    const now = this.now();
    const record: AdminUserRecord = {
      id: randomUUID(),
      username,
      passwordHash: await hashPassword(input.password as string),
      displayName,
      role,
      status: 'active',
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
      passwordChangedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    await this.options.store.createAdmin(record);
    await this.writeAudit({
      adminId: principal.adminId,
      actorUsername: principal.username,
      eventType: 'admin.created',
      targetType: 'admin',
      targetId: record.id,
      result: 'success',
      context,
      detail: { role },
    });
    return toView(record);
  }

  async updateAdmin(
    principal: AdminPrincipal,
    adminId: string,
    input: { role?: unknown; status?: unknown; displayName?: unknown },
    context: AuditContext
  ): Promise<AdminView> {
    this.requirePermission(principal, 'admins.manage');
    const record = await this.options.store.findAdminById(adminId);
    if (!record) {
      throw new AppError('RESOURCE_NOT_FOUND', '管理员不存在', { httpStatus: 404 });
    }
    const now = this.now();
    const next: AdminUserRecord = { ...record, updatedAt: now };
    const changes: Record<string, unknown> = {};

    if (input.role !== undefined) {
      if (!isAdminRole(input.role)) {
        throw new AppError('INVALID_ARGUMENT', '角色不合法', { httpStatus: 400 });
      }
      if (record.id === principal.adminId && input.role !== record.role) {
        throw new AppError('ADMIN_SELF_CHANGE_FORBIDDEN', '不能修改自己的角色', { httpStatus: 403 });
      }
      if (record.role !== input.role) {
        if (record.role === 'super_admin' && input.role !== 'super_admin') {
          const remaining = await this.options.store.countActiveSuperAdmins(record.id);
          if (remaining === 0) {
            throw new AppError('ADMIN_LAST_SUPER', '不能移除最后一个有效超级管理员', {
              httpStatus: 409,
            });
          }
        }
        changes.role = input.role;
        next.role = input.role;
      }
    }

    if (input.status !== undefined) {
      if (input.status !== 'active' && input.status !== 'disabled') {
        throw new AppError('INVALID_ARGUMENT', '状态不合法', { httpStatus: 400 });
      }
      if (record.id === principal.adminId && input.status !== record.status) {
        throw new AppError('ADMIN_SELF_CHANGE_FORBIDDEN', '不能修改自己的状态', { httpStatus: 403 });
      }
      if (record.status !== input.status) {
        if (record.role === 'super_admin' && input.status === 'disabled') {
          const remaining = await this.options.store.countActiveSuperAdmins(record.id);
          if (remaining === 0) {
            throw new AppError('ADMIN_LAST_SUPER', '不能停用最后一个有效超级管理员', {
              httpStatus: 409,
            });
          }
        }
        changes.status = input.status;
        next.status = input.status;
      }
    }

    if (input.displayName !== undefined) {
      const displayName = typeof input.displayName === 'string' ? input.displayName.trim() : '';
      if (displayName.length < 1 || displayName.length > 64) {
        throw new AppError('INVALID_ARGUMENT', '显示名称长度必须为 1 至 64', { httpStatus: 400 });
      }
      if (displayName !== record.displayName) {
        changes.displayName = displayName;
        next.displayName = displayName;
      }
    }

    if (Object.keys(changes).length === 0) return toView(record);

    await this.options.store.updateAdmin(next);
    if (changes.role !== undefined || changes.status === 'disabled') {
      await this.options.store.revokeAdminSessions(record.id, now);
    }
    await this.writeAudit({
      adminId: principal.adminId,
      actorUsername: principal.username,
      eventType: changes.status !== undefined ? 'admin.status.changed' : 'admin.role.changed',
      targetType: 'admin',
      targetId: record.id,
      result: 'success',
      context,
      detail: changes,
    });
    return toView(next);
  }

  listRoles() {
    return roleDefinitions();
  }

  // ===== 只读查询 =====

  async dashboard(principal: AdminPrincipal, from: number, to: number) {
    this.requirePermission(principal, 'dashboard.read');
    const canReadAudit = principal.permissions.includes('audit.read');
    const [totals, daily, roomSizes, gameStatuses, rooms, games, audit] = await Promise.all([
      this.options.store.dashboardTotals(from, to),
      this.options.store.dailyTrend(from, to, this.timeZone),
      this.options.store.roomSizeDistribution(from, to),
      this.options.store.gameStatusDistribution(from, to),
      this.options.store.recentRooms(5),
      this.options.store.recentGames(5),
      canReadAudit
        ? this.options.store.listAdminAudit({ page: 1, pageSize: 5 })
        : Promise.resolve({ items: [], total: 0, page: 1, pageSize: 5 }),
    ]);
    return {
      range: { from, to, timeZone: this.timeZone },
      totals,
      daily,
      roomSizeDistribution: roomSizes,
      gameStatusDistribution: gameStatuses,
      recentRooms: rooms,
      recentGames: games,
      recentEvents: audit.items.map(item => ({
        id: item.id,
        createdAt: item.createdAt,
        eventType: item.eventType,
        actorUsername: item.actorUsername,
        result: item.result,
      })),
    };
  }

  async statistics(principal: AdminPrincipal, from: number, to: number): Promise<StatisticsSnapshot & { range: { from: number; to: number; timeZone: string } }> {
    this.requirePermission(principal, 'statistics.read');
    const [daily, roomSizeDistribution, gameStatusDistribution] = await Promise.all([
      this.options.store.dailyTrend(from, to, this.timeZone),
      this.options.store.roomSizeDistribution(from, to),
      this.options.store.gameStatusDistribution(from, to),
    ]);
    return {
      range: { from, to, timeZone: this.timeZone },
      daily,
      roomSizeDistribution,
      gameStatusDistribution,
    };
  }

  async listPlayers(principal: AdminPrincipal, query: Record<string, unknown>): Promise<PageResult<PlayerSummary>> {
    this.requirePermission(principal, 'players.read');
    return this.options.store.listPlayers({
      page: page(query.page),
      pageSize: pageSize(query.pageSize),
      keyword: typeof query.keyword === 'string' && query.keyword.trim() ? query.keyword.trim() : undefined,
      from: typeof query.from === 'number' ? query.from : undefined,
      to: typeof query.to === 'number' ? query.to : undefined,
    });
  }

  async playerDetail(
    principal: AdminPrincipal,
    playerId: string,
    context: AuditContext
  ): Promise<PlayerDetail> {
    this.requirePermission(principal, 'players.read');
    const detail = await this.options.store.getPlayerDetail(playerId, 20);
    if (!detail) throw new AppError('RESOURCE_NOT_FOUND', '玩家不存在', { httpStatus: 404 });
    await this.recordRead(principal, 'player', playerId, context);
    return detail;
  }

  async listRooms(principal: AdminPrincipal, query: Record<string, unknown>): Promise<PageResult<RoomSummary>> {
    this.requirePermission(principal, 'rooms.read');
    return this.options.store.listRooms({
      page: page(query.page),
      pageSize: pageSize(query.pageSize),
      code: typeof query.code === 'string' && query.code.trim() ? query.code.trim() : undefined,
      status: typeof query.status === 'string' && query.status.trim() ? query.status.trim() : undefined,
      from: typeof query.from === 'number' ? query.from : undefined,
      to: typeof query.to === 'number' ? query.to : undefined,
    });
  }

  async roomDetail(
    principal: AdminPrincipal,
    roomId: string,
    context: AuditContext
  ): Promise<RoomDetail> {
    this.requirePermission(principal, 'rooms.read');
    const detail = await this.options.store.getRoomDetail(roomId);
    if (!detail) throw new AppError('RESOURCE_NOT_FOUND', '房间不存在', { httpStatus: 404 });
    await this.recordRead(principal, 'room', roomId, context);
    return detail;
  }

  async listGames(principal: AdminPrincipal, query: Record<string, unknown>): Promise<PageResult<GameSummary>> {
    this.requirePermission(principal, 'games.read');
    return this.options.store.listGames({
      page: page(query.page),
      pageSize: pageSize(query.pageSize),
      gameId: typeof query.gameId === 'string' && query.gameId.trim() ? query.gameId.trim() : undefined,
      roomCode: typeof query.roomCode === 'string' && query.roomCode.trim() ? query.roomCode.trim() : undefined,
      status: typeof query.status === 'string' && query.status.trim() ? query.status.trim() : undefined,
      winnerPlayerId:
        typeof query.winnerPlayerId === 'string' && query.winnerPlayerId.trim()
          ? query.winnerPlayerId.trim()
          : undefined,
      from: typeof query.from === 'number' ? query.from : undefined,
      to: typeof query.to === 'number' ? query.to : undefined,
    });
  }

  async gameDetail(
    principal: AdminPrincipal,
    gameId: string,
    context: AuditContext
  ): Promise<GameDetail> {
    this.requirePermission(principal, 'games.read');
    const detail = await this.options.store.getGameDetail(gameId);
    if (!detail) throw new AppError('RESOURCE_NOT_FOUND', '对局不存在', { httpStatus: 404 });
    await this.recordRead(principal, 'game', gameId, context);
    return detail;
  }

  // ===== 审计 =====

  private async queryAudit(
    principal: AdminPrincipal,
    query: Record<string, unknown>
  ): Promise<PageResult<AdminAuditRecord>> {
    this.requirePermission(principal, 'audit.read');
    const result = typeof query.result === 'string' ? query.result : undefined;
    if (result && !['success', 'failure', 'denied'].includes(result)) {
      throw new AppError('INVALID_ARGUMENT', '结果筛选不合法', { httpStatus: 400 });
    }
    return this.options.store.listAdminAudit({
      page: page(query.page),
      pageSize: pageSize(query.pageSize),
      adminId: typeof query.adminId === 'string' && query.adminId.trim() ? query.adminId.trim() : undefined,
      eventType:
        typeof query.eventType === 'string' && query.eventType.trim() ? query.eventType.trim() : undefined,
      result: result as AdminAuditResult | undefined,
      from: typeof query.from === 'number' ? query.from : undefined,
      to: typeof query.to === 'number' ? query.to : undefined,
    });
  }

  async listAudit(
    principal: AdminPrincipal,
    query: Record<string, unknown>,
    context: AuditContext
  ): Promise<PageResult<AdminAuditRecord>> {
    const result = await this.queryAudit(principal, query);
    await this.recordRead(principal, 'audit_log', null, context);
    return result;
  }

  async auditDetail(
    principal: AdminPrincipal,
    id: string,
    context: AuditContext
  ): Promise<AdminAuditRecord> {
    this.requirePermission(principal, 'audit.read');
    const record = await this.options.store.findAdminAuditById(id);
    if (!record) throw new AppError('RESOURCE_NOT_FOUND', '审计日志不存在', { httpStatus: 404 });
    await this.recordRead(principal, 'audit_log', id, context);
    return record;
  }

  async listAuditForExport(
    principal: AdminPrincipal,
    filters: { adminId?: string; from?: number; to?: number; eventType?: string; result?: string },
    context: AuditContext
  ): Promise<AdminAuditRecord[]> {
    this.requirePermission(principal, 'audit.export');
    const to = filters.to ?? this.now();
    const from = filters.from ?? to - 7 * 24 * 60 * 60 * 1000;
    if (to < from) throw new AppError('INVALID_ARGUMENT', '结束时间不能早于开始时间', { httpStatus: 400 });
    if (to - from > AUDIT_EXPORT_MAX_RANGE_MS) {
      throw new AppError('INVALID_ARGUMENT', '审计导出时间范围不能超过 31 天', { httpStatus: 400 });
    }
    const items = await this.options.store.listAdminAuditForExport(
      {
        adminId: filters.adminId,
        eventType: filters.eventType,
        result: filters.result as AdminAuditResult | undefined,
        from,
        to,
      },
      AUDIT_EXPORT_MAX_ROWS
    );
    // 导出行为本身必须留痕，且记录条数，不记录导出内容。
    await this.writeAudit({
      adminId: principal.adminId,
      actorUsername: principal.username,
      eventType: 'audit.export',
      targetType: 'audit_log',
      result: 'success',
      context,
      detail: { from, to, rows: items.length, maxRows: AUDIT_EXPORT_MAX_ROWS },
    });
    return items;
  }

  async purgeExpiredAuditLogs(now: number = this.now()): Promise<number> {
    return this.options.store.purgeAdminAuditBefore(now - AUDIT_RETENTION_MS);
  }
}
