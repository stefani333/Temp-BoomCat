import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Button, Modal, spriteStyle } from '../design/ui';
import { spriteIndexOf } from '../table/canvas/atlas';

export function BombStage({ title, deck, children }: { title: string; deck?: ReactNode; children: ReactNode }) {
  const [closed, setClosed] = useState(false);
  if (closed) return (
    <Button className="fuse-resume" variant="primary" onClick={() => setClosed(false)}>
      {deck ? '继续放回炸弹猫' : '继续处理炸弹猫'}
    </Button>
  );

  return (
    <Modal title={title} stage="fuse-stage" onClose={() => setClosed(true)}>
      <section className={deck ? 'fuse-scene fuse-night' : 'fuse-scene'}>
        <button type="button" className="fuse-close" aria-label="关闭" onClick={() => setClosed(true)} />
        <div className="fuse-layout">
          <div className="fuse-art">
            <h2>{deck ? '嘘，藏好它！' : '引线着了！'}</h2>
            {deck ? <small>上下拖动牌堆，选个埋伏点</small> : null}
            {deck ?? (
              <div className="fuse-bomb" aria-hidden="true" style={spriteStyle(spriteIndexOf('bomb') ?? 3)}>
                <span style={spriteStyle(spriteIndexOf('defuse') ?? 2)} />
              </div>
            )}
          </div>
          <div className="fuse-panel">{children}</div>
        </div>
      </section>
    </Modal>
  );
}

export function TouchPile({ count, disabled, select, children }: {
  count: number; disabled: boolean; select: (value: string) => void; children: ReactNode;
}) {
  const horizontal = useRef(false);
  function pick(event: PointerEvent<HTMLDivElement>) {
    if (disabled || !event.isPrimary) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const y = (event.clientY - rect.top) * 510 / rect.height;
    // Match the horizontal ticks and vertical deck in canvas/insertion.ts.
    if (event.type === 'pointerdown') {
      if (event.button !== 0 || y < 82) return;
      horizontal.current = y >= 365;
      event.currentTarget.setPointerCapture(event.pointerId);
    } else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const fraction = horizontal.current
      ? ((event.clientX - rect.left) * 470 / rect.width - 65) / 340
      : (y - 118) / 240;
    select(String(1 + Math.round(count * Math.max(0, Math.min(1, fraction)))));
  }

  return (
    <div className="fuse-pile" onPointerDown={pick} onPointerMove={pick}>
      {children}
      <svg className="fuse-thief" aria-hidden="true" viewBox="0 0 150 112" stroke="#120e21" strokeWidth="5" strokeLinejoin="round">
        <path fill="#716098" d="M15 86Q4 68 14 46L9 6L49 27Q72 18 96 26L129 4L127 48Q150 96 78 101Q33 104 15 86Z" />
        <path fill="#ffae88" stroke="none" d="M17 19L37 31L20 40ZM121 18L117 40L104 32Z" />
        <path fill="#231937" d="M13 43Q72 54 128 38L133 68Q70 81 11 71Z" />
        <path fill="#ffdb58" stroke="none" d="M25 50L62 61Q28 79 25 50M80 60L117 46Q116 77 80 60" />
        <path strokeLinecap="round" fill="none" d="M43 57v6m56-9v6M60 77q13 15 29-1M3 78l26-5m87 0 29 4" />
        <path fill="#b69dd7" d="M21 104Q14 78 37 84Q55 86 50 105ZM96 103Q91 78 113 82Q133 85 125 104Z" />
      </svg>
    </div>
  );
}
