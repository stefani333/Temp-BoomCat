import { useEffect, useState } from 'react';
import { cardDisplayName } from '@bombcat/game-core';
import { CatAvatar } from '../components/CatAvatar';
import { Button, Field, Modal, Segmented, spriteStyle } from '../design/ui';
import { createSecureSeed } from '../seed';
import { SOLO_COUNTS, type SoloCount } from '../soloSetup';
import { CARD_SPRITE_INDEX, spriteIndexOf } from '../table/canvas/atlas';
import { demoTimeline, nextHighlight, type DemoFrame } from './demoTimeline';
import './demo.css';

const tips: Record<string, string> = {
  draw: '抽牌后结束当前回合。',
  play: '出牌不会重置 30 秒倒计时。',
  counter: '休想可以取消行动，也能反制休想。',
};

function DemoTable({ frame }: { frame: DemoFrame }) {
  const { kind, discard, players, winner } = frame;
  const danger = kind === 'elimination' || (kind === 'bomb' && frame.message.includes('抽到'));
  const face = danger ? CARD_SPRITE_INDEX.bomb : discard && spriteIndexOf(discard.cat ?? discard.type);
  const cardName = danger ? '炸弹猫' : discard ? cardDisplayName(discard).split('（')[0] : '弃牌堆';
  return (
    <section className="demo-felt" aria-label="演示牌桌" data-count={players.length} data-danger={danger}>
      {players.map((player, i) => (
        <div className="demo-player" key={player.id} data-seat={i + 1}
          data-active={player.id === (winner ?? frame.actor)} data-out={!player.alive}>
          <CatAvatar index={i} />
          <div>
            <strong>{player.name}</strong>
            <div className="demo-hand">
              {player.alive && !winner && Array.from({ length: Math.min(5, player.handCount) }, (_, j) =>
                <i key={j} aria-hidden="true" />)}
              {player.id === winner ? '获胜' : player.alive ? `${player.handCount} 张` : '出局'}
            </div>
          </div>
        </div>
      ))}
      <div className="demo-piles">
        <div><span className="demo-deck" />抽牌堆 {frame.deck}</div>
        <div>
          <span className="demo-face" style={face == null ? undefined : spriteStyle(face)} />
          {cardName}
        </div>
      </div>
      {players.map((player, i) => player.id === frame.actor && (kind === 'draw' || kind === 'play' || danger) && (
        <div key={player.id + frame.message + frame.deck + discard?.id} className="demo-flight"
          data-seat={i + 1} data-kind={danger ? 'bomb' : kind} aria-hidden="true">
          <span style={kind === 'draw' || face == null ? undefined : spriteStyle(face)} />
        </div>
      ))}
    </section>
  );
}

export function DemoScreen({ onBack }: { onBack: () => void }) {
  const [count, setCount] = useState<SoloCount>(4);
  const [draft, setDraft] = useState('');
  const [seed, setSeed] = useState('');
  const [frames, setFrames] = useState<DemoFrame[]>([]);
  const [error, setError] = useState('');
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [dialog, setDialog] = useState<'seed' | 'reset' | 'log' | null>(null);
  const frame = frames[index];
  const finished = index === frames.length - 1;
  const last = frames.length - 1;
  const close = () => setDialog(null);

  useEffect(() => {
    if (!playing || finished || dialog) return;
    const timer = window.setTimeout(() => setIndex(index + 1), 2400 / speed);
    return () => window.clearTimeout(timer);
  }, [index, playing, finished, speed, dialog]);

  function run(repeat: boolean) {
    try {
      const number = repeat ? Number(draft) : createSecureSeed();
      const timeline = demoTimeline(count, number);
      setSeed(String(number));
      setFrames(timeline);
      setIndex(0);
      setPlaying(true);
      setError('');
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : '演示失败');
    }
  }

  function seek(step: number) {
    setPlaying(false);
    setIndex(step);
  }

  return (
    <main className="demo-stage clay">
      <header className="topbar">
        <h1>新手指引</h1>
        {frame && <small>{count} 人局 · 编号 {seed}</small>}
        <Button onClick={onBack}>返回首页</Button>
      </header>
      {!frame ? (
        <section className="demo-intro panel">
          <div>
            <h2>看猫咪们玩一局</h2>
            <p>从发牌到拆弹，跟着高亮的猫咪看它怎么出牌。随时暂停或跳到关键一步，不影响你的存档。</p>
            <Segmented options={SOLO_COUNTS} value={count} onChange={setCount} ariaLabel="演示人数" />
          </div>
          <div>
            <Button variant="primary" onClick={() => run(false)}>自动演示一局</Button>
            <Button onClick={() => { setError(''); setDraft(seed); setDialog('seed'); }}>重看同一局</Button>
            {error && !dialog && <p role="alert">{error}</p>}
          </div>
        </section>
      ) : (
        <>
          <DemoTable frame={frame} />
          <div className="demo-caption" aria-live="polite">
            <strong>第 {frame.turn} 回合 · {frame.message}</strong>
            {tips[frame.kind] && <span>{tips[frame.kind]}</span>}
          </div>
          <footer className="demo-controls">
            <label>
              第 {index + 1}/{frames.length} 步
              <input type="range" min="0" max={last} value={index} aria-label="演示进度"
                onChange={e => seek(e.target.valueAsNumber)} />
            </label>
            {finished ? <>
              <Button variant="primary" onClick={() => { setIndex(0); setPlaying(true); }}>再看一遍</Button>
              <Button onClick={() => setDialog('log')}>对局记录</Button>
            </> : <>
              <Button variant="primary" onClick={() => setPlaying(!playing)}>{playing ? '暂停' : '播放'}</Button>
              <Button onClick={() => seek(index + 1)}>下一步</Button>
              <Button aria-label={`播放速度 ${speed} 倍`} onClick={() => setSpeed(speed === 1 ? 2 : 1)}>{speed}×</Button>
              <Button onClick={() => seek(nextHighlight(frames, index))}>关键事件</Button>
              <Button onClick={() => seek(last)}>看结局</Button>
            </>}
            <Button variant="ghost" onClick={() => setDialog('reset')}>重新选择</Button>
          </footer>
        </>
      )}
      {dialog === 'seed' && (
        <Modal title="重看同一局" onClose={close}>
          <form className="lobby-editor" onSubmit={event => { event.preventDefault(); run(true); }}>
            <Field label="演示编号" hint={`使用相同人数和编号重播，当前为 ${count} 人局`} error={error}>
              <input value={draft} inputMode="numeric" placeholder="输入演示编号" maxLength={10} required
                onChange={event => { setDraft(event.target.value.replace(/\D/g, '')); setError(''); }} />
            </Field>
            <Button onClick={() => { setError(''); close(); }}>取消</Button>
            <Button type="submit" variant="primary" disabled={!draft || Number(draft) > 0xffffffff}>重播</Button>
          </form>
        </Modal>
      )}
      {dialog === 'reset' && (
        <Modal title="结束演示并重新选择？" onClose={close} narrow>
          <p>返回后，可用 {count} 人局和编号 {seed} 重播。</p>
          <div className="modal__actions">
            <Button onClick={close}>取消</Button>
            <Button variant="primary" onClick={() => { setFrames([]); setIndex(0); setPlaying(false); close(); }}>确认返回</Button>
          </div>
        </Modal>
      )}
      {dialog === 'log' && (
        <Modal title="对局记录" onClose={close}>
          <div className="demo-log">
            <p>{count} 人局 · {frames.length} 步 · {frame?.message}</p>
            <div className="event-log event-log--full">
              {frames.map((item, i) => <p key={i}>{i + 1}. {item.message}</p>)}
            </div>
            <Button block onClick={close}>返回</Button>
          </div>
        </Modal>
      )}
    </main>
  );
}
