import { useDetail, Trace, CopyId } from '../components/Trace';
import { param, useSavedFilters } from '../filters';
import { useState } from 'react';
import { api } from '../api';
import { GAME_STATUS_LABELS, formatDateTime, formatNumber, ROOM_STATUS_LABELS } from '../format';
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
  TextInput,
} from '../components/ui';

export function PlayersPage() {
  const [keyword, setKeyword] = useState(param('keyword'));
  const [from, setFrom] = useState(param('from'));
  const [to, setTo] = useState(param('to'));
  const [page, setPage] = useState(() => Math.max(1, Number.parseInt(param('page')) || 1));
  const [applied, setApplied] = useState({ keyword, from, to });
  useSavedFilters(applied, page);
  const { selected, detailLoading, detailError, openDetail, closeDetail } = useDetail(api.player);
  const state = useAsync(
    () =>
      api.players({
        keyword: applied.keyword || undefined,
        from: applied.from || undefined,
        to: applied.to || undefined,
        page,
        pageSize: 20,
      }),
    [applied, page]
  );

  return (
    <>
      <PageHeader
        title="玩家管理"
        description="以游客身份为主体；昵称来自最近一次房间快照，不代表永久昵称。"
      />
      <Panel>
        <FilterBar
          actions={
            <>
              <Button variant="primary" onClick={() => { setPage(1); setApplied({ keyword, from, to }); }}>
                查询
              </Button>
              <Button onClick={() => { setKeyword(''); setFrom(''); setTo(''); setPage(1); setApplied({ keyword: '', from: '', to: '' }); }}>
                重置
              </Button>
            </>
          }
        >
          <Field label="玩家标识或昵称">
            <TextInput value={keyword} onChange={event => setKeyword(event.target.value)} placeholder="支持 ID 与昵称关键词" />
          </Field>
          <Field label="首次出现起">
            <TextInput type="date" value={from} onChange={event => setFrom(event.target.value)} />
          </Field>
          <Field label="首次出现止">
            <TextInput type="date" value={to} onChange={event => setTo(event.target.value)} />
          </Field>
        </FilterBar>

        {state.loading ? (
          <Loading label="加载玩家列表" />
        ) : state.error ? (
          <ErrorState message={state.error} onRetry={state.reload} />
        ) : (
          <>
            <DataTable
              rows={state.data?.items ?? []}
              rowKey={row => row.playerId}
              onRowClick={row => void openDetail(row.playerId)}
              empty="当前筛选条件下没有玩家"
              columns={[
                { key: 'id', title: '玩家标识', render: row => <code>{row.playerId.slice(0, 8)}…</code> },
                {
                  key: 'nickname',
                  title: '最近昵称',
                  render: row =>
                    row.nickname ? (
                      <span>
                        {row.nickname} <Badge tone="muted">房间快照</Badge>
                      </span>
                    ) : (
                      <span className="muted">暂无昵称记录</span>
                    ),
                },
                { key: 'status', title: '状态', render: row => (row.status === 'active' ? '正常' : '停用') },
                { key: 'created', title: '首次出现', render: row => formatDateTime(row.createdAt) },
                { key: 'seen', title: '最近活动', render: row => formatDateTime(row.lastSeenAt) },
                { key: 'rooms', title: '参与房间', align: 'right', render: row => formatNumber(row.roomCount) },
                { key: 'games', title: '参与对局', align: 'right', render: row => formatNumber(row.gameCount) },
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

      <Drawer title="玩家详情" open={Boolean(selected) || detailLoading || Boolean(detailError)} onClose={closeDetail}>
        {detailLoading ? <Loading label="加载详情" /> : null}
        {detailError ? <ErrorState message={detailError} /> : null}
        {selected ? (
          <>
            <section className="detail-block">
              <h3>基本身份</h3>
              <ul className="kv-list">
                <li><span>玩家标识</span><strong><CopyId id={selected.playerId} /></strong></li>
                <li>
                  <span>最近昵称</span>
                  <strong>{selected.nickname ?? '暂无昵称记录'}</strong>
                </li>
                <li><span>昵称来源</span><strong>{selected.nicknameSource === 'room' ? '最近房间快照' : '无'}</strong></li>
                <li><span>首次出现</span><strong>{formatDateTime(selected.createdAt)}</strong></li>
                <li><span>最近活动</span><strong>{formatDateTime(selected.lastSeenAt)}</strong></li>
                <li><span>参与房间 / 对局</span><strong>{selected.roomCount} / {selected.gameCount}</strong></li>
              </ul>
              <SectionNote>游客身份不可找回；昵称仅用于展示，不能作为唯一身份依据，也不用于合并不同游客。</SectionNote>
            </section>

            <section className="detail-block">
              <h3>会话（不含令牌）</h3>
              {selected.sessions.length === 0 ? (
                <p className="muted">暂无会话记录</p>
              ) : (
                <table className="mini-table">
                  <thead><tr><th>创建</th><th>过期</th><th>最近使用</th><th>状态</th></tr></thead>
                  <tbody>
                    {selected.sessions.map((session, index) => (
                      <tr key={index}>
                        <td>{formatDateTime(session.createdAt)}</td>
                        <td>{formatDateTime(session.expiresAt)}</td>
                        <td>{formatDateTime(session.lastSeenAt)}</td>
                        <td>{session.revokedAt ? '已撤销' : session.expired ? '已过期' : '有效'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="detail-block">
              <h3>参与房间（最近 20 条）</h3>
              {selected.rooms.length === 0 ? (
                <p className="muted">暂无房间记录</p>
              ) : (
                <table className="mini-table">
                  <thead><tr><th>房间号</th><th>状态</th><th>座位</th><th>昵称</th><th>房间创建</th></tr></thead>
                  <tbody>
                    {selected.rooms.map(room => (
                      <tr key={room.roomId}>
                        <td><Trace target="rooms" id={room.roomId}>{room.code}</Trace></td>
                        <td>{ROOM_STATUS_LABELS[room.status] ?? room.status}</td>
                        <td>{room.seat}</td>
                        <td>{room.nickname || '—'}</td>
                        <td>{formatDateTime(room.roomCreatedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="detail-block">
              <h3>参与对局（最近 20 条）</h3>
              {selected.games.length === 0 ? (
                <p className="muted">暂无对局记录</p>
              ) : (
                <table className="mini-table">
                  <thead><tr><th>房间</th><th>局号</th><th>状态</th><th>座位</th><th>结果</th><th>结束</th></tr></thead>
                  <tbody>
                    {selected.games.map(game => (
                      <tr key={game.gameId}>
                        <td><Trace target="rooms" id={game.roomId}>{game.roomCode}</Trace></td>
                        <td><Trace target="games" id={game.gameId}>{game.gameNo}</Trace></td>
                        <td>{GAME_STATUS_LABELS[game.status] ?? game.status}</td>
                        <td>{game.seat}</td>
                        <td>{game.winner ? '获胜' : '—'}</td>
                        <td>{formatDateTime(game.endedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        ) : null}
      </Drawer>
    </>
  );
}
