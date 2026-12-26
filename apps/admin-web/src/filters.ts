import { useEffect } from 'react';

export function param(key: string) {
  return new URLSearchParams(location.search).get(key) ?? '';
}

export function useSavedFilters(filters: Record<string, string>, page: number) {
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries(filters)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    if (page > 1) params.set('page', String(page));
    else params.delete('page');
    history.replaceState(null, '', location.pathname + (params.size ? '?' + params : ''));
  }, [filters, page]);
}
