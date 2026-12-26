import { param } from '../filters';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { formatDuration, GAME_STATUS_LABELS, ROOM_STATUS_LABELS } from '../format';
import { useAsync } from '../hooks';
import {
  BarChart,
  Button,
  ErrorState,
  LineChart,
  Loading,
  PageHeader,
  Panel,
  SectionNote,
  Select,
} from '../components/ui';

export function StatisticsPage() {
  const [range, setRange] = useState(param('range') || '30d');
  const [from, setFrom] = useState(param('from'));
  const [to, setTo] = useState(param('to'));
  const [custom, setCustom] = useState<{ from: string; to: string } | undefined>(range === 'custom' && from && to ? { from, to } : undefined);
  useEffect(() => {
    const params = new URLSearchParams({ range, ...custom });
    history.replaceState(null, '', '/statistics?' + params);
  }, [custom, range]);
  const state = useAsync(() => api.statistics(custom ?? { range }), [range, custom]);

  if (state.loading && !state.data) return <Loading label="加载统计数据" />;
  if (state.error) return <ErrorState message={state.error} onRetry={() => { setCustom(undefined); setRange('30d'); state.reload(); }} />;
  if (!state.data) return null;
  const { daily, roomSizeDistribution, gameStatusDistribution, range: meta } = state.data;

  return (
    <>
      <PageHeader
        title="数据统计"
        description={`统计口径：最多查询 366 天，对局保留 90 天；时区 ${meta.timeZone}`}
        actions={
          <div className="toolbar">
            <Select
              ariaLabel="统计时间范围"
              value={range}
              onChange={value => { setFrom(''); setTo(''); setCustom(undefined); setRange(value); }}
              options={[
                ...(custom ? [{ value: 'custom', label: '自定义' }] : []),
                { value: '7d', label: '最近 7 天' },
                { value: '30d', label: '最近 30 天' },
                { value: '90d', label: '最近 90 天' },
              ]}
            />
            <input type="date" className="input" aria-label="统计起日" value={from} onChange={e => setFrom(e.target.value)} />
            <input type="date" className="input" aria-label="统计止日" min={from} value={to} onChange={e => setTo(e.target.value)} />
            <Button disabled={!from || !to || from > to || Date.parse(to) - Date.parse(from) >= 366 * 86400000} onClick={() => { setRange('custom'); setCustom({ from, to }); }}>按日期查询</Button>
            <Button loading={state.loading} onClick={state.reload}>刷新</Button>
          </div>
        }
      />

      <div className="grid-2">
        <Panel title="房间数量趋势">
          <LineChart
            title="每日新建房间数"
            unit=" 间"
            points={daily.map(point => ({ label: point.date, value: point.roomsCreated }))}
          />
        </Panel>
        <Panel title="对局数量趋势">
          <LineChart
            title="每日开局数"
            unit=" 局"
            points={daily.map(point => ({ label: point.date, value: point.gamesStarted }))}
          />
        </Panel>
        <Panel title="完成率趋势">
          <LineChart
            title="每日对局完成率"
            unit="%"
            points={daily.map(point => ({
              label: point.date,
              value: point.completionRate === null ? null : Number((point.completionRate * 100).toFixed(1)),
            }))}
          />
          <SectionNote>完成率 = 正常结束对局 /（正常结束 + 中止）；无结束对局的日期不计入。</SectionNote>
        </Panel>
        <Panel title="平均对局时长趋势">
          <LineChart
            title="每日平均时长"
            unit=" 分钟"
            points={daily.map(point => ({
              label: point.date,
              value:
                point.averageDurationMs === null
                  ? null
                  : Number((point.averageDurationMs / 60000).toFixed(1)),
            }))}
          />
          <SectionNote>平均时长按已结束对局的结束时间减开始时间计算。</SectionNote>
        </Panel>
      </div>

      <div className="grid-2">
        <Panel title="房间人数分布">
          <BarChart
            title="按房间快照中的玩家人数"
            items={roomSizeDistribution.map(bucket => ({
              label: `${bucket.key} 人`,
              value: bucket.count,
            }))}
          />
        </Panel>
        <Panel title="对局状态分布">
          <BarChart
            title="按对局状态"
            items={gameStatusDistribution.map(bucket => ({
              label: GAME_STATUS_LABELS[bucket.key] ?? bucket.key,
              value: bucket.count,
            }))}
          />
        </Panel>
      </div>

      <Panel title="每日明细">
        <table className="mini-table">
          <thead>
            <tr>
              <th>日期</th>
              <th>新建房间</th>
              <th>开局数</th>
              <th>完成数</th>
              <th>中止数</th>
              <th>完成率</th>
              <th>平均时长</th>
            </tr>
          </thead>
          <tbody>
            {daily.map(point => (
              <tr key={point.date}>
                <td>{point.date}</td>
                <td>{point.roomsCreated}</td>
                <td>{point.gamesStarted}</td>
                <td>{point.gamesFinished}</td>
                <td>{point.gamesAbandoned}</td>
                <td>{point.completionRate === null ? '—' : `${(point.completionRate * 100).toFixed(1)}%`}</td>
                <td>{formatDuration(point.averageDurationMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <SectionNote>房间状态说明：{Object.values(ROOM_STATUS_LABELS).join('、')}。</SectionNote>
      </Panel>
    </>
  );
}
