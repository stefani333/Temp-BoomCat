import type { ReactNode } from 'react';
import { Modal } from '../design/ui';
import { GameIcon } from '../game-ui/icons';

/** Shared shell keeps table menus distinct from mandatory game decisions. */
export function MenuDialog({ title, close, children, drawer = false }: {
  title: string; close: () => void; children: ReactNode; drawer?: boolean;
}) {
  return <Modal title={title} onClose={close} dismissOnBackdrop>
    <div className={`menu-shell${drawer ? ' menu-shell--drawer' : ''}`}>
      <header className="menu-heading"><div><small>BOMB CAT</small><h2>{title}</h2></div>
        <button className="menu-close" aria-label={`关闭${title}`} onClick={close}><GameIcon name="close" /></button>
      </header>
      {children}
    </div>
  </Modal>;
}
