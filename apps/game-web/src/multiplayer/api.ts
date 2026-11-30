import type { GuestSession } from './types';

const SESSION_KEY = 'bombcat.mp.session.v1';
const NICKNAME_KEY = 'bombcat.mp.nickname.v1';

interface Envelope<T> {
  ok: boolean;
  data?: T;
  error?: { code: string; message: string };
}

export class MultiplayerApiError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'MultiplayerApiError';
  }
}

export function loadSession(): GuestSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GuestSession;
    if (
      typeof parsed.guestId !== 'string'
      || typeof parsed.sessionToken !== 'string'
      || typeof parsed.expiresAt !== 'number'
    ) {
      return null;
    }
    if (parsed.expiresAt <= Date.now() + 60_000) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(session: GuestSession): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY);
}

export function loadNickname(): string {
  return localStorage.getItem(NICKNAME_KEY) ?? '';
}

export function saveNickname(name: string): void {
  localStorage.setItem(NICKNAME_KEY, name.trim().slice(0, 24));
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new MultiplayerApiError('NETWORK_ERROR', '无法连接联机服务，请确认服务端已启动');
  }
  const body = (await response.json().catch(() => null)) as Envelope<T> | null;
  if (!response.ok || !body?.ok) {
    throw new MultiplayerApiError(
      body?.error?.code ?? `HTTP_${response.status}`,
      body?.error?.message ?? '联机服务请求失败'
    );
  }
  return body.data as T;
}

/** 获取或创建游客会话；令牌明文只保存在当前浏览器。 */
export async function ensureGuest(displayName?: string): Promise<GuestSession> {
  const cached = loadSession();
  if (cached) return cached;
  const created = await request<GuestSession>('/api/v1/guests', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ displayName }),
  });
  saveSession(created);
  return created;
}

export async function apiWithSession<T>(
  path: string,
  session: GuestSession,
  init: RequestInit = {}
): Promise<T> {
  return request<T>(path, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      authorization: `Bearer ${session.sessionToken}`,
      'content-type': 'application/json',
    },
  });
}

export function roomCodeFromLocation(): string | null {
  const params = new URLSearchParams(window.location.search);
  const raw = (params.get('room') ?? '').trim().toUpperCase();
  return /^[A-HJ-NP-Z2-9]{6}$/.test(raw) ? raw : null;
}

export function joinCodeFromPath(): string | null {
  const match = window.location.pathname.match(/\/room\/([A-HJ-NP-Z2-9]{6})\/?$/i);
  return match?.[1] ? match[1].toUpperCase() : null;
}
