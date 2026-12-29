import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TurnClock } from '../multiplayer/types';

interface Props {
  remote?: TurnClock;
  offset: number;
  paused: boolean;
  remind?: boolean;
  onExpire?: () => void;
}

// 按 gameId、turnNumber 挂载。同回合的重绘和普通出牌不能补充时间。
export function TurnTimer({ remote, offset, paused, remind, onExpire }: Props) {
  const left = useRef(30_000);
  const [ms, setMs] = useState(30_000);
  const expire = useRef(onExpire);
  useLayoutEffect(() => { expire.current = onExpire; });

  useLayoutEffect(() => {
    if (remote?.deadlineAt === null) {
      setMs(remote.remainingMs);
      return;
    }
    if (paused) return;
    const deadline = remote ? remote.deadlineAt - offset : Date.now() + left.current;
    let timer: number;
    function tick() {
      const remaining = Math.max(0, Math.min(30_000, deadline - Date.now()));
      setMs(remaining);
      if (remaining > 0) timer = window.setTimeout(tick, Math.min(200, remaining));
      else if (!remote) expire.current?.();
    }
    tick();
    return () => {
      window.clearTimeout(timer);
      left.current = Math.max(0, deadline - Date.now());
    };
  }, [remote, offset, paused]);

  const seconds = Math.ceil(ms / 1000);
  return (
    <div className="turn-timer" role="timer" aria-label="回合剩余时间" data-urgent={seconds <= 5 && !paused}>
      <span><i style={{ width: ms / 300 + '%' }} /></span>
      {paused ? '暂停' : seconds + '秒'}
      {remind && !paused && createPortal(
        <div className="turn-reminder" data-urgent={seconds <= 5}>你的回合 · {seconds}秒</div>,
        document.body,
      )}
    </div>
  );
}
