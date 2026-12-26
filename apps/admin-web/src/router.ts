import { useSyncExternalStore } from 'react';

const CHANGE_EVENT = 'admin:navigate';

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  if (options.replace) window.history.replaceState(null, '', path);
  else window.history.pushState(null, '', path);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(handler: () => void): () => void {
  window.addEventListener('popstate', handler);
  window.addEventListener(CHANGE_EVENT, handler);
  return () => {
    window.removeEventListener('popstate', handler);
    window.removeEventListener(CHANGE_EVENT, handler);
  };
}

function pathname(): string {
  return (window.location.pathname.replace(/\/+$/, '') || '/') + window.location.search;
}

export function usePath(): string {
  return useSyncExternalStore(subscribe, pathname, () => '/').split('?')[0] || '/';
}

export function isActive(path: string, target: string): boolean {
  if (target === '/') return path === '/';
  return path === target || path.startsWith(`${target}/`);
}
