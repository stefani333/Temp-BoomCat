import { useEffect, useState } from 'react';
import { runFullSimulation, type SimulationOutcome } from '@bombcat/game-core';
import { createSecureSeed } from '../seed';
import { Button, Field, Segmented } from '../design/ui';

interface DemoScreenProps {
  onBack: () => void;
}

const COUNTS: Array<{ value: 2 | 3 | 4 | 5; label: string }> = [
  { value: 2, label: '2 人' },
  { value: 3, label: '3 人' },
  { value: 4, label: '4 人' },
  { value: 5, label: '5 人' },
];

const hints: Record<string, string> = {
  game: '最后一位还在场的玩家获胜。留好拆除卡，它能救你一命。',
  play: '轮到你时，可以连续出牌，也可以直接抽牌结束回合。',
  draw: '抽到普通牌就收进手牌，这个回合结束。',
  bomb: '有拆除卡就能化险为夷。把炸弹猫秘密放回牌堆，小心下次再抽到它。',
  elimination: '抽到炸弹猫又没有拆除卡，就会被淘汰。',
  counter: '休想可以取消其他玩家的出牌效果，也可以反制另一张休想。',
  effect: '留意卡牌生效后的变化，跳过和攻击都能帮你避开这次抽牌。',
  finish: '最后留下的猫咪赢了。现在可以回大厅试一局了。',
};

/** G-11 自动演示：不写本地存档、不创建房间、不发请求。 */
export function DemoScreen({ onBack }: DemoScreenProps) {
  const [count, setCount] = useState<2 | 3 | 4 | 5>(4);
  const [seed, setSeed] = useState('');
  const [outcome, setOutcome] = useState<SimulationOutcome | null>(null);
  const [error, setError] = useState('');
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const events = outcome?.state.eventLog.filter(event => !event.privateTo && event.kind !== 'room') ?? [];
  const current = events[index];
  const finished = index >= events.length - 1;

  useEffect(() => {
    if (!playing || finished) return;
    const timer = window.setTimeout(() => setIndex(index + 1), 2400);
    return () => window.clearTimeout(timer);
  }, [index, playing, finished]);

  const run = () => {
    setError('');
    const seedValue = Number(seed.trim());
    try {
      const result = runFullSimulation({
        playerCount: count,
        seed: seed.trim() && Number.isInteger(seedValue) ? seedValue : createSecureSeed(),
      });
      if (result.error) throw new Error(result.error);
      setIndex(0);
      setPlaying(true);
      setOutcome(result);
    } catch (err) {
      setOutcome(null);
      setError(err instanceof Error ? err.message : '演示失败');

    }
  };

  return (
    <div className="bc-page clay" style={{ maxWidth: 760 }}>
      <header className="topbar">
        <div>
          <p className="topbar__eyebrow">BOMB CAT</p>
          <h1 className="bc-title">新手指引</h1>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          返回首页
        </Button>
      </header>

      <section className="panel">
        {current ? (
          <>
            <p>第 {index + 1} / {events.length} 步</p>
            <progress value={index + 1} max={events.length} aria-label="演示进度" />
            <h2 aria-live="polite">{current.message}</h2>
            <p className="panel__note">{hints[current.kind]}</p>
            <div className="bc-btn-row">
              {!finished && (
                <>
                  <Button variant="primary" onClick={() => setPlaying(!playing)}>
                    {playing ? '暂停' : '继续播放'}
                  </Button>
                  <Button variant="muted" onClick={() => {
                    setPlaying(false);
                    setIndex(index + 1);
                  }}>下一步</Button>
                </>
              )}
              <Button variant="ghost" onClick={() => setOutcome(null)}>重新选择</Button>
            </div>
          </>
        ) : (
          <>
            <p className="panel__note">选好人数，看猫咪们自动玩一局。你可以随时暂停，慢慢看每张牌的效果。演示不会影响你的存档。</p>
            <Field label="参与人数">
              <Segmented options={COUNTS} value={count} onChange={setCount} ariaLabel="演示人数" />
            </Field>
            <details>
              <summary>重看同一局</summary>
              <Field label="演示编号" hint="使用相同人数和编号可重看同一局，留空随机">
                <input value={seed} inputMode="numeric" onChange={event => setSeed(event.target.value)} />
              </Field>
            </details>
            <Button variant="primary" block onClick={run}>自动演示一局</Button>
          </>
        )}
        {error ? (
          <p className="hint hint--warn" role="alert" style={{ marginTop: 12 }}>
            {error}
          </p>
        ) : null}
      </section>

      {outcome && finished ? (
        <section className="panel">
          <h3>{outcome.finished ? '对局完成' : '对局未完成'}</h3>
          <dl className="demo-stats">
            <div>
              <dt>获胜者</dt>
              <dd>{outcome.winnerName ?? '无'}</dd>
            </div>
            <div>
              <dt>演示步数</dt>
              <dd>{events.length}</dd>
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
          <div className="event-log event-log--full">
            {events.map(event => (
              <p key={event.seq} className={`event event--${event.kind}`}>
                <span>{String(event.seq).padStart(2, '0')}</span>
                {event.message}
              </p>
            ))}
          </div>
          <div className="bc-btn-row" style={{ marginTop: 12 }}>
            <Button variant="ghost" onClick={() => { setIndex(0); setPlaying(true); }}>
              再看一遍
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
