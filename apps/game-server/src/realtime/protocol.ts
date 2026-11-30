import { AppError } from '../common/errors';

export const PROTOCOL_VERSION = 1;

export interface SocketEnvelope {
  v: number;
  type: string;
  reqId: string;
  roomId?: string;
  payload?: unknown;
}

export interface AckPayload {
  ok: boolean;
  code: string;
  message: string;
  requestId: string | null;
  roomVersion?: number;
  stateVersion?: number;
  retryable?: boolean;
  resyncRequired?: boolean;
  data?: unknown;
}

/** 校验协议版本、事件类型与请求 ID；失败返回结构化错误，不进入业务处理。 */
export function parseEnvelope(raw: unknown, expectedType: string): SocketEnvelope {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new AppError('INVALID_ARGUMENT', '请求信封必须是对象', { httpStatus: 400 });
  }
  const envelope = raw as Partial<SocketEnvelope>;
  if (envelope.v !== PROTOCOL_VERSION) {
    throw new AppError('PROTOCOL_VERSION_UNSUPPORTED', '客户端协议版本不受支持', {
      httpStatus: 426,
    });
  }
  if (envelope.type !== expectedType) {
    throw new AppError('INVALID_ARGUMENT', '事件类型与请求信封不一致', { httpStatus: 400 });
  }
  if (
    typeof envelope.reqId !== 'string'
    || envelope.reqId.length < 8
    || envelope.reqId.length > 64
  ) {
    throw new AppError('INVALID_ARGUMENT', 'reqId 长度必须为 8 至 64', { httpStatus: 400 });
  }
  return {
    v: PROTOCOL_VERSION,
    type: expectedType,
    reqId: envelope.reqId,
    ...(typeof envelope.roomId === 'string' ? { roomId: envelope.roomId } : {}),
    payload: envelope.payload,
  };
}

export function okAck(
  requestId: string | null,
  data?: unknown,
  versions: { roomVersion?: number; stateVersion?: number } = {}
): AckPayload {
  return {
    ok: true,
    code: 'OK',
    message: '',
    requestId,
    ...(versions.roomVersion !== undefined ? { roomVersion: versions.roomVersion } : {}),
    ...(versions.stateVersion !== undefined ? { stateVersion: versions.stateVersion } : {}),
    ...(data !== undefined ? { data } : {}),
  };
}

export function errorAck(error: unknown, requestId: string | null): AckPayload {
  const appError = error instanceof AppError ? error : null;
  const code = appError?.code ?? 'INTERNAL_ERROR';
  return {
    ok: false,
    code,
    message: appError?.message ?? '服务端处理失败，请稍后重试',
    requestId,
    retryable: appError?.retryable ?? true,
    resyncRequired: appError?.resyncRequired ?? false,
  };
}

export function roomChannel(roomId: string): string {
  return `room:${roomId}`;
}
