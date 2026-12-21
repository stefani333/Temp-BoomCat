import { AppError } from './errors';

interface Window {
  count: number;
  resetAt: number;
}

/**
 * 进程内滑动窗口限流，用于房间号枚举与建房频率保护。
 * 单实例部署有效；多实例需要网关或共享存储，已在阶段 C 文档列为边界。
 */
export class RateLimiter {
  private readonly windows = new Map<string, Window>();

  constructor(private readonly clock: () => number = Date.now) {}

  check(key: string, limit: number, windowMs: number): void {
    const now = this.clock();
    const current = this.windows.get(key);
    if (!current || current.resetAt <= now) {
      this.windows.set(key, { count: 1, resetAt: now + windowMs });
      this.sweep(now);
      return;
    }
    if (current.count >= limit) {
      throw new AppError('RATE_LIMITED', '请求过于频繁，请稍后重试', {
        httpStatus: 429,
        retryable: true,
      });
    }
    current.count += 1;
  }

  private sweep(now: number): void {
    if (this.windows.size < 1000) return;
    for (const [key, window] of this.windows) {
      if (window.resetAt <= now) this.windows.delete(key);
    }
  }
}

export const RATE_LIMITS = {
  guestPerIp: { limit: 30, windowMs: 60_000 },
  roomCreatePerIp: { limit: 3, windowMs: 60_000 },
  roomJoinPerIp: { limit: 20, windowMs: 60_000 },
  actionPerPlayer: { limit: 10, windowMs: 1_000 },
  adminLoginPerIp: { limit: 10, windowMs: 60_000 },
} as const;
