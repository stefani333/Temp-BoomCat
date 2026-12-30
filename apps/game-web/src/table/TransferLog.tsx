import { useEffect, useRef, useState } from 'react';
import { cardDisplayName, type GameView } from '@bombcat/game-core';
import { Modal, spriteStyle } from '../design/ui';
import { planAnimations } from './animAdapter';
import { spriteIndexOf } from './canvas/atlas';

interface RecordItem {
  version: number;
  received: boolean;
  turn: number;
  who: string;
  label: string;
  sprite: number;
  reason: string;
}

// Never infer a hidden card from a public count. A record needs a confirmed
// transfer and precisely one card entering or leaving this viewer's hand.
export function transferRecord(prev: GameView, next: GameView): RecordItem | null {
  const events = planAnimations(prev, next).events;
  const give = events.find((event) => event.type === 'give');
  const me = next.myPlayerId;
  if (!give || (give.sourcePlayerId !== me && give.targetPlayerId !== me)) return null;
  const received = give.targetPlayerId === me;
  const who = next.players.find((p) => p.id === (received ? give.sourcePlayerId : give.targetPlayerId));
  const [after, before] = received ? [next, prev] : [prev, next];
  const delta = after.myHand.filter((card) => !before.myHand.some((old) => old.id === card.id));
  const card = delta[0];
  if (!who || !card || delta.length !== 1) return null;
  const count = events.find((event) => event.type === 'play')?.params.comboCount;
  const reason =
    prev.pending?.awaiting === 'favorGive'
      ? '恩惠'
      : prev.pending?.kind === 'comboThree' || count === 3
        ? '指定索取'
        : '随机拿牌';
  return {
    version: next.stateVersion,
    received,
    turn: prev.turnNumber,
    who: who.name,
    reason,
    label: cardDisplayName(card).split('（')[0]!,
    sprite: spriteIndexOf(card.cat ?? card.type) ?? 0,
  };
}

export function useTransferLog(view: GameView) {
  const previous = useRef(view);
  const [records, setRecords] = useState<RecordItem[]>([]);
  const prev = previous.current;
  const reset =
    prev.gameId !== view.gameId || prev.roomId !== view.roomId || prev.myPlayerId !== view.myPlayerId;
  useEffect(() => {
    previous.current = view;
    if (reset) {
      setRecords([]);
      return;
    }
    if (prev.stateVersion + 1 !== view.stateVersion) return;
    const entry = transferRecord(prev, view);
    if (entry) setRecords((old) => [entry, ...old.filter((row) => row.version !== entry.version)]);
  }, [view, reset, prev]);
  return reset ? [] : records;
}

export function TransferLog({ records, close, embedded }: { records: RecordItem[]; close: () => void; embedded?: boolean }) {
  const [tab, setTab] = useState(0);
  const [page, setPage] = useState(0);
  const lost = records.filter((row) => !row.received);
  const gained = records.filter((row) => row.received);
  const rows = tab === 0 ? lost : gained;
  const content = (
      <div className="table-tracker">
        <nav aria-label="记录分类">
          {['被拿走的 · ' + lost.length, '我拿到的 · ' + gained.length].map((label, i) => (
            <button
              key={i}
              aria-pressed={tab === i}
              onClick={() => {
                setTab(i);
                setPage(0);
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        <section>
          {!rows.length && (
            <div className="tracker-empty">
              <span className="guide-sprite" style={spriteStyle(tab ? 14 : 15)} />
              {tab ? '还没有收到其他玩家的牌' : '还没有牌被其他玩家拿走'}
            </div>
          )}
          {rows.slice(page * 3, page * 3 + 3).map((row) => (
            <article key={row.version}>
              <small>第 {row.turn} 回合</small>
              <div>
                <strong>{row.who}</strong>
                <p>{row.received ? '交给了你' : '拿走了你的'}</p>
              </div>
              <span className="guide-sprite" style={spriteStyle(row.sprite)} />
              <strong>{row.label} × 1</strong>
              <small>{row.reason}</small>
            </article>
          ))}
          <small>只记你这次进入牌桌后的收牌和失牌。</small>
        </section>
        <footer>
          {page > 0 && <button onClick={() => setPage(page - 1)}>上一页</button>}
          <button className="done" onClick={close}>
            返回
          </button>
          {(page + 1) * 3 < rows.length && <button onClick={() => setPage(page + 1)}>下一页</button>}
        </footer>
      </div>
  );
  return embedded ? content : <Modal title="谁拿了谁的牌" onClose={close} dismissOnBackdrop>{content}</Modal>;
}
