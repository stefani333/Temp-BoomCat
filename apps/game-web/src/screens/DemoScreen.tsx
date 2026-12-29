import { useState } from 'react';
import { runFullSimulation, type SimulationOutcome } from '@bombcat/game-core';
import { createSecureSeed } from '../seed';
import { Button, Field, Pill, Segmented } from '../design/ui';

interface DemoScreenProps {
  onBack: () => void;
}

const COUNTS: Array<{ value: 2 | 3 | 4 | 5; label: string }> = [
  { value: 2, label: '2 人' },
  { value: 3, label: '3 人' },
  { value: 4, label: '4 人' },
  { value: 5, label: '5 人' },
];

/** G-11 自动演示：不写本地存档、不创建房间、不发请求。 */
export function DemoScreen({ onBack }: DemoScreenProps) {
  const [count, setCount] = useState<2 | 3 | 4 | 5>(4);
  const [seed, setSeed] = useState('20261203');
  const [outcome, setOutcome] = useState<SimulationOutcome | null>(null);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);

  const run = () => {
    setRunning(true);
    setError('');
    const seedValue = Number(seed.trim());
    try {
      const result = runFullSimulation({
        playerCount: count,
        seed: Number.isInteger(seedValue) ? seedValue : createSecureSeed(),
      });
      setOutcome(result);
    } catch (err) {
      setOutcome(null);
      setError(err instanceof Error ? err.message : '演示失败');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="bc-page clay" style={{ maxWidth: 760 }}>
      <header className="topbar">
        <div>
          <p className="topbar__eyebrow">验证工具</p>
          <h1 className="bc-title">自动演示一局</h1>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          返回首页
        </Button>
      </header>

      <section className="panel">
        <p className="panel__note">
          使用与真人模式相同的规则引擎，由模拟玩家完整打完一局，用于验证多人数对局、炸弹淘汰与胜负结算。本页不写本地存档、不创建房间、不请求服务端。
        </p>
        <Field label="参与人数">
          <Segmented options={COUNTS} value={count} onChange={setCount} ariaLabel="演示人数" />
        </Field>
        <Field label="随机种子" hint="留空或非整数时使用安全随机源">
          <input value={seed} inputMode="numeric" onChange={event => setSeed(event.target.value)} />
        </Field>
        <Button variant="primary" block onClick={run} loading={running}>
          运行自动对局
        </Button>
        {error ? (
          <p className="hint hint--warn" role="alert" style={{ marginTop: 12 }}>
            {error}
          </p>
        ) : null}
      </section>

      {outcome ? (
        <section className="panel">
          <h3>{outcome.finished ? '对局完成' : '对局未完成'}</h3>
          <dl className="demo-stats">
            <div>
              <dt>获胜者</dt>
              <dd>{outcome.winnerName ?? '无'}</dd>
            </div>
            <div>
              <dt>执行步数</dt>
              <dd>{outcome.steps}</dd>
            </div>
            <div>
              <dt>参与人数</dt>
              <dd>{outcome.state.players.length}</dd>
            </div>
            <div>
              <dt>存活人数</dt>
              <dd>{outcome.state.players.filter(p => p.alive).length}</dd>
            </div>
          </dl>
          {outcome.error ? <p className="hint hint--warn">异常：{outcome.error}</p> : null}
          <div className="event-log event-log--full">
            {outcome.state.eventLog.slice(-60).map(event => (
              <p key={event.seq} className={`event event--${event.kind}`}>
                <span>{String(event.seq).padStart(2, '0')}</span>
                {event.message}
              </p>
            ))}
          </div>
          <div className="bc-btn-row" style={{ marginTop: 12 }}>
            <Button variant="ghost" onClick={run}>
              再跑一局
            </Button>
            <Pill tone="ready">规则引擎实际执行</Pill>
          </div>
        </section>
      ) : null}
    </div>
  );
}
