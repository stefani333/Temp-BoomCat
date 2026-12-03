import type { GameView } from '@bombcat/game-core';
import { Avatar, Button, Pill } from '../design/ui';

interface RoomScreenProps {
  view: GameView;
  onJoinBot: () => void;
  onToggleReady: () => void;
  onStart: () => void;
  onBack: () => void;
}

/** G-02 单机等待：本地补齐模拟玩家并开始游戏。 */
export function RoomScreen({ view, onJoinBot, onToggleReady, onStart, onBack }: RoomScreenProps) {
  const full = view.players.length >= view.targetPlayerCount;
  const emptySeats = Math.max(0, view.targetPlayerCount - view.players.length);
  const percent = Math.round((view.players.length / view.targetPlayerCount) * 100);

  return (
    <div className="bc-page" style={{ maxWidth: 720 }}>
      <header className="topbar">
        <div>
          <p className="topbar__eyebrow">单机模式 · 本地对局</p>
          <h1 className="bc-title">等待开局</h1>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          返回首页
        </Button>
      </header>

      <section className="panel">
        <div className="bc-progress">
          <div className="bc-progress__meta">
            <span>
              目标 {view.targetPlayerCount} 人 · 当前 {view.players.length} 人
            </span>
            <span>{full ? '人数已满' : `还差 ${emptySeats} 人`}</span>
          </div>
          <div className="bc-progress__bar">
            <div className="bc-progress__fill" style={{ width: `${percent}%` }} />
          </div>
        </div>

        <ul className="seat-list" style={{ marginTop: 'var(--bc-space-4)' }}>
          {view.players.map(player => (
            <li key={player.id} className="seat">
              <span className="seat__index">{player.seat}</span>
              <Avatar name={player.name} seat={player.seat} size="sm" />
              <span className="seat__name">
                {player.name}
                {player.isHost ? <Pill tone="host">房主</Pill> : null}
                {player.isBot ? <Pill tone="wait">模拟</Pill> : null}
                {player.id === view.myPlayerId ? <Pill tone="me">我</Pill> : null}
              </span>
              <span className={player.ready ? 'seat__ready' : 'seat__wait'}>
                {player.ready ? '已准备' : '未准备'}
              </span>
            </li>
          ))}
          {Array.from({ length: emptySeats }).map((_, index) => (
            <li key={`empty-${index}`} className="seat seat--empty">
              <span className="seat__index">{view.players.length + index + 1}</span>
              <span className="seat__name">空位 · 等待加入模拟玩家</span>
              <Button size="tiny" variant="ghost" onClick={onJoinBot}>
                加入模拟玩家
              </Button>
            </li>
          ))}
        </ul>

        <div className="bc-room__actions" style={{ marginTop: 'var(--bc-space-4)' }}>
          <Button variant="ghost" onClick={onJoinBot} disabled={full}>
            加入模拟玩家
          </Button>
          <Button variant={view.myReady ? 'muted' : 'accent'} onClick={onToggleReady}>
            {view.myReady ? '取消准备' : '我准备'}
          </Button>
          <Button variant="primary" onClick={onStart} disabled={!view.canStart}>
            开始游戏
          </Button>
        </div>

        {view.startBlockReason ? (
          <div className="bc-blocked" style={{ marginTop: 'var(--bc-space-3)' }} role="status">
            <Pill tone="wait">待满足</Pill>
            <span>{view.startBlockReason}</span>
          </div>
        ) : (
          <p className="hint hint--ok" style={{ marginTop: 'var(--bc-space-3)' }}>
            条件已满足，可以开始游戏。开始后房间锁定。
          </p>
        )}
      </section>

      <section className="panel panel--muted">
        <h3>开局说明</h3>
        <ul className="plain-list">
          <li>每位玩家初始 5 张手牌，其中 1 张拆除（消火）。</li>
          <li>炸弹猫数量：2 人 2 张、3 人 2 张、4 人 3 张、5 人 4 张。</li>
          <li>2 人局拆除放回仅使用 2 张，3 至 5 人局全部放回。</li>
          <li>起始玩家自动确定：新开一局由房主先手，后续对局由上一局胜者先手，不可手动指定。</li>
          <li>单机对局进度保存在当前浏览器，可从首页「继续上局」恢复。</li>
        </ul>
      </section>
    </div>
  );
}
