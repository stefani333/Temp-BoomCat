import { useState } from 'react';
import type { GameView } from '@bombcat/game-core';
import { Button, Field, Modal, Segmented } from '../design/ui';
import { SOLO_COUNTS, soloBots, type SoloCount, type SoloSetup } from '../soloSetup';
import './soloRoom.css';

interface RoomScreenProps {
  view: GameView;
  onConfigure?: (setup: SoloSetup) => void;
  onStart: (setup: SoloSetup) => void;
  onBack: () => void;
}

function initialSeats(view: GameView) {
  const count = SOLO_COUNTS.find(option => option.value === view.targetPlayerCount)?.value ?? 4;
  const name = view.players.find(p => p.id === view.myPlayerId)?.name || '我';
  const bots = view.players.filter(p => p.isBot).map(p => p.name);
  const additions = soloBots(5, name).filter(bot => !bots.includes(bot));
  return {
    name,
    count,
    bots: [...bots, ...additions].slice(0, count - 1),
    first: view.players.find(p => p.id === view.startPlayerId)?.seat ?? 1,
    empty: [] as number[],
  };
}

export function RoomScreen({ view, onConfigure, onStart, onBack }: RoomScreenProps) {
  const [seats, setSeats] = useState(() => initialSeats(view));
  const [rules, setRules] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const { count, name, bots, empty } = seats;
  const total = count - empty.length;

  function setup(next: typeof seats, play = false): SoloSetup {
    const occupied = next.bots.filter((_, i) => !next.empty.includes(i));
    const firstBot = next.bots[next.first - 2];
    return {
      name: next.name,
      count: play ? (occupied.length + 1) as SoloCount : next.count,
      bots: occupied,
      startSeat: firstBot ? occupied.indexOf(firstBot) + 2 : 1,
    };
  }

  function update(next: typeof seats) {
    setSeats(next);
    onConfigure?.(setup(next));
  }

  function resize(size: SoloCount, reset = false) {
    const names = reset ? [] : bots;
    const extra = soloBots(5, name).filter(bot => !names.includes(bot));
    update({ name, count: size, bots: [...names, ...extra].slice(0, size - 1),
      first: seats.first <= size ? seats.first : 1, empty: [] });
  }

  return (
    <main className="solo-room clay">
      <header>
        <h1>单机模式 <span>等待开局</span></h1>
        <Segmented options={SOLO_COUNTS} value={count} onChange={size => resize(size)} ariaLabel="本局人数" />
        <Button onClick={onBack}>返回首页</Button>
      </header>
      <section className="seat-list" data-count={count} aria-label="玩家席位">
        <button type="button" className="seat solo-me" title="点击修改昵称"
          onClick={() => setDraft(name)} aria-label={`修改昵称，${name}`}>
          <span className="solo-avatar" />
          <span><strong>{name}</strong><small>玩家 · 已就绪</small></span>
        </button>
        {bots.map((bot, i) => {
          const vacant = empty.includes(i);
          return (
            <button key={i} type="button" className={vacant ? 'seat vacant' : 'seat'}
              title={vacant ? '点击添加电脑' : '点击移除电脑'}
              aria-label={vacant ? `添加电脑到第${i + 2}座` : `移除电脑·${bot}`}
              onClick={() => update({ ...seats, empty: vacant ? empty.filter(n => n !== i) : [...empty, i] })}>
              {vacant ? <span><strong>＋ 空位</strong><small>点击添加电脑</small></span> : <>
                <span className="solo-avatar" />
                <span><strong>电脑·{bot}</strong><small>AI · 已就绪</small></span>
                <span className="solo-minus" aria-hidden="true">−</span>
              </>}
            </button>
          );
        })}
      </section>
      <section className="solo-summary">
        <div aria-live="polite">
          <h2>{total >= 2 ? `${total}人局 · 炸弹猫 ${Math.max(2, total - 1)} 张` : '请至少添加一位电脑'}</h2>
          <p>每人 5 张手牌（含 1 张拆除）</p>
          <p>{total === 2 ? '发牌后放入 2 张拆除' : '发牌后放入剩余拆除'}</p>
        </div>
        <Button className="solo-rules" onClick={() => setRules(true)}>查看完整规则</Button>
        <Button className="solo-start" variant="primary" disabled={total < 2} onClick={() => onStart(setup(seats, true))}>
          <svg width="22" height="24" viewBox="0 0 22 24" aria-hidden="true">
            <path d="M3 4Q3 1 6 3L19 11Q21 12 19 13L6 21Q3 23 3 20Z" fill="#fff8de" stroke="#924510" strokeWidth="2.5" />
          </svg>
          开始游戏
        </Button>
        <div className="solo-tools">
          <Button disabled={!empty.length} onClick={() => update({ ...seats, empty: [] })}>一键补齐电脑</Button>
          <Button onClick={() => resize(4, true)}>重置配置</Button>
        </div>
        <small>进度会自动保存，下次点「继续上局」就能接着玩。</small>
      </section>
      {rules && (
        <Modal title="开局说明" onClose={() => setRules(false)}>
          <ol className="bc-rule-list">
            <li>每位玩家初始 5 张手牌，其中 1 张拆除（消火）。</li>
            <li>炸弹猫数量：2 人 2 张、3 人 2 张、4 人 3 张、5 人 4 张。</li>
            <li>发完手牌后，双人局再放入两张拆除，其他人数则放入剩下的全部拆除。</li>
            <li>第一局由你先出牌，之后由上局赢家先出。</li>
            <li>进度会自动保存在这里，下次点「继续上局」就能接着玩。</li>
          </ol>
          <Button block variant="primary" onClick={() => setRules(false)}>知道了</Button>
        </Modal>
      )}
      {draft !== null && (
        <Modal title="修改昵称" onClose={() => setDraft(null)}>
          <form className="lobby-editor" onSubmit={event => {
            event.preventDefault();
            const nickname = draft.trim();
            if (!nickname) return;
            const replacement = soloBots(5, nickname).find(bot => !bots.includes(bot));
            update({ ...seats, name: nickname, bots: bots.map(bot => bot === nickname ? replacement ?? bot : bot) });
            setDraft(null);
          }}>
            <Field label="昵称" hint="最多 12 个字符，仅在本局展示">
              <input value={draft} maxLength={12} onChange={event => setDraft(event.target.value)} />
            </Field>
            <Button onClick={() => setDraft(null)}>取消</Button>
            <Button type="submit" variant="primary" disabled={!draft.trim()}>确认</Button>
          </form>
        </Modal>
      )}
    </main>
  );
}
