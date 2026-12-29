import { useState } from 'react';
import { cardDisplayName, type Card } from '@bombcat/game-core';
import { Modal, spriteStyle } from '../design/ui';
import { spriteIndexOf } from '../table/canvas/atlas';
import './discardFan.css';

export function DiscardFan({ cards, close, take, busy }: {
  cards: readonly Card[];
  close: () => void;
  take?: (id: string) => void;
  busy: boolean;
}) {
  const [selected, setSelected] = useState<string>();
  const groups = new Map<string, { card: Card; count: number }>();
  for (const card of [...cards].reverse()) {
    const key = card.cat ?? card.type;
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { card, count: 1 });
  }
  const current = selected && groups.get(selected)?.card;

  return (
    <Modal stage="discard-scene" title={take ? '从弃牌堆选择一张牌' : '弃牌堆'} onClose={close}>
      <button className="choice-close" aria-label={take ? '取消' : '关闭'} onClick={close} />
      <div className="discard-focus">
        <h2>{take ? '挑一张带走' : '弃牌堆'} <small>{cards.length} 张</small></h2>
        {cards.length ? <>
          <div className="discard-spread">
            {[...groups].map(([key, { card, count }]) => {
              const face = <>
                <span style={spriteStyle(spriteIndexOf(card.cat ?? card.type) ?? 0)} />
                {cardDisplayName(card).split('（')[0]}
                <b aria-label={count + '张'}>{count}</b>
              </>;
              return take
                ? <button key={key} className="discard-face" disabled={busy}
                    aria-pressed={selected === key} onClick={() => setSelected(key)}>{face}</button>
                : <div key={key} className="discard-face">{face}</div>;
            })}
          </div>
          {take && <button className="choice-ack discard-take" disabled={busy || !current}
            onClick={() => current && take(current.id)}>{current ? '取回这张' : '点选一张牌'}</button>}
        </> : <p>还没有人弃牌</p>}
      </div>
    </Modal>
  );
}
