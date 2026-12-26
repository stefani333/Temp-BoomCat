import { useState } from 'react';
import type { DashboardData } from '../api';
import { Panel } from '../components/ui';
import { GAME_STATUS_LABELS, formatNumber } from '../format';

const metrics = [
  ['gamesStarted', '开局'],
  ['gamesFinished', '完赛'],
  ['gamesAbandoned', '中止'],
  ['roomsCreated', '建房'],
] as const;
const colors: Record<string, string> = {
  finished: '#167562', playing: '#f38746', abandoned: '#a9b3bc',
};

export function Insights({ data }: { data: DashboardData }) {
  const [metric, setMetric] = useState<typeof metrics[number][0]>('gamesStarted');
  const [compare, setCompare] = useState(false);
  const max = Math.max(1, ...data.daily.map(day => compare ? day.gamesStarted : day[metric]));
  const buckets = data.gameStatusDistribution;
  const total = buckets.reduce((sum, item) => sum + item.count, 0);
  let offset = 0;
  const stops = buckets.map(({ key, count }) => {
    const start = offset;
    offset += 100 * count / (total || 1);
    return (colors[key] ?? '#657681') + ' ' + start + '% ' + offset + '%';
  });

  return <div className="insights">
    <Panel title="每日趋势" extra={<div className="segments">
      {metrics.map(([key, label]) =>
        <button key={key} type="button" aria-pressed={!compare && key === metric}
          onClick={() => { setCompare(false); setMetric(key); }}>{label}</button>)}
      <button type="button" aria-pressed={compare} onClick={() => setCompare(true)}>对比</button>
    </div>}>
      {compare && <p>绿色为开局，橙色为其中已完赛的对局</p>}
      {data.daily.length ? <>
        <div className="plot">
          <div className="axis"><span>{formatNumber(max)}</span><span>0</span></div>
          <div className="bars">
            {data.daily.map((day, i) =>
              <div key={day.date} className="bar" tabIndex={0}
                aria-label={day.date + ' ' + (compare ? day.gamesStarted + '/' + day.gamesFinished : day[metric])}>
                <span className="tip" style={{ left: i < 2 ? 0 : 'auto', right: i < 2 ? 'auto' : 0 }}>
                  {day.date}　{compare ? day.gamesStarted + ' / ' + day.gamesFinished : formatNumber(day[metric])}
                </span>
                <i style={{ height: 100 * (compare ? day.gamesStarted : day[metric]) / max + '%' }}/>
                {compare && <i style={{ background: '#ed783d', height: 100 * day.gamesFinished / max + '%' }}/>}
                {(i === data.daily.length - 1 || (i % Math.ceil(data.daily.length / 6) === 0 &&
                  i < data.daily.length - data.daily.length / 9)) && <small>{day.date.slice(5)}</small>}
              </div>)}
          </div>
        </div>
        <p className="muted">按创建日统计 · {data.range.timeZone} · 对局记录保留 90 天</p>
      </> : <p className="muted">所选范围内暂无趋势数据</p>}
    </Panel>
    <Panel title="对局状态分布">
      <div className="mix">
        <div className="ring" style={{ background: total ? 'conic-gradient(' + stops.join(',') + ')' : undefined }}>
          <div><strong>{formatNumber(total)}</strong>对局数</div>
        </div>
        <div>{total ? buckets.map(({ key, count }) =>
          <div className="legend" key={key}>
            <i style={{ background: colors[key] ?? '#657681' }}/>
            {GAME_STATUS_LABELS[key] ?? key}<b>{formatNumber(count)}</b>
          </div>) : <span className="muted">暂无对局</span>}</div>
      </div>
    </Panel>
  </div>;
}
