import type { GameView } from '@bombcat/game-core';
import { Avatar, Button, Pill } from '../design/ui';

interface ResultScreenProps {
  view: GameView;
  roomCode?: string;
  multiplayer?: boolean;
  isHost?: boolean;
  abandoned?: boolean;
  onRestart: () => void;
  onReturnRoom?: () => void;
  onLobby?: () => void;
  onHome: () => void;
}

/** G-04 本地结算 / G-08 多人结算。多人非房主不提供再来一局。 */
export function ResultScreen({
  view,
  roomCode,
  multiplayer,
  isHost,
  abandoned,
  onRestart,
  onReturnRoom,
  onLobby,
  onHome,
}: ResultScreenProps) {
  const winner = view.players.find(p => p.id === view.winnerPlayerId);
  const alive = view.players.filter(p => p.alive).length;
  const keyEvents = view.events.filter(event => ['elimination', 'finish', 'bomb', 'counter'].includes(event.kind));
  const canRestart = !multiplayer || Boolean(isHost);

  return (
    <div className="bc-page" style={{ maxWidth: 760 }}>
      <header className="topbar">
        <div>
          <p className="topbar__eyebrow">
            对局结束{roomCode ? ` · 房间 ${roomCode}` : ''}
            {multiplayer ? ' · 多人联机' : ' · 单机模式'}
          </p>
          <h1 className="bc-title">{abandoned ? '对局中止' : '本局结算'}</h1>
        </div>
        <Pill>第 {view.turnNumber} 回合</Pill>
      </header>

      <section className="panel result-hero">
        <p className="result-hero__label">{abandoned ? '对局结果' : '获胜者'}</p>
        <h1>{abandoned ? '对局已中止' : winner?.name ?? '无'}</h1>
        <p className="result-hero__meta">
          {abandoned
            ? '本局按对局中止处理，不记录胜利；房间已解散或本局结束。'
            : `存活人数 ${alive} · 参与人数 ${view.players.length}`}
        </p>
      </section>

      <section className="panel">
        <h3>玩家结果</h3>
        <ul className="seat-list">
          {view.players.map(player => (
            <li key={player.id} className={player.alive ? 'seat' : 'seat seat--out'}>
              <span className="seat__index">{player.seat}</span>
              <Avatar name={player.name} seat={player.seat} size="sm" eliminated={!player.alive} />
              <span className="seat__name">
                {player.name}
                {player.id === view.winnerPlayerId && !abandoned ? <Pill tone="host">获胜</Pill> : null}
                {player.isBot ? <Pill tone="wait">模拟</Pill> : null}
                {player.id === view.myPlayerId ? <Pill tone="me">我</Pill> : null}
              </span>
              <span className={player.alive ? 'seat__ready' : 'seat__wait'}>
                {player.alive ? '存活' : '已淘汰'}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel">
        <h3>关键事件</h3>
        <ul className="key-events">
          {keyEvents.map(event => (
            <li key={event.seq}>{event.message}</li>
          ))}
          {keyEvents.length === 0 ? <li>无关键事件记录</li> : null}
        </ul>
      </section>

      <section className="panel panel--muted">
        <h3>完整对局日志</h3>
        <div className="event-log event-log--full">
          {view.events.map(event => (
            <p key={event.seq} className={`event event--${event.kind}`}>
              <span>{String(event.seq).padStart(2, '0')}</span>
              {event.message}
            </p>
          ))}
        </div>
      </section>

      {!canRestart ? (
        <p className="bc-note" style={{ marginTop: 'var(--bc-space-3)' }}>
          只有房主可以发起再来一局；你也可以直接返回首页。
        </p>
      ) : null}

      <div className="result-actions">
        <Button variant="primary" onClick={onRestart} disabled={!canRestart}>
          再来一局
        </Button>
        {onReturnRoom ? (
          <Button variant="accent" onClick={onReturnRoom} disabled={!canRestart}>
            返回房间
          </Button>
        ) : null}
        {onLobby ? (
          <Button variant="secondary" onClick={onLobby}>
            返回大厅
          </Button>
        ) : null}
        <Button variant="ghost" onClick={onHome}>
          返回首页
        </Button>
      </div>
    </div>
  );
}
