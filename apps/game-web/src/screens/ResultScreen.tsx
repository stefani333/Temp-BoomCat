import type { GameView } from '@bombcat/game-core';
import { resultRanks } from '../table/settlement';
import { Avatar, Button, Pill } from '../design/ui';

interface ResultScreenProps {
  view: GameView;
  roomCode?: string;
  multiplayer?: boolean;
  abandoned?: boolean;
  busy?: boolean;
  disconnected?: boolean;
  disqualified?: boolean;
  onRestart: () => void;
  onReturnRoom?: () => void;
  onLobby?: () => void;
  onHome: () => void;
}

/** G-04 本地结算 / G-08 多人结算。P-23：多人对局任何在座玩家都可发起再来一局。 */
export function ResultScreen({
  view,
  roomCode,
  multiplayer,
  abandoned,
  busy,
  disconnected,
  disqualified,
  onRestart,
  onReturnRoom,
  onLobby,
  onHome,
}: ResultScreenProps) {
  const winner = view.players.find(p => p.id === view.winnerPlayerId);
  const ranks = multiplayer && !abandoned ? resultRanks(view) : new Map<string, number>();
  const unranked = view.players.length + 1;
  const players = [...view.players].sort((a, b) => (ranks.get(a.id) ?? unranked) - (ranks.get(b.id) ?? unranked));
  const alive = view.players.filter(p => p.alive).length;
  const keyEvents = view.events.filter(event => ['elimination', 'finish', 'bomb', 'counter'].includes(event.kind));

  return (
    <div className={`bc-page bc-result-page${abandoned ? ' bc-result-page--abandoned' : ''}`} style={{ maxWidth: 760 }}>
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

      <section className="panel result-hero" role="status" aria-label="对局结算">
        {winner && !abandoned && <Avatar name={winner.name} seat={winner.seat} size="lg" />}
        <p className="result-hero__label">{abandoned ? '对局结果' : '获胜者'}</p>
        <h1>{abandoned ? '对局已中止' : winner?.name ?? '胜者信息暂不可用'}</h1>
        {disqualified && <p>胜者离线，本局不计胜利</p>}
        <p className="result-hero__meta">
          {abandoned
            ? '本局按对局中止处理，不记录胜利；房间已解散或本局结束。'
            : `存活人数 ${alive} · 参与人数 ${view.players.length}`}
        </p>
      </section>

      <section className="panel">
        <h3>玩家结果</h3>
        {multiplayer && !abandoned && ranks.size < players.length && (
          <p className="hint">部分名次暂不可用，未标名次的座位仅展示玩家状态。</p>
        )}
        <ul className={multiplayer ? "seat-list bc-results" : "seat-list"}>
          {players.map((player, index) => (
            <li
              key={player.id}
              style={multiplayer ? { animationDelay: index * 90 + 'ms' } : undefined}
              className={player.alive ? 'seat' : 'seat seat--out'}
            >
              <span className="seat__index">座位 {player.seat}</span>
              <Avatar name={player.name} seat={player.seat} size="sm" eliminated={!player.alive} />
              <span className="seat__name">
                {ranks.has(player.id) ? '第 ' + ranks.get(player.id) + ' 名 · ' : ''}{player.name}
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

      {multiplayer ? (
        <p className="bc-note" style={{ marginTop: 'var(--bc-space-3)' }}>
          任何在座玩家都可以发起再来一局；发起后全员回到本房间等待，重新准备后由房主开局。
        </p>
      ) : null}

      <div className="result-actions">
        <Button variant="primary" onClick={onRestart} loading={busy} disabled={busy || disconnected}>
          再来一局
        </Button>
        {onReturnRoom ? (
          <Button variant="accent" onClick={onReturnRoom} disabled={busy || disconnected}>
            返回房间
          </Button>
        ) : null}
        {onLobby ? (
          <Button variant="secondary" onClick={onLobby} disabled={busy || disconnected}>
            返回大厅
          </Button>
        ) : null}
        <Button variant="ghost" disabled={busy} onClick={onHome}>
          返回首页
        </Button>
      </div>
    </div>
  );
}
