import { studio } from '../studio';
import { Insights } from '../studio/Insights';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { navigate } from '../router';
import {
  formatDateTime,
  formatDuration,
  formatNumber,
  formatPercent,
  GAME_STATUS_LABELS,
  ROOM_STATUS_LABELS,
  statusTone,
} from '../format';
import { useAsync } from '../hooks';
import {
  Badge,
  Button,
  DataTable,
  ErrorState,
  LineChart,
  Loading,
  PageHeader,
  Panel,
  SectionNote,
  Select,
  StatCard,
} from '../components/ui';

export function DashboardPage() {
  const { has } = useAuth();
  const [range, setRange] = useState(() => new URLSearchParams(location.search).get('range') || '7d');
  const state = useAsync(
    async () => {
      const dashboard = await api.dashboard({ range });
      const { from, to } = dashboard.range;
      const [system, previous] = await Promise.all([
        has('system.read') ? api.system().catch(() => null) : null,
        studio && range !== '90d' && has('statistics.read')
          ? api.statistics({ from: String(from - (to - from + 1)), to: String(from - 1) })
              .then(result => result.daily).catch(() => null)
          : null,
      ]);
      return { dashboard, system, previous, updated: Date.now() };
    },
    [range, has]
  );

  const { loading, reload } = state;
  useEffect(() => {
    if (loading) return;
    const refresh = () => {
      if (!document.hidden) reload();
    };
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [loading, reload]);

  if (state.loading && !state.data) return <Loading label="加载概览数据" />;
  if (state.error) return <ErrorState message={state.error} onRetry={state.reload} />;
  if (!state.data) return null;
  const { dashboard, system } = state.data;
  const day = (ms: number) => new Intl.DateTimeFormat('en-CA', {
    timeZone: dashboard.range.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(ms);
  const period = new URLSearchParams({
    from: day(dashboard.range.from), to: day(dashboard.range.to), cutoff: String(dashboard.range.to),
  });
  const totals = dashboard.totals;

  const delta = (key: 'roomsCreated' | 'gamesStarted' | 'gamesFinished', value: number, label: string) => {
    if (!state.data?.previous?.length) return label;
    const diff = value - state.data.previous.reduce((sum, day) => sum + day[key], 0);
    return '较前一等长时段 ' + (diff > 0 ? '+' : '') + formatNumber(diff);
  };
  const abandoned = dashboard.gameStatusDistribution.find(item => item.key === 'abandoned')?.count ?? 0;
  return (
    <>
      <PageHeader
        title={studio ? '运营概览' : '概览'}
        description={`统计时间范围：${day(dashboard.range.from)} 至 ${day(dashboard.range.to)}（${dashboard.range.timeZone}） · 更新于 ${formatDateTime(state.data.updated)}`}
        actions={
          <div className="toolbar">
            <Select
              ariaLabel="时间范围"
              value={range}
              onChange={value => {
                history.replaceState(null, '', '/dashboard?range=' + value);
                setRange(value);
              }}
              options={[
                { value: '7d', label: '最近 7 天' },
                { value: '30d', label: '最近 30 天' },
                { value: '90d', label: '最近 90 天' },
              ]}
            />
            <Button onClick={state.reload}>刷新</Button>
          </div>
        }
      />

      {state.loading && <span role="status">正在更新数据</span>}
      {has('system.read') && (!system || !system.ready) && <div role="alert" className="form-error">
        {system ? '服务尚未就绪' : '系统状态暂不可用'} <Button onClick={() => navigate('/system')}>查看系统状态</Button>
      </div>}
      {studio && system && (system.recovery?.isolatedRooms > 0 || system.migrationPending?.length > 0 ||
        (system.storageMode !== 'memory' && system.database === 'down')) && <div role="alert" className="form-error">
        {system.recovery?.isolatedRooms > 0 && <span>隔离房间 {system.recovery.isolatedRooms} 间　</span>}
        {system.migrationPending?.length > 0 && <span>待执行迁移 {system.migrationPending.length} 项　</span>}
        {system.storageMode !== 'memory' && system.database === 'down' && <span>数据库不可用　</span>}
        <Button onClick={() => navigate('/system')}>查看系统状态</Button>
      </div>}
      {studio && <div className="live-strip">
        <strong>当前房间</strong>
        <Button onClick={() => navigate('/rooms?status=waiting')}>等待中 {totals.waitingRoomCount}</Button>
        <Button onClick={() => navigate('/rooms?status=active_game')}>对局中（含投票） {totals.onlineRoomCount}</Button>
        {abandoned > 0 && <Button onClick={() => navigate('/games?status=abandoned&' + period)}>所选时段中止 {abandoned} 局，查看明细</Button>}
      </div>}
      <div className="stat-grid">
        <StatCard label="房间总数" value={formatNumber(totals.roomTotal)} hint={delta('roomsCreated', totals.roomTotal, '所选时间范围内创建')} onClick={() => navigate('/rooms?' + period)} />
        <StatCard label="对局总数" value={formatNumber(totals.gameTotal)} hint={delta('gamesStarted', totals.gameTotal, '所选时间范围内开局')} onClick={() => navigate('/games?' + period)} />
        <StatCard label="已完成对局" value={formatNumber(totals.finishedGameTotal)} hint={delta('gamesFinished', totals.finishedGameTotal, '仅统计正常结束')} onClick={() => navigate('/games?status=finished&' + period)} />
        <StatCard label="对局完成率" value={formatPercent(totals.completionRate)} hint="完成 /（完成 + 中止）" />
        <StatCard label="平均对局时长" value={formatDuration(totals.averageDurationMs)} hint="按已结束对局计算" />
        {studio ? <StatCard label="中止对局" value={formatNumber(abandoned)} hint="按开局时间统计" onClick={() => navigate('/games?status=abandoned&' + period)} /> : <StatCard label="当前对局中房间"  value={formatNumber(totals.onlineRoomCount)} hint={`等待中 ${totals.waitingRoomCount}`} onClick={() => navigate('/rooms?status=active_game')} />}
      </div>

      {studio ? <Insights data={dashboard} /> : <Panel title="对局数量趋势" extra={<span className="panel__hint">单位：局</span>}>
        <LineChart
          title="每日开局数"
          points={dashboard.daily.map(point => ({ label: point.date, value: point.gamesStarted }))}
        />
        <SectionNote>
          口径：按对局创建时间归入所在自然日；时区 {dashboard.range.timeZone}；对局记录保留 90 天。
        </SectionNote>
      </Panel>}

      <div className="grid-2">
        <Panel title="最近房间" extra={<Button variant="ghost" onClick={() => navigate('/rooms')}>查看全部</Button>}>
          <DataTable
            rows={dashboard.recentRooms}
            rowKey={row => row.roomId}
            onRowClick={row => navigate(`/rooms?code=${row.code}`)}
            empty="所选范围内暂无房间"
            columns={[
              { key: 'code', title: '房间号', render: row => row.code },
              {
                key: 'status',
                title: '状态',
                render: row => <Badge tone={statusTone(row.status)}>{ROOM_STATUS_LABELS[row.status] ?? row.status}</Badge>,
              },
              { key: 'count', title: '人数', render: row => `${row.playerCount}/${row.targetPlayerCount}` },
              { key: 'created', title: '创建时间', render: row => formatDateTime(row.createdAt) },
            ]}
          />
        </Panel>
        <Panel title="最近对局" extra={<Button variant="ghost" onClick={() => navigate('/games')}>查看全部</Button>}>
          <DataTable
            rows={dashboard.recentGames}
            rowKey={row => row.gameId}
            empty="所选范围内暂无对局"
            onRowClick={row => navigate(`/games?gameId=${row.gameId}`)}
            columns={[
              { key: 'room', title: '房间', render: row => row.roomCode },
              {
                key: 'status',
                title: '状态',
                render: row => <Badge tone={statusTone(row.status)}>{GAME_STATUS_LABELS[row.status] ?? row.status}</Badge>,
              },
              { key: 'winner', title: '胜者', render: row => row.winnerNickname ?? '—' },
              { key: 'duration', title: '时长', render: row => formatDuration(row.durationMs) },
            ]}
          />
        </Panel>
      </div>

      <div className="grid-2">
        <Panel title="最近系统事件">
          {dashboard.recentEvents.length === 0 ? (
            <p className="muted">{has('audit.read') ? '暂无系统事件。' : '当前角色无审计查看权限。'}</p>
          ) : (
            <ul className="event-list">
              {dashboard.recentEvents.map(event => (
                <li key={event.id}>
                  <span>{formatDateTime(event.createdAt)}</span>
                  <strong>{event.eventType}</strong>
                  <Badge tone={statusTone(event.result)}>{event.result}</Badge>
                  <span className="muted">{event.actorUsername ?? '系统'}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="服务健康">
          {system ? (
            <ul className="kv-list">
              <li><span>健康状态</span><strong>{system.health.status}</strong></li>
              <li><span>服务就绪</span><strong>{system.ready ? '就绪' : '未就绪'}</strong></li>
              <li><span>数据库</span><strong>{system.storageMode === 'memory' ? '内存模式，未使用数据库' : system.database}</strong></li>
              <li><span>迁移状态</span><strong>{system.migrations}</strong></li>
              <li><span>服务版本</span><strong>{system.version}</strong></li>
            </ul>
          ) : (
            <p className="muted">{has('system.read') ? '系统状态加载失败，请刷新重试。' : '当前角色无系统状态查看权限。'}</p>
          )}
        </Panel>
      </div>
    </>
  );
}
