import { useState } from 'react';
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
  const [range, setRange] = useState('30d');
  const state = useAsync(() => api.statistics({ range }), [range]);

  if (state.loading) return <Loading label="加载统计数据" />;
  if (state.error) return <ErrorState message={state.error} onRetry={state.reload} />;
  if (!state.data) return null;
  const { daily, roomSizeDistribution, gameStatusDistribution, range: meta } = state.data;

  return (
    <>
      <PageHeader
        title="数据统计"
        description={`统计口径：仅使用数据库现有业务数据；时区 ${meta.timeZone}`}
        actions={
          <div className="toolbar">
            <Select
              ariaLabel="统计时间范围"
              value={range}
              onChange={setRange}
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
            title="按开局时在座人数"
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
