/*
 * 阶段 D-1 路径式路由（PD-06 方案 A 确认结果）。
 * 设计约束：
 * 1. 不引入路由依赖，使用 History API + useSyncExternalStore；
 * 2. 兼容旧邀请链接 `?room=CODE` 与既有 `/room/CODE`；
 * 3. 自动剥离部署 base 路径（GitHub Pages 为 /Temp-BoomCat/game/）；
 * 4. 路由参数只决定「看哪个页面」，不承担身份与权限校验。
 */
import { useCallback, useMemo, useSyncExternalStore } from 'react';

export const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;

export type SoloStage = 'waiting' | 'table' | 'result';

export type Route =
  | { name: 'home' }
  | { name: 'solo'; stage: SoloStage }
  | { name: 'multiplayer' }
  | { name: 'room'; code: string; result: boolean }
  | { name: 'rules' }
  | { name: 'demo' }
  | { name: 'design' }
  | { name: 'preview' };

const CHANGE_EVENT = 'bombcat:navigate';

function basePath(): string {
  const base = import.meta.env.BASE_URL || '/';
  return base.endsWith('/') ? base : `${base}/`;
}

/** 去掉部署 base 前缀，得到应用内部路径（始终以 / 开头）。 */
export function stripBase(pathname: string): string {
  const base = basePath();
  if (base !== '/' && pathname.startsWith(base)) {
    return `/${pathname.slice(base.length)}`;
  }
  return pathname;
}

/** 应用内部路径 → 浏览器地址（带 base 前缀）。 */
export function toBrowserPath(path: string): string {
  const base = basePath();
  const normalized = path.startsWith('/') ? path.slice(1) : path;
  return `${base}${normalized}`;
}

export function parseRoute(pathname: string, search: string): Route {
  const inner = stripBase(pathname).replace(/\/+$/, '') || '/';
  const query = new URLSearchParams(search);
  const legacyCode = (query.get('room') ?? '').trim().toUpperCase();

  if (legacyCode) {
    if (ROOM_CODE_PATTERN.test(legacyCode)) return { name: 'room', code: legacyCode, result: false };
    // 房间号格式非法时不进入房间流程，回到大厅让用户重新输入。
    return { name: 'multiplayer' };
  }

  const roomMatch = inner.match(/^\/room\/([A-Za-z0-9]{1,12})(\/result)?$/);
  if (roomMatch) {
    const code = (roomMatch[1] ?? '').toUpperCase();
    if (!ROOM_CODE_PATTERN.test(code)) return { name: 'multiplayer' };
    return { name: 'room', code, result: Boolean(roomMatch[2]) };
  }

  switch (inner) {
    case '/':
      return { name: 'home' };
    case '/solo':
    case '/solo/waiting':
      return { name: 'solo', stage: 'waiting' };
    case '/solo/table':
      return { name: 'solo', stage: 'table' };
    case '/solo/result':
      return { name: 'solo', stage: 'result' };
    case '/multiplayer':
      return { name: 'multiplayer' };
    case '/rules':
      return { name: 'rules' };
    case '/demo':
      return { name: 'demo' };
    case '/design':
      return { name: 'design' };
    case '/preview':
      return { name: 'preview' };
    default:
      return { name: 'home' };
  }
}

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  const target = toBrowserPath(path);
  if (options.replace) {
    window.history.replaceState(null, '', target);
  } else {
    window.history.pushState(null, '', target);
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** 把旧邀请链接 `?room=CODE` 规范到 `/room/CODE`，返回房间号。 */
export function normalizeRoomLink(): string | null {
  if (typeof window === 'undefined') return null;
  const query = new URLSearchParams(window.location.search);
  const raw = (query.get('room') ?? '').trim().toUpperCase();
  if (!raw) return null;
  if (!ROOM_CODE_PATTERN.test(raw)) {
    window.history.replaceState(null, '', toBrowserPath('/multiplayer'));
    return null;
  }
  window.history.replaceState(null, '', toBrowserPath(`/room/${raw}`));
  return raw;
}

export function inviteUrl(code: string): string {
  return `${window.location.origin}${toBrowserPath(`/room/${code}`)}`;
}

export function roomCodeFromPath(pathname: string = window.location.pathname): string | null {
  const region = stripBase(pathname);
  const match = region.match(/^\/room\/([A-Za-z0-9]{1,12})(?:\/result)?\/?$/);
  const code = (match?.[1] ?? '').toUpperCase();
  return ROOM_CODE_PATTERN.test(code) ? code : null;
}

function subscribe(handler: () => void): () => void {
  window.addEventListener('popstate', handler);
  window.addEventListener(CHANGE_EVENT, handler);
  return () => {
    window.removeEventListener('popstate', handler);
    window.removeEventListener(CHANGE_EVENT, handler);
  };
}

function getLocationKey(): string {
  return `${window.location.pathname}${window.location.search}`;
}

export function useRoute(): Route {
  const key = useSyncExternalStore(subscribe, getLocationKey, () => '/');
  return useMemo(() => {
    const index = key.indexOf('?');
    if (index === -1) return parseRoute(key, '');
    return parseRoute(key.slice(0, index), key.slice(index));
  }, [key]);
}

export function useNavigate() {
  return useCallback((path: string, options?: { replace?: boolean }) => navigate(path, options), []);
}
