import { formatDay, dayStart, resolveTimeZone } from './time';
import { Body, Controller, Get, Inject, Param, Patch, Post, Query } from '@midwayjs/core';
import { Context } from '@midwayjs/koa';
import { AppError, toApiError } from '../common/errors';
import { requestIdFromContext } from '../common/request-id';
import { RATE_LIMITS } from '../common/rate-limit';
import type { AdminPermission } from './permissions';
import type { AdminPrincipal, AdminAuditRecord } from './store';
import {
  ADMIN_CSRF_COOKIE,
  ADMIN_CSRF_HEADER,
  ADMIN_SESSION_COOKIE,
  AdminService,
  type AuditContext,
} from './service';
import { AdminRuntime } from './runtime';

const MAX_QUERY_RANGE_MS = 366 * 24 * 60 * 60 * 1000;
const RANGE_DAYS: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90 };

interface Range {
  from: number;
  to: number;
}

function auditCsv(rows: AdminAuditRecord[]): string {
  const header = [
    'id',
    'created_at',
    'actor_username',
    'event_type',
    'target_type',
    'target_id',
    'result',
    'request_id',
    'ip',
  ];
  const escape = (value: unknown): string => {
    const raw = value === null || value === undefined ? '' : String(value);
    // 防止电子表格公式注入：以公式起始字符开头的单元格前置单引号。
    const text = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = rows.map(row =>
    [
      row.id ?? '',
      new Date(row.createdAt).toISOString(),
      row.actorUsername ?? '',
      row.eventType,
      row.targetType ?? '',
      row.targetId ?? '',
      row.result,
      row.requestId ?? '',
      row.ip ?? '',
    ]
      .map(escape)
      .join(',')
  );
  return [header.join(','), ...lines].join('\n');
}

/**
 * 后台管理 API。
 *
 * 安全边界：
 * - 先做 IP 白名单，再做会话鉴权，最后做权限点校验；三者均在服务端执行。
 * - 不安全方法必须携带与会话绑定的 CSRF 令牌。
 * - 游客令牌无法通过本控制器，因为会话只查询 admin_sessions。
 */
@Controller('/api/admin/v1')
export class AdminController {
  @Inject()
  ctx!: Context;

  @Inject()
  adminRuntime!: AdminRuntime;

  private requestId(): string | null {
    return requestIdFromContext(this.ctx);
  }

  private auditContext(): AuditContext {
    return { requestId: this.requestId(), ip: this.clientIp() };
  }

  private clientIp(): string | null {
    const service = this.adminRuntime.ready ? this.adminRuntime.service : null;
    if (!service) return null;
    return service.ipPolicy.resolve(
      this.ctx.req.socket?.remoteAddress ?? null,
      this.ctx.get('x-forwarded-for')
    );
  }

  private send(data: unknown): void {
    this.ctx.status = 200;
    this.ctx.body = { ok: true, data };
  }

  private fail(error: unknown): void {
    const appError = error instanceof AppError ? error : null;
    this.ctx.status = appError?.httpStatus ?? 500;
    this.ctx.body = { ok: false, error: toApiError(error, this.requestId()) };
  }

  private async run(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.fail(error);
    }
  }

  private async service(): Promise<AdminService> {
    return this.adminRuntime.ensureReady();
  }

  /** IP 白名单校验；不通过时直接拒绝并记录安全事件。 */
  private async enforceIp(service: AdminService): Promise<string | null> {
    const ip = service.ipPolicy.resolve(
      this.ctx.req.socket?.remoteAddress ?? null,
      this.ctx.get('x-forwarded-for')
    );
    if (service.ipPolicy.isAllowed(ip)) return ip;
    await service.recordDenied(null, 'ip_allowlist', { requestId: this.requestId(), ip }, 'admin_api');
    throw new AppError('ADMIN_IP_DENIED', '当前网络不允许访问后台', { httpStatus: 403 });
  }

  private cookie(name: string): string | undefined {
    // 后台 Cookie 显式不签名：令牌本身已是高熵随机值，且需避免 Koa 校验 .sig 导致读不到值。
    return this.ctx.cookies.get(name, { signed: false });
  }

  private setAuthCookies(serviceToken: string, csrfToken: string, maxAge: number): void {
    const secure = this.adminRuntime.service.cookieSecure;
    this.ctx.cookies.set(ADMIN_SESSION_COOKIE, serviceToken, {
      httpOnly: true,
      secure,
      sameSite: 'strict',
      path: '/',
      maxAge,
      overwrite: true,
      signed: false,
    });
    this.ctx.cookies.set(ADMIN_CSRF_COOKIE, csrfToken, {
      httpOnly: false,
      secure,
      sameSite: 'strict',
      path: '/',
      maxAge,
      overwrite: true,
      signed: false,
    });
  }

  private clearAuthCookies(): void {
    const secure = this.adminRuntime.service.cookieSecure;
    for (const name of [ADMIN_SESSION_COOKIE, ADMIN_CSRF_COOKIE]) {
      this.ctx.cookies.set(name, '', {
        httpOnly: name === ADMIN_SESSION_COOKIE,
        secure,
        sameSite: 'strict',
        path: '/',
        maxAge: 0,
        overwrite: true,
        signed: false,
      });
    }
  }

  private async requirePrincipal(
    service: AdminService,
    permission?: AdminPermission,
    targetType?: string
  ): Promise<AdminPrincipal> {
    const principal = await service.authenticate(this.cookie(ADMIN_SESSION_COOKIE));
    if (!principal) {
      throw new AppError('ADMIN_AUTH_REQUIRED', '请先登录后台', { httpStatus: 401 });
    }
    const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(this.ctx.method.toUpperCase());
    if (unsafe) {
      const valid = await service.verifyCsrf(
        this.cookie(ADMIN_SESSION_COOKIE),
        this.ctx.get(ADMIN_CSRF_HEADER)
      );
      if (!valid) {
        throw new AppError('ADMIN_CSRF_INVALID', '请求校验失败，请刷新页面后重试', { httpStatus: 403 });
      }
    }
    if (permission && !principal.permissions.includes(permission)) {
      await service.recordDenied(principal, permission, this.auditContext(), targetType);
      throw new AppError('ADMIN_FORBIDDEN', '没有执行该操作的权限', { httpStatus: 403 });
    }
    return principal;
  }

  private parseRange(query: Record<string, unknown>, defaultDays = 7): Range {
    const now = Date.now();
    const fromRaw = query.from;
    const toRaw = query.to;
    const to = toRaw === undefined || toRaw === '' ? now : this.parseTime(toRaw, true);
    const from =
      fromRaw === undefined || fromRaw === ''
        ? to - defaultDays * 24 * 60 * 60 * 1000
        : this.parseTime(fromRaw);
    if (to < from) {
      throw new AppError('INVALID_ARGUMENT', '结束时间不能早于开始时间', { httpStatus: 400 });
    }
    if (to - from > MAX_QUERY_RANGE_MS) {
      throw new AppError('INVALID_ARGUMENT', '查询时间范围不能超过 366 天', { httpStatus: 400 });
    }
    return { from, to };
  }

  private parseNamedRange(query: Record<string, unknown>): Range {
    if (query.from === undefined && query.to === undefined) {
      const key = typeof query.range === 'string' ? query.range : '7d';
      const days = RANGE_DAYS[key];
      if (!days) {
        throw new AppError('INVALID_ARGUMENT', '时间范围只支持 7d、30d 或 90d', { httpStatus: 400 });
      }
      const to = Date.now();
      const zone = resolveTimeZone(process.env.BOMBCAT_ADMIN_TZ);
      return { from: dayStart(formatDay(to, zone), zone, 1 - days), to };
    }
    return this.parseRange(query);
  }

  private parseTime(value: unknown, end = false): number {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      if (!Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
        throw new AppError('INVALID_ARGUMENT', '日期无效', { httpStatus: 400 });
      }
      const zone = resolveTimeZone(process.env.BOMBCAT_ADMIN_TZ);
      return end ? dayStart(value, zone, 1) - 1 : dayStart(value, zone);
    }
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') {
      const numeric = Number(value);
      if (value.trim() !== '' && Number.isFinite(numeric) && /^\d+$/.test(value.trim())) {
        return numeric;
      }
      const parsed = Date.parse(value);
      if (!Number.isNaN(parsed)) return parsed;
    }
    throw new AppError('INVALID_ARGUMENT', '时间参数不合法', { httpStatus: 400 });
  }

  private optionalTime(value: unknown, end = false): number | undefined {
    if (value === undefined || value === '') return undefined;
    return this.parseTime(value, end);
  }

  // ===== 认证 =====

  @Post('/auth/login')
  async login(@Body() body: { username?: unknown; password?: unknown }): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      const ip = await this.enforceIp(service);
      const limiterKey = `admin-login:${ip ?? 'unknown'}`;
      this.adminRuntime.loginLimiter.check(
        limiterKey,
        service.loginRateLimit,
        RATE_LIMITS.adminLoginPerIp.windowMs
      );
      const result = await service.login(body?.username, body?.password, {
        ip,
        userAgent: this.ctx.get('user-agent') ?? null,
        requestId: this.requestId(),
      });
      this.setAuthCookies(result.sessionToken, result.csrfToken, service.sessionTtlMs);
      this.send({ admin: { ...result.admin, timeZone: service.timeZone }, expiresAt: result.expiresAt });
    });
  }

  @Post('/auth/logout')
  async logout(): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service);
      await service.logout(principal, this.auditContext());
      this.clearAuthCookies();
      this.send({ ok: true });
    });
  }

  @Get('/auth/me')
  async me(): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service);
      this.send({
        admin: {
          timeZone: service.timeZone,
          adminId: principal.adminId,
          username: principal.username,
          displayName: principal.displayName,
          role: principal.role,
          permissions: principal.permissions,
          expiresAt: principal.expiresAt,
        },
      });
    });
  }

  // ===== 概览与统计 =====

  @Get('/dashboard')
  async dashboard(@Query() query: Record<string, unknown> = {}): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service, 'dashboard.read');
      const range = this.parseNamedRange(query);
      this.send(await service.dashboard(principal, range.from, range.to));
    });
  }

  @Get('/statistics')
  async statistics(@Query() query: Record<string, unknown> = {}): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service, 'statistics.read');
      const range = this.parseNamedRange(query);
      this.send(await service.statistics(principal, range.from, range.to));
    });
  }

  // ===== 玩家 =====

  @Get('/players')
  async players(@Query() query: Record<string, unknown> = {}): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service, 'players.read');
      this.send(
        await service.listPlayers(principal, {
          ...query,
          from: this.optionalTime(query.from),
          to: this.optionalTime(query.to, true),
        })
      );
    });
  }

  @Get('/players/:playerId')
  async playerDetail(@Param('playerId') playerId: string): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service, 'players.read');
      this.send(await service.playerDetail(principal, playerId, this.auditContext()));
    });
  }

  // ===== 房间 =====

  @Get('/rooms')
  async rooms(@Query() query: Record<string, unknown> = {}): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service, 'rooms.read');
      this.send(
        await service.listRooms(principal, {
          ...query,
          from: this.optionalTime(query.from),
          to: this.optionalTime(query.to, true),
        })
      );
    });
  }

  @Get('/rooms/:roomId')
  async roomDetail(@Param('roomId') roomId: string): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service, 'rooms.read');
      this.send(await service.roomDetail(principal, roomId, this.auditContext()));
    });
  }

  // ===== 对局 =====

  @Get('/games')
  async games(@Query() query: Record<string, unknown> = {}): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service, 'games.read');
      this.send(
        await service.listGames(principal, {
          ...query,
          from: this.optionalTime(query.from),
          to: this.optionalTime(query.to, true),
        })
      );
    });
  }

  @Get('/games/:gameId')
  async gameDetail(@Param('gameId') gameId: string): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service, 'games.read');
      this.send(await service.gameDetail(principal, gameId, this.auditContext()));
    });
  }

  // ===== 审计 =====

  @Get('/audit-logs')
  async auditLogs(@Query() query: Record<string, unknown> = {}): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service, 'audit.read');
      const snapshot = Math.min(Date.now() - 1, this.optionalTime(query.snapshot) ?? Date.now());
      const result = await service.listAudit(
          principal,
          {
            ...query,
            from: this.optionalTime(query.from),
            to: Math.min(snapshot, this.optionalTime(query.to, true) ?? snapshot),
          },
          this.auditContext()
        );
      this.send({ ...result, snapshot });
    });
  }

  @Get('/audit-logs/export')
  async exportAudit(@Query() query: Record<string, unknown> = {}): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service, 'audit.export');
      const rows = await service.listAuditForExport(
        principal,
        {
          from: this.optionalTime(query.from),
          to: this.optionalTime(query.to, true),
          adminId: typeof query.adminId === 'string' ? query.adminId : undefined,
          eventType: typeof query.eventType === 'string' ? query.eventType : undefined,
          result: typeof query.result === 'string' ? query.result : undefined,
        },
        this.auditContext()
      );
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      this.ctx.set('content-type', 'text/csv; charset=utf-8');
      this.ctx.set('content-disposition', `attachment; filename="audit-${stamp}.csv"`);
      this.ctx.set('cache-control', 'no-store');
      this.ctx.status = 200;
      this.ctx.body = auditCsv(rows);
    });
  }

  @Get('/audit-logs/:id')
  async auditDetail(@Param('id') id: string): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service, 'audit.read');
      this.send(await service.auditDetail(principal, id, this.auditContext()));
    });
  }

  // ===== 系统 =====

  @Get('/system')
  async system(): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service, 'system.read');
      const readiness = await this.adminRuntime.databaseService.check();
      const multiplayer = this.adminRuntime.multiplayerService;
      this.send({
        version: service.version,
        uptimeSeconds: Math.round(process.uptime()),
        storageMode: multiplayer.persistenceService.mode,
        ready: multiplayer.ready && this.adminRuntime.ready,
        database: readiness.checks.database,
        migrations: readiness.checks.migrations,
        migrationPending: readiness.details?.pending ?? [],
        migrationUnexpected: readiness.details?.unexpectedInDatabase ?? [],
        recovery: {
          recoveredRooms: multiplayer.recovery?.recoveredRooms ?? 0,
          recoveredGames: multiplayer.recovery?.recoveredGames ?? 0,
          isolatedRooms: multiplayer.recovery?.isolatedRooms.length ?? 0,
        },
        health: { status: 'ok' },
        timeZone: service.timeZone,
        auditRetentionDays: 90,
      });
    });
  }

  // ===== 管理员与角色 =====

  @Get('/admins')
  async admins(): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service, 'admins.read');
      this.send({ items: await service.listAdmins(principal) });
    });
  }

  @Post('/admins')
  async createAdmin(
    @Body() body: { username?: unknown; password?: unknown; displayName?: unknown; role?: unknown }
  ): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service, 'admins.manage');
      this.send(await service.createAdmin(principal, body ?? {}, this.auditContext()));
    });
  }

  @Patch('/admins/:id')
  async updateAdmin(
    @Param('id') id: string,
    @Body() body: { role?: unknown; status?: unknown; displayName?: unknown }
  ): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      const principal = await this.requirePrincipal(service, 'admins.manage');
      this.send(await service.updateAdmin(principal, id, body ?? {}, this.auditContext()));
    });
  }

  @Get('/roles')
  async roles(): Promise<void> {
    await this.run(async () => {
      const service = await this.service();
      await this.enforceIp(service);
      await this.requirePrincipal(service, 'roles.read');
      this.send({ items: service.listRoles() });
    });
  }
}
