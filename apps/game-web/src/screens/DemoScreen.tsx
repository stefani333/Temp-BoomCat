import { useCallback, useEffect, useState } from 'react';
import type { GameAction } from '@bombcat/game-core';
import { TableScreen } from './TableScreen';
import { ResultScreen } from './ResultScreen';
import { createPractice } from './practice';
import './demo.css';

export function DemoScreen({ onBack }: { onBack: () => void }) {
  const [round, setRound] = useState(0);
  return <Practice key={round} home={onBack} retry={() => setRound(n => n + 1)} />;
}

function Practice({ home, retry }: { home: () => void; retry: () => void }) {
  const [game] = useState(createPractice);
  const [view, setView] = useState(game.view);
  const [error, setError] = useState('');
  const [finished, setFinished] = useState(false);
  const finish = useCallback(() => setFinished(true), []);
  const apply = useCallback((action: GameAction) => {
    const result = game.apply(action);
    setError(result.ok ? '' : result.error || '操作失败');
    if (result.ok) setView(game.view());
    return result.ok;
  }, [game]);

  useEffect(() => {
    if (view.phase === 'finished') {
      const timer = window.setTimeout(finish, 6500);
      return () => window.clearTimeout(timer);
    }
    const step = game.bot();
    if (!step) return;
    const timer = window.setTimeout(() => apply(step.action), 1700);
    return () => window.clearTimeout(timer);
  }, [game, view, apply, finish]);

  if (finished && view.phase === 'finished') {
    return <ResultScreen view={view} onRestart={retry} onHome={home} />;
  }
  const playerId = 'p1';
  return <>
    <TableScreen view={view}
      meta={{ practice: true, dealOnMount: true, finishing: view.phase === 'finished',
        onIntroDone: finish, onLeave: home, leaveLabel: '退出练习' }}
      onPlay={(cardIds, extras) => apply({ type: 'PLAY_CARD', playerId, cardIds, ...extras })}
      onDraw={() => apply({ type: 'DRAW_CARD', playerId })}
      onCounter={useNope => apply({ type: 'RESPOND_COUNTER', playerId, useNope })}
      onFavorGive={cardId => apply({ type: 'CHOOSE_FAVOR_CARD', playerId, cardId })}
      onResolveBomb={useDefuse => apply({ type: 'RESOLVE_BOMB', playerId, useDefuse })}
      onInsertBomb={index => apply({ type: 'CHOOSE_BOMB_INSERT', playerId, index })}
      onAckFuture={() => apply({ type: 'ACK_SEE_FUTURE', playerId })}
    />
    {error && <div className="toast" role="alert">{error} <button onClick={retry}>重新练习</button></div>}
  </>;
}
