import { useState } from 'react';
import { api, type GameDetail } from '../api';
import { formatDateTime, formatDuration, GAME_STATUS_LABELS, statusTone } from '../format';
import { useAsync } from '../hooks';
import {
  Badge,
  Button,
  DataTable,
  Drawer,
  ErrorState,
  Field,
  FilterBar,
  Loading,
  PageHeader,
  Pagination,
  Panel,
  SectionNote,
  Select,
  TextInput,
} from '../components/ui';

function initialParam(name: string): string {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get(name) ?? '';
}

function toMs(value: string, endOfDay = false): number | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T${endOfDay ? '23:59:59' : '00:00:00'}`);
  return Number.isNaN(date.getTime()) ? undefined : date.getTime();
}

interface PublicEvent {
  seq?: number;
  kind?: string;
  message?: string;
}

export function GamesPage() {
  const [roomCode, setRoomCode] = useState(initialParam('roomCode'));
  const [gameId, setGameId] = useState(initialParam('gameId'));
  const [status, setStatus] = useState(initialParam('status'));
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [applied, setApplied] = useState({
    roomCode: initialParam('roomCode'),
    gameId: initialParam('gameId'),
    status: initialParam('status'),
    from: '',
    to: '',
  });
  const [selected, setSelected] = useState<GameDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const state = useAsync(
    () =>
      api.games({
        roomCode: applied.roomCode || undefined,
        gameId: applied.gameId || undefined,
        status: applied.status || undefined,
        from: toMs(applied.from),
        to: toMs(applied.to, true),
        page,
        pageSize: 20,
      }),
    [applied, page]
  );

  const openDetail = async (id: string) => {
    setDetailLoading(true);
    setDetailError('');
    setSelected(null);
    try {
      setSelected(await api.game(id));
    } catch (cause) {
      setDetailError(cause instanceof Error ? cause.message : '加载对局详情失败');
    } finally {
      setDetailLoading(false);
    }
  };

  const events = Array.isArray(selected?.publicEvents)
    ? (selected?.publicEvents as PublicEvent[])
    : [];

  return (
    <>
      <PageHeader title="对局管理" description="只读查看对局结果、参与者与公开事件；不提供过程回放与动作载荷。" />
      <Panel>
        <FilterBar
          actions={
            <>
              <Button variant="primary" onClick={() => { setPage(1); setApplied({ roomCode: roomCode.trim().toUpperCase(), gameId: gameId.trim(), status, from, to }); }}>
                查询
              </Button>
              <Button onClick={() => { setRoomCode(''); setGameId(''); setStatus(''); setFrom(''); setTo(''); setPage(1); setApplied({ roomCode: '', gameId: '', status: '', from: '', to: '' }); }}>
                重置
              </Button>
            </>
          }
        >
          <Field label="房间号">
            <TextInput value={roomCode} maxLength={6} onChange={event => setRoomCode(event.target.value.toUpperCase())} placeholder="例如 ABC234" />
          </Field>
          <Field label="对局 ID">
            <TextInput value={gameId} onChange={event => setGameId(event.target.value)} placeholder="支持 ID 片段" />
          </Field>
          <Field label="状态">
            <Select
              ariaLabel="对局状态"
              value={status}
              onChange={setStatus}
              options={[
                { value: '', label: '全部状态' },
                ...Object.entries(GAME_STATUS_LABELS).map(([value, label]) => ({ value, label })),
              ]}
            />
          </Field>
          <Field label="开始起">
            <TextInput type="date" value={from} onChange={event => setFrom(event.target.value)} />
          </Field>
          <Field label="开始止">
            <TextInput type="date" value={to} onChange={event => setTo(event.target.value)} />
          </Field>
        </FilterBar>

        {state.loading ? (
          <Loading label="加载对局列表" />
        ) : state.error ? (
          <ErrorState message={state.error} onRetry={state.reload} />
        ) : (
          <>
            <DataTable
              rows={state.data?.items ?? []}
              rowKey={row => row.gameId}
              onRowClick={row => void openDetail(row.gameId)}
              empty="当前筛选条件下没有对局"
              columns={[
                { key: 'id', title: '对局 ID', render: row => <code>{row.gameId.slice(0, 8)}…</code> },
                { key: 'room', title: '房间', render: row => row.roomCode },
                { key: 'no', title: '局号', render: row => row.gameNo },
                {
                  key: 'status',
                  title: '状态',
                  render: row => <Badge tone={statusTone(row.status)}>{GAME_STATUS_LABELS[row.status] ?? row.status}</Badge>,
                },
                { key: 'winner', title: '胜者', render: row => row.winnerNickname ?? '—' },
                { key: 'count', title: '参与人数', align: 'right', render: row => row.participantCount },
                { key: 'created', title: '开始时间', render: row => formatDateTime(row.createdAt) },
                { key: 'ended', title: '结束时间', render: row => formatDateTime(row.endedAt) },
                { key: 'duration', title: '时长', render: row => formatDuration(row.durationMs) },
              ]}
            />
            <Pagination
              page={state.data?.page ?? 1}
              pageSize={state.data?.pageSize ?? 20}
              total={state.data?.total ?? 0}
              onChange={setPage}
            />
          </>
        )}
      </Panel>

      <Drawer title="对局详情" open={Boolean(selected) || detailLoading || Boolean(detailError)} onClose={() => { setSelected(null); setDetailError(''); }}>
        {detailLoading ? <Loading label="加载详情" /> : null}
        {detailError ? <ErrorState message={detailError} /> : null}
        {selected ? (
          <>
            <section className="detail-block">
              <h3>基本信息</h3>
              <ul className="kv-list">
                <li><span>对局 ID</span><strong><code>{selected.gameId}</code></strong></li>
                <li><span>房间</span><strong>{selected.roomCode}</strong></li>
                <li><span>局号</span><strong>{selected.gameNo}</strong></li>
                <li><span>状态</span><strong>{GAME_STATUS_LABELS[selected.status] ?? selected.status}</strong></li>
                <li><span>胜者</span><strong>{selected.winnerNickname ?? '—'}</strong></li>
                <li><span>开始 / 结束</span><strong>{formatDateTime(selected.createdAt)} / {formatDateTime(selected.endedAt)}</strong></li>
                <li><span>时长</span><strong>{formatDuration(selected.durationMs)}</strong></li>
                {selected.winnerDisqualified ? (
                  <li><span>胜者先手资格</span><strong>已失去（{selected.winnerDisqualifiedReason ?? '未知'}）</strong></li>
                ) : null}
              </ul>
            </section>

            <section className="detail-block">
              <h3>参与者快照</h3>
              {selected.participants.length === 0 ? (
                <p className="muted">本局没有参与者快照</p>
              ) : (
                <table className="mini-table">
                  <thead><tr><th>座位</th><th>昵称</th><th>玩家标识</th></tr></thead>
                  <tbody>
                    {selected.participants.map(participant => (
                      <tr key={participant.playerId}>
                        <td>{participant.seat}</td>
                        <td>{participant.nickname || '—'}</td>
                        <td><code>{participant.playerId.slice(0, 8)}…</code></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <SectionNote>参与者快照在开局时写入，仅含座位与昵称，不含手牌与牌堆。</SectionNote>
            </section>

            <section className="detail-block">
              <h3>动作类型统计</h3>
              {selected.actionStats.length === 0 ? (
                <p className="muted">暂无动作记录</p>
              ) : (
                <table className="mini-table">
                  <thead><tr><th>动作类型</th><th>次数</th><th>最后版本</th></tr></thead>
                  <tbody>
                    {selected.actionStats.map(stat => (
                      <tr key={stat.actionType}>
                        <td>{stat.actionType}</td>
                        <td>{stat.count}</td>
                        <td>{stat.lastStateVersion}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <SectionNote>仅统计动作类型与版本，不展示动作载荷、目标手牌或任何隐藏信息。</SectionNote>
            </section>

            <section className="detail-block">
              <h3>公开事件</h3>
              {events.length === 0 ? (
                <p className="muted">对局进行中或暂无公开事件</p>
              ) : (
                <ol className="event-list">
                  {events.map((event, index) => (
                    <li key={`${event.seq ?? index}`}>
                      <span>#{event.seq ?? index + 1}</span>
                      <strong>{event.kind ?? '事件'}</strong>
                      <span>{event.message ?? ''}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <section className="detail-block">
              <h3>结果摘要</h3>
              <pre className="json-block">{JSON.stringify(selected.resultSummary ?? {}, null, 2)}</pre>
            </section>
          </>
        ) : null}
      </Drawer>
    </>
  );
}
