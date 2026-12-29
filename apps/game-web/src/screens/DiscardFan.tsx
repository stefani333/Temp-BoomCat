import { useRef, useState } from 'react';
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
  const rail = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(0);
  const pile = [...cards].reverse();
  const index = Math.min(position, pile.length - 1);
  const current = pile[index];
  function focusCard(i: number) {
    const node = rail.current?.children[i];
    node?.scrollIntoView({ block: 'nearest', inline: 'center',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }

  return (
    <Modal stage="discard-scene" title={take ? '从弃牌堆选择一张牌' : '弃牌堆'} onClose={close}>
      <button className="choice-close" aria-label={take ? '取消' : '关闭'} onClick={close} />
      <div className="discard-focus">
        <h2>{take ? '挑一张带走' : '弃牌堆'}</h2>
        {current ? <>
          <div className="discard-fan" ref={rail} onScroll={event => {
            const el = event.currentTarget;
            const step = el.firstElementChild?.getBoundingClientRect().width;
            if (step) setPosition(Math.max(0, Math.round(el.scrollLeft / step)));
          }}>
            {pile.map((card, i) => {
              const distance = Math.min(2, Math.max(-2, i - index));
              return <button key={card.id} aria-pressed={i === index} onClick={() => focusCard(i)}
                style={{ zIndex: 3 - Math.abs(distance) }}>
                <span className="discard-face" style={{ transform: `translateY(${Math.abs(distance)*9}%) rotate(${distance*9}deg) scale(${1-Math.abs(distance)*.09})` }}>
                  <span style={spriteStyle(spriteIndexOf(card.cat ?? card.type) ?? 0)} />
                  {cardDisplayName(card)}
                </span>
              </button>;
            })}
          </div>
          <div className="discard-turn">
            <button aria-label="查看较新的牌" disabled={!index} onClick={() => focusCard(index - 1)} />
            <button className="discard-index" aria-live="polite" disabled={!index} onClick={() => focusCard(0)}>
              {index === 0 ? '最新' : index === pile.length - 1 ? '最早' : '从牌顶数'}　{index + 1} / {pile.length}
              {index > 0 && <small>回到最新</small>}
            </button>
            <button aria-label="更早一张" disabled={index === pile.length - 1} onClick={() => focusCard(index + 1)} />
          </div>
          {take && <button className="choice-ack discard-take" disabled={busy} onClick={() => take(current.id)}>取回这张</button>}
        </> : <p>还没有人弃牌</p>}
      </div>
    </Modal>
  );
}
