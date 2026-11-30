/** 统一对外错误。禁止把堆栈、SQL、数据库连接信息或私有快照放入 message。 */
export interface ApiErrorBody {
  code: string;
  message: string;
  requestId: string | null;
  retryable: boolean;
  resyncRequired: boolean;
}

export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly options: {
      retryable?: boolean;
      resyncRequired?: boolean;
      httpStatus?: number;
    } = {}
  ) {
    super(message);
    this.name = 'AppError';
  }

  get retryable(): boolean {
    return this.options.retryable ?? false;
  }

  get resyncRequired(): boolean {
    return this.options.resyncRequired ?? false;
  }

  get httpStatus(): number {
    return this.options.httpStatus ?? 400;
  }

  toBody(requestId: string | null): ApiErrorBody {
    return {
      code: this.code,
      message: this.message,
      requestId,
      retryable: this.retryable,
      resyncRequired: this.resyncRequired,
    };
  }
}

export const ERROR_HTTP_STATUS: Record<string, number> = {
  INVALID_ARGUMENT: 400,
  INVALID_INPUT: 400,
  ROOM_CREATE_FAILED: 503,
  AUTH_REQUIRED: 401,
  SESSION_INVALID: 401,
  SESSION_EXPIRED: 401,
  NOT_IN_ROOM: 403,
  NOT_HOST: 403,
  SPECTATOR_FORBIDDEN: 403,
  VOTE_FORBIDDEN: 403,
  ROOM_NOT_FOUND: 404,
  ROOM_FULL: 409,
  ROOM_LOCKED: 409,
  VOTE_ACTIVE: 409,
  ALREADY_VOTED: 409,
  TARGET_NOT_REMOVABLE: 409,
  ROOM_NOT_FINISHED: 409,
  STALE_ROOM_VERSION: 409,
  STALE_STATE: 409,
  DUPLICATE_REQUEST: 409,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  PERSIST_FAILED: 503,
  NOT_READY: 409,
  NOT_YOUR_TURN: 409,
  INVALID_ACTION: 400,
  VOTE_NOT_FOUND: 404,
  VOTE_NOT_DUE: 409,
  NO_ACTIVE_VOTE: 409,
  GAME_MISMATCH: 409,
  GAME_IN_PROGRESS: 409,
  PLAYER_OFFLINE: 409,
  TICKET_INVALID: 401,
  PROTOCOL_VERSION_UNSUPPORTED: 426,
  SERVICE_UNAVAILABLE: 503,
};

export function appErrorFromCode(code: string, message: string, requestId?: string): AppError {
  const status = ERROR_HTTP_STATUS[code] ?? 400;
  return new AppError(code, message, {
    httpStatus: status,
    retryable: code === 'RATE_LIMITED' || code === 'PERSIST_FAILED' || code === 'SERVICE_UNAVAILABLE',
    resyncRequired: code === 'STALE_STATE' || code === 'STALE_ROOM_VERSION',
  });
}

/** 内部未分类异常统一转换，不把原始错误文本返回客户端。 */
export function toApiError(error: unknown, requestId: string | null): ApiErrorBody {
  if (error instanceof AppError) {
    return error.toBody(requestId);
  }
  return {
    code: 'INTERNAL_ERROR',
    message: '服务端处理失败，请稍后重试',
    requestId,
    retryable: true,
    resyncRequired: false,
  };
}
