import { validateNickname } from '@bombcat/room-core';
import { useState } from 'react';
import type { GameView } from '@bombcat/game-core';
import { Button, Field, Modal, Segmented } from '../design/ui';
import { SOLO_COUNTS, soloBots, type SoloCount, type SoloSetup } from '../soloSetup';
import { CatAvatar } from '../components/CatAvatar';
import './soloRoom.css';

interface RoomScreenProps {
  view: GameView;
  onConfigure?: (setup: SoloSetup) => void;
  onStart: (setup: SoloSetup) => void;
  onBack: (count: SoloCount) => void;
  hasSavedGame?: boolean;
}

function nextBots(names: string[], size: SoloCount, playerName: string) {
  const extra = soloBots(5, playerName).filter(bot => !names.includes(bot));
  return [...names, ...extra].slice(0, size - 1);
}

function initialSeats(view: GameView) {
  const count = SOLO_COUNTS.find(option => option.value === view.targetPlayerCount)?.value ?? 4;
  const name = view.players.find(p => p.id === view.myPlayerId)?.name || '我';
  const bots = view.players.filter(p => p.isBot).map(p => p.name);
  return {
    name,
    count,
    bots: nextBots(bots, count, name),
    first: view.players.find(p => p.id === view.startPlayerId)?.seat ?? 1,
    empty: [] as number[],
  };
}

export function RoomScreen({ view, onConfigure, onStart, onBack, hasSavedGame }: RoomScreenProps) {
  const [seats, setSeats] = useState(() => initialSeats(view));
  const [rules, setRules] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const { count, name, bots, empty } = seats;
  const occupied = bots.filter((_, i) => !empty.includes(i));
  const total = 1 + occupied.length;
  const canStart = total >= 2;
  const canFill = empty.length > 0 || bots.length < count - 1;

  function setup(next: typeof seats, play = false): SoloSetup {
    const nextOccupied = next.bots.filter((_, i) => !next.empty.includes(i));
    const firstBot = next.bots[next.first - 2];
    return {
      name: next.name,
      count: play ? (nextOccupied.length + 1) as SoloCount : next.count,
      bots: nextOccupied,
      startSeat: firstBot ? nextOccupied.indexOf(firstBot) + 2 : 1,
    };
  }

  function update(next: typeof seats) {
    setSeats(next);
    onConfigure?.(setup(next));
  }

  function resize(size: SoloCount, reset = false) {
    const names = reset ? [] : bots;
    update({
      name,
      count: size,
      bots: nextBots(names, size, name),
      first: seats.first <= size ? seats.first : 1,
      empty: [],
    });
  }

  function fillAll() {
    update({ ...seats, bots: nextBots(bots, count, name), empty: [] });
  }

  function resetConfig() {
    update({ name, count, bots: nextBots([], count, name), first: 1, empty: [] });
  }

  function requestStart() {
    if (!canStart) return;
    if (hasSavedGame) {
      setConfirmOverwrite(true);
      return;
    }
    onStart(setup(seats, true));
  }

  function confirmStart() {
    setConfirmOverwrite(false);
    onStart(setup(seats, true));
  }

  return (
    <main className="solo-room clay">
      <header>
        <h1>单机模式 <span>等待开局</span></h1>
        <Segmented options={SOLO_COUNTS} value={count} onChange={size => resize(size)} ariaLabel="本局人数" />
        <Button onClick={() => onBack(count)}>返回首页</Button>
      </header>
      <section className="seat-list" data-count={count} aria-label="玩家席位">
        <button type="button" className="seat solo-me" title="点击修改昵称"
          onClick={() => setDraft(name)} aria-label={`修改昵称，${name}`}>
          <span className="solo-avatar solo-avatar--me" />
          <span><strong>{name}</strong><small>玩家 · 已就绪</small></span>
        </button>
        {bots.map((bot, i) => {
          const vacant = empty.includes(i);
          return (
            vacant ? (
              <button key={i} type="button" className="seat vacant" aria-label={`添加电脑到第${i + 2}座`}
                onClick={() => update({ ...seats, empty: empty.filter(n => n !== i) })}>
                <span><strong>＋ 空位</strong><small>点击添加电脑</small></span>
              </button>
            ) : (
              <div key={i} className="seat solo-bot">
                <CatAvatar index={i} />
                <span><strong>电脑·{bot}</strong><small>AI · 已就绪</small></span>
                <button type="button" className="solo-minus" aria-label={`移除电脑·${bot}`}
                  onClick={() => update({ ...seats, empty: [...empty, i] })}>−</button>
              </div>
            )
          );
        })}
      </section>
      <section className="solo-summary">
        <div aria-live="polite">
          {canStart ? (
            <>
              <h2>{`${total}人局 · 炸弹猫 ${Math.max(2, total - 1)} 张`}</h2>
              <p>每人 5 张手牌（含 1 张拆除）</p>
              <p>{total === 2 ? '发牌后放入 2 张拆除' : '发牌后放入剩余拆除'}</p>
            </>
          ) : (
            <p className="solo-warn" role="status">至少需要 2 人，请添加电脑或一键补齐</p>
          )}
        </div>
        <Button className="solo-rules" onClick={() => setRules(true)}>查看完整规则</Button>
        <Button className="solo-start" variant="primary" disabled={!canStart} onClick={requestStart}>
          <svg width="22" height="24" viewBox="0 0 22 24" aria-hidden="true">
            <path d="M3 4Q3 1 6 3L19 11Q21 12 19 13L6 21Q3 23 3 20Z" fill="#fff8de" stroke="#924510" strokeWidth="2.5" />
          </svg>
          开始游戏
        </Button>
        <div className="solo-tools">
          <Button disabled={!canFill} onClick={fillAll}>一键补齐电脑</Button>
          <Button onClick={resetConfig}>重置配置</Button>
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
      {confirmOverwrite && (
        <Modal
          title="开始新局将覆盖当前自动存档，是否继续？"
          description="当前自动存档会被这局新游戏替换，旧进度无法恢复。"
          onClose={() => setConfirmOverwrite(false)}
        >
          <div className="modal__actions">
            <Button variant="muted" onClick={() => setConfirmOverwrite(false)}>取消</Button>
            <Button variant="primary" onClick={confirmStart}>覆盖并开始</Button>
          </div>
        </Modal>
      )}
      {draft !== null && (
        <Modal title="修改昵称" onClose={() => setDraft(null)}>
          <form className="lobby-editor" onSubmit={event => {
            event.preventDefault();
            const nickname = draft.trim();
            if (validateNickname(nickname)) return;
            const replacement = soloBots(5, nickname).find(bot => !bots.includes(bot));
            update({ ...seats, name: nickname, bots: bots.map(bot => bot === nickname ? replacement ?? bot : bot) });
            setDraft(null);
          }}>
            <Field label="昵称" hint="2–8个汉字或4–16个英文、数字，可含下划线；汉字计2，其余计1">
              <input value={draft} maxLength={16} onChange={event => setDraft(event.target.value)} />
            </Field>
            <Button onClick={() => setDraft(null)}>取消</Button>
            <Button type="submit" variant="primary" disabled={!!validateNickname(draft.trim())}>确认</Button>
          </form>
        </Modal>
      )}
    </main>
  );
}
