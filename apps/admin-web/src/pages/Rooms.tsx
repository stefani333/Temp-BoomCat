import { useState } from 'react';
import { api, type RoomDetail } from '../api';
import { formatDateTime, ROOM_STATUS_LABELS, statusTone } from '../format';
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

export function RoomsPage() {
  const [code, setCode] = useState(initialParam('code'));
  const [status, setStatus] = useState(initialParam('status'));
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [applied, setApplied] = useState({ code: initialParam('code'), status: initialParam('status'), from: '', to: '' });
  const [selected, setSelected] = useState<RoomDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const state = useAsync(
    () =>
      api.rooms({
        code: applied.code || undefined,
        status: applied.status || undefined,
        from: toMs(applied.from),
        to: toMs(applied.to, true),
        page,
        pageSize: 20,
      }),
    [applied, page]
  );

  const openDetail = async (roomId: string) => {
    setDetailLoading(true);
    setDetailError('');
    setSelected(null);
    try {
      setSelected(await api.room(roomId));
    } catch (cause) {
      setDetailError(cause instanceof Error ? cause.message : '加载房间详情失败');
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <>
      <PageHeader title="房间管理" description="只读查看房间状态、成员与投票；不提供解散、踢人或修改房主能力。" />
      <Panel>
        <FilterBar
          actions={
            <>
              <Button variant="primary" onClick={() => { setPage(1); setApplied({ code: code.trim().toUpperCase(), status, from, to }); }}>
                查询
              </Button>
              <Button onClick={() => { setCode(''); setStatus(''); setFrom(''); setTo(''); setPage(1); setApplied({ code: '', status: '', from: '', to: '' }); }}>
                重置
              </Button>
            </>
          }
        >
          <Field label="房间号">
            <TextInput value={code} maxLength={6} onChange={event => setCode(event.target.value.toUpperCase())} placeholder="例如 ABC234" />
          </Field>
          <Field label="状态">
            <Select
              ariaLabel="房间状态"
              value={status}
              onChange={setStatus}
              options={[
                { value: '', label: '全部状态' },
                ...Object.entries(ROOM_STATUS_LABELS).map(([value, label]) => ({ value, label })),
              ]}
            />
          </Field>
          <Field label="创建起">
            <TextInput type="date" value={from} onChange={event => setFrom(event.target.value)} />
          </Field>
          <Field label="创建止">
            <TextInput type="date" value={to} onChange={event => setTo(event.target.value)} />
          </Field>
        </FilterBar>

        {state.loading ? (
          <Loading label="加载房间列表" />
        ) : state.error ? (
          <ErrorState message={state.error} onRetry={state.reload} />
        ) : (
          <>
            <DataTable
              rows={state.data?.items ?? []}
              rowKey={row => row.roomId}
              onRowClick={row => void openDetail(row.roomId)}
              empty="当前筛选条件下没有房间"
              columns={[
                { key: 'code', title: '房间号', render: row => row.code },
                {
                  key: 'status',
                  title: '状态',
                  render: row => <Badge tone={statusTone(row.status)}>{ROOM_STATUS_LABELS[row.status] ?? row.status}</Badge>,
                },
                {
                  key: 'host',
                  title: '房主',
                  render: row => row.hostNickname ?? (row.hostPlayerId ? <code>{row.hostPlayerId.slice(0, 8)}…</code> : '—'),
                },
                { key: 'count', title: '人数', align: 'right', render: row => `${row.playerCount}/${row.targetPlayerCount}` },
                { key: 'created', title: '创建时间', render: row => formatDateTime(row.createdAt) },
                { key: 'finished', title: '结束时间', render: row => formatDateTime(row.finishedAt) },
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

      <Drawer title="房间详情" open={Boolean(selected) || detailLoading || Boolean(detailError)} onClose={() => { setSelected(null); setDetailError(''); }}>
        {detailLoading ? <Loading label="加载详情" /> : null}
        {detailError ? <ErrorState message={detailError} /> : null}
        {selected ? (
          <>
            <section className="detail-block">
              <h3>基本信息</h3>
              <ul className="kv-list">
                <li><span>房间号</span><strong>{selected.code}</strong></li>
                <li><span>状态</span><strong>{ROOM_STATUS_LABELS[selected.status] ?? selected.status}</strong></li>
                <li><span>房主</span><strong>{selected.hostNickname ?? '—'}</strong></li>
                <li><span>人数</span><strong>{selected.playerCount}/{selected.targetPlayerCount}</strong></li>
                <li><span>创建</span><strong>{formatDateTime(selected.createdAt)}</strong></li>
                <li><span>结束</span><strong>{formatDateTime(selected.finishedAt)}</strong></li>
                <li><span>关闭</span><strong>{formatDateTime(selected.closedAt)}</strong></li>
              </ul>
              {selected.recoveryError ? (
                <SectionNote>启动恢复异常：{selected.recoveryError}（仅错误码，不含快照内容）</SectionNote>
              ) : null}
            </section>

            <section className="detail-block">
              <h3>当前参与者</h3>
              {selected.members.length === 0 ? (
                <p className="muted">房间内暂无玩家</p>
              ) : (
                <table className="mini-table">
                  <thead><tr><th>座位</th><th>昵称</th><th>准备</th><th>连接</th><th>状态</th></tr></thead>
                  <tbody>
                    {selected.members.map(member => (
                      <tr key={member.playerId}>
                        <td>{member.seat}</td>
                        <td>{member.nickname || '—'}</td>
                        <td>{member.isReady ? '已准备' : '未准备'}</td>
                        <td>{member.online ? '在线' : '离线'}</td>
                        <td>{member.eliminated ? '已淘汰' : member.isSpectator ? '观战' : '在座'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="detail-block">
              <h3>当前投票</h3>
              {selected.vote ? (
                <>
                  <ul className="kv-list">
                    <li><span>发起人</span><strong>{selected.vote.initiatorPlayerId.slice(0, 8)}…</strong></li>
                    <li><span>截止</span><strong>{formatDateTime(selected.vote.deadlineAt)}</strong></li>
                    <li><span>恢复状态</span><strong>{selected.vote.resumeStatus}</strong></li>
                  </ul>
                  <table className="mini-table">
                    <thead><tr><th>玩家</th><th>选择</th><th>时间</th></tr></thead>
                    <tbody>
                      {selected.vote.entries.map(entry => (
                        <tr key={entry.playerId}>
                          <td><code>{entry.playerId.slice(0, 8)}…</code></td>
                          <td>{entry.choice === 'pending' ? '待投票' : entry.choice === 'approve' ? '同意' : '拒绝'}</td>
                          <td>{formatDateTime(entry.votedAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              ) : (
                <p className="muted">当前没有进行中的解散投票</p>
              )}
            </section>

            <section className="detail-block">
              <h3>相关对局</h3>
              {selected.games.length === 0 ? (
                <p className="muted">暂无对局记录</p>
              ) : (
                <table className="mini-table">
                  <thead><tr><th>局号</th><th>状态</th><th>胜者</th><th>人数</th><th>开始</th><th>结束</th></tr></thead>
                  <tbody>
                    {selected.games.map(game => (
                      <tr key={game.gameId}>
                        <td>{game.gameNo}</td>
                        <td>{game.status}</td>
                        <td>{game.winnerNickname ?? '—'}</td>
                        <td>{game.participantCount}</td>
                        <td>{formatDateTime(game.createdAt)}</td>
                        <td>{formatDateTime(game.endedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <SectionNote>结束对局的过程快照已清除；后台不提供回放与手牌查询。</SectionNote>
            </section>
          </>
        ) : null}
      </Drawer>
    </>
  );
}
