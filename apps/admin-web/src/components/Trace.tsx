import { useEffect, useRef, useState, type ReactNode } from 'react';
import { navigate } from '../router';
import { useAuth } from '../auth';
import { param } from '../filters';

export function useDetail<T>(load: (id: string) => Promise<T>) {
  const [selected, select] = useState<T | null>(null);
  const [detailLoading, loading] = useState(false);
  const [detailError, error] = useState('');
  const seq = useRef(0);
  function update(id: string) {
    const url = new URL(location.href);
    if (id) url.searchParams.set('detail', id);
    else url.searchParams.delete('detail');
    history.replaceState(null, '', url);
    const version = ++seq.current;
    select(null);
    error('');
    loading(Boolean(id));
    if (!id) return;
    load(id).then(data => {
      if (seq.current === version) select(data);
    }).catch(cause => {
      if (seq.current === version) error(cause instanceof Error ? cause.message : '加载失败');
    }).finally(() => {
      if (seq.current === version) loading(false);
    });
  }
  useEffect(() => {
    const id = param('detail');
    if (id) update(id);
    return () => { seq.current++; };
  }, [load]);
  return { selected, detailLoading, detailError, openDetail: update, closeDetail: () => update('') };
}

export function Trace({ target, id, children }: { target: 'players' | 'rooms' | 'games'; id: string; children: ReactNode }) {
  const { has } = useAuth();
  if (!has(target + '.read')) return <>{children}</>;
  return <button className="trace" type="button" onClick={() => navigate('/' + target + '?detail=' + encodeURIComponent(id))}>{children}</button>;
}

export function CopyId({ id }: { id: string }) {
  const [message, setMessage] = useState('复制');
  return <span className="copy-id"><code>{id}</code><button type="button" className="trace" onClick={async () => {
    try { await navigator.clipboard.writeText(id); setMessage('已复制'); }
    catch { setMessage('请手动复制'); }
  }}>{message}</button></span>;
}

export function Search() {
  const { has } = useAuth();
  const options = [['players','keyword','玩家'], ['rooms','code','房间号'], ['games','gameId','对局 ID']]
    .filter(([path]) => has(path + '.read'));
  if (!options.length) return null;
  return <form className="quick" onSubmit={event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const value = String(values.get('term')).trim();
    const option = options.find(([path]) => path === values.get('target'));
    if (option && value) navigate('/' + option[0] + '?' + option[1] + '=' + encodeURIComponent(value));
  }}>
    <select aria-label="查找范围" name="target">{options.map(([path,,label]) => <option value={path} key={path}>{label}</option>)}</select>
    <input aria-label="快速查找" name="term" placeholder="输入后回车搜索" required />
    <button type="submit">查找</button>
  </form>;
}
