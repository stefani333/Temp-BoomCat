import { useState } from 'react';
import type { GameView } from '@bombcat/game-core';
import { resultRanks } from '../table/settlement';
import { Avatar, Button, Pill, Segmented } from '../design/ui';

const panels = ['玩家结果', '关键回合', '对局回顾'].map((label, value) => ({ label, value }));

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
  const [panel, setPanel] = useState(0);
  const winner = view.players.find(p => p.id === view.winnerPlayerId);
  const ranks = multiplayer && !abandoned ? resultRanks(view) : new Map<string, number>();
  const unranked = view.players.length + 1;
  const players = [...view.players].sort((a, b) => (ranks.get(a.id) ?? unranked) - (ranks.get(b.id) ?? unranked));
  const alive = view.players.filter(p => p.alive).length;
  const keyEvents = view.events.filter(event => ['elimination', 'finish', 'bomb', 'counter'].includes(event.kind));

  return (
    <div className={`bc-page clay bc-result-page${abandoned ? ' bc-result-page--abandoned' : ''}`} style={{ maxWidth: 760 }}>
      <header className="topbar">
        <div>
          <p className="topbar__eyebrow">
            对局结束{roomCode ? ` · 房间 ${roomCode}` : ''}
            {multiplayer ? ' · 多人联机' : ' · 单机模式'}
          </p>
          <h1 className="bc-title">{abandoned ? '对局中止' : '本局战绩'}</h1>
        </div>
        <Pill>第 {view.turnNumber} 回合</Pill>
      </header>

      <section className="panel result-hero" role="status" aria-label="对局结算"
        data-compact={disqualified || (winner?.name.length ?? 0) > 12}>
        {winner && !abandoned && <Avatar name={winner.name} seat={winner.seat} size="lg" />}
        <p className="result-hero__label">{abandoned ? '对局结果' : '获胜者'}</p>
        <h1>{abandoned ? '对局已中止' : winner?.name ?? '胜者信息暂不可用'}</h1>
        {disqualified && <p>胜者离线，本局不计胜利</p>}
        <p className="result-hero__meta">
          {abandoned
            ? '这局提前结束，不计胜负。'
            : `存活人数 ${alive} · 参与人数 ${view.players.length}`}
        </p>
      </section>

      <Segmented ariaLabel="结算详情" options={panels} value={panel} onChange={setPanel} />
      <section className="panel" data-selected={panel === 0}>
        <h3>玩家结果</h3>
        {multiplayer && !abandoned && ranks.size < players.length && (
          <p className="hint">有些玩家的名次还没确定。</p>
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
                {player.isBot ? <Pill tone="wait">电脑</Pill> : null}
                {player.id === view.myPlayerId && (multiplayer || player.name !== '我') ? <Pill tone="me">我</Pill> : null}
              </span>
              <span className={player.alive ? 'seat__ready' : 'seat__wait'}>
                {player.alive ? '存活' : '已淘汰'}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel" data-selected={panel === 1}>
        <h3>关键回合</h3>
        <ul className="key-events">
          {keyEvents.map(event => (
            <li key={event.seq}>{event.message}</li>
          ))}
          {keyEvents.length === 0 ? <li>这局还没有精彩瞬间</li> : null}
        </ul>
      </section>

      <section className="panel panel--muted" data-selected={panel === 2}>
        <h3>对局回顾</h3>
        <div className="event-log event-log--full">
          {view.events.filter(event => event.kind !== 'room' && event.kind !== 'game').map(event => (
            <p key={event.seq} className={`event event--${event.kind}`}>
              {event.message}
            </p>
          ))}
        </div>
      </section>

      {multiplayer ? (
        <p className="bc-note" style={{ marginTop: 'var(--bc-space-3)' }}>
          谁都可以点「再来一局」。大家回到房间重新准备，房主就能开局。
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
