import { randomUUID } from 'crypto';
import type { Context, NextFunction } from '@midwayjs/koa';

export const REQUEST_ID_HEADER = 'x-request-id';

const MAX_REQUEST_ID_LENGTH = 64;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;

/**
 * 请求追踪 ID 解析规则：只接受不超过 64 位的安全字符，其余一律重新生成，
 * 避免客户端传入超长或含控制字符的值污染日志、响应头与审计记录。
 */
export function resolveRequestId(raw: string | null | undefined): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value.length <= MAX_REQUEST_ID_LENGTH && REQUEST_ID_PATTERN.test(value)) {
    return value;
  }
  return randomUUID();
}

/**
 * 统一入口中间件：为每个请求确定追踪 ID，写入 ctx.state 与响应头，
 * 使错误响应、审计记录与前端排查共用同一个标识。
 */
export async function requestIdMiddleware(ctx: Context, next: NextFunction): Promise<void> {
  const requestId = resolveRequestId(ctx.get(REQUEST_ID_HEADER));
  ctx.state.requestId = requestId;
  ctx.set(REQUEST_ID_HEADER, requestId);
  await next();
}

/** 读取中间件写入的追踪 ID，缺失时回退到已校验的请求头。 */
export function requestIdFromContext(ctx: Context): string | null {
  const state = ctx.state as Record<string, unknown> | undefined;
  const stored = state?.requestId;
  if (typeof stored === 'string' && stored) {
    return stored;
  }
  const header = ctx.get(REQUEST_ID_HEADER);
  return header && REQUEST_ID_PATTERN.test(header) ? header : null;
}
