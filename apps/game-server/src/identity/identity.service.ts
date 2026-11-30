import { createHash } from 'crypto';
import { AppError } from '../common/errors';
import type { Clock } from '../common/clock';
import { generateOpaqueToken, newId } from '../common/id';
import type { GuestRecord, GuestSessionRecord, Store } from '../persistence/types';
import { validateNickname } from '@bombcat/room-core';

/** 会话有效期 30 天，与架构文档建议一致。 */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** 昵称只在创建游客时确定，之后不可修改，避免房间内身份漂移。 */
export const DEFAULT_NICKNAME_PREFIX = '玩家';

export interface GuestSession {
  guestId: string;
  displayName: string;
  sessionToken: string;
  expiresAt: number;
}

export interface ResolvedGuest {
  guestId: string;
  displayName: string;
  sessionId: string;
}

/**
 * 游客身份服务。
 * 令牌使用密码学随机源生成，数据库只保存 SHA-256 哈希；明文令牌只在创建响应中返回一次。
 * 会话过期或撤销后必须重新创建游客，不提供匿名找回（P-02）。
 */
export class IdentityService {
  constructor(
    private readonly store: Store,
    private readonly clock: Clock
  ) {}

  private hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  async createGuest(displayName?: string): Promise<GuestSession> {
    const now = this.clock.now();
    const guestId = newId();
    const sessionId = newId();
    const token = generateOpaqueToken();
    const expiresAt = now + SESSION_TTL_MS;
    const nickname = normaliseNickname(displayName, guestId);

    const guest: GuestRecord = { id: guestId, status: 'active', createdAt: now };
    const session: GuestSessionRecord = {
      id: sessionId,
      guestId,
      tokenHash: this.hash(token),
      createdAt: now,
      expiresAt,
      revokedAt: null,
      lastSeenAt: now,
    };
    await this.store.createGuest(guest);
    await this.store.createSession(session);
    return { guestId, displayName: nickname, sessionToken: token, expiresAt };
  }

  /** 校验令牌；过期、撤销或游客被封禁一律拒绝。 */
  async resolveToken(token: unknown): Promise<ResolvedGuest> {
    if (typeof token !== 'string' || token.trim() === '') {
      throw new AppError('AUTH_REQUIRED', '缺少游客会话令牌', { httpStatus: 401 });
    }
    const session = await this.store.findSessionByTokenHash(this.hash(token.trim()));
    if (!session) {
      throw new AppError('SESSION_INVALID', '游客会话无效', { httpStatus: 401 });
    }
    const now = this.clock.now();
    if (session.revokedAt !== null) {
      throw new AppError('SESSION_INVALID', '游客会话已撤销', { httpStatus: 401 });
    }
    if (session.expiresAt <= now) {
      throw new AppError('SESSION_EXPIRED', '游客会话已过期，请重新进入', { httpStatus: 401 });
    }
    const guest = await this.store.findGuest(session.guestId);
    if (!guest || guest.status !== 'active') {
      throw new AppError('SESSION_INVALID', '游客身份不可用', { httpStatus: 401 });
    }
    await this.store.touchSession(session.id, now);
    await this.store.touchGuest(session.guestId, now);
    return {
      guestId: session.guestId,
      displayName: displayNameFor(session.guestId),
      sessionId: session.id,
    };
  }
}

/**
 * 游客昵称在会话内只用于展示。首期不提供昵称修改，
 * 因此以稳定的游客 ID 片段生成默认昵称，避免同名混淆。
 */
export function normaliseNickname(displayName: string | undefined, guestId: string): string {
  const trimmed = typeof displayName === 'string' ? displayName.trim() : '';
  if (trimmed) {
    const error = validateNickname(trimmed);
    if (!error) return trimmed;
  }
  return `${DEFAULT_NICKNAME_PREFIX}${guestId.slice(-4).toUpperCase()}`;
}

function displayNameFor(guestId: string): string {
  return `${DEFAULT_NICKNAME_PREFIX}${guestId.slice(-4).toUpperCase()}`;
}
