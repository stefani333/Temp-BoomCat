/*
 * G-05 联机大厅与 G-06 等待房间的展示层。
 * 只负责渲染与交互回调，所有房间状态来自服务端 RoomView，不做本地乐观修改。
 */
import { useEffect, useState } from 'react';
import { Avatar, Banner, Button, EmptyState, Loading, Modal, OnlineDot, Pill, RoomCodeInput, Segmented } from './ui';
import type { RoomView } from '../multiplayer/types';

type PlayerCount = 2 | 3 | 4 | 5;

const COUNT_OPTIONS: Array<{ value: PlayerCount; label: string }> = [
  { value: 2, label: '2 人' },
  { value: 3, label: '3 人' },
  { value: 4, label: '4 人' },
  { value: 5, label: '5 人' },
];

export interface LobbyViewProps {
  entryError?: string;
  pendingEntry?: 'create' | 'join';
  nickname: string;
  codeInput: string;
  target: PlayerCount;
  busy: boolean;
  connected: boolean;
  connecting: boolean;
  error: string;
  onNickname: (value: string) => void;
  onCode: (value: string) => void;
  onTarget: (value: PlayerCount) => void;
  onCreate: () => void;
  onJoin: () => void;
  onRetry: () => void;
  onBack: () => void;
  demo?: boolean;
}

/** G-05 联机大厅：创建与加入是两个等权主操作，各自只有一个主按钮。 */
export function LobbyView({
  entryError,
  pendingEntry,
  nickname,
  codeInput,
  target,
  busy,
  connected,
  connecting,
  error,
  onNickname,
  onCode,
  onTarget,
  onCreate,
  onJoin,
  onRetry,
  onBack,
  demo,
}: LobbyViewProps) {
  const [codeError, setCodeError] = useState('');
  const [rulesOpen, setRulesOpen] = useState(false);

  useEffect(() => {
    if (codeInput.length === 0) setCodeError('');
    else if (codeInput.length < 6) setCodeError('房间号为 6 位，继续输入或粘贴完整房间号');
    else setCodeError('');
  }, [codeInput]);

  const submitJoin = () => {
    if (codeInput.length !== 6) {
      setCodeError('请输入六位房间号');
      return;
    }
    setCodeError('');
    onJoin();
  };

  return (
    <div className="bc-page" style={{ maxWidth: 900 }}>
      <header className="topbar">
        <div>
          <p className="topbar__eyebrow">多人联机</p>
          <h2 className="bc-title">创建或加入房间</h2>
          <p className="bc-subtitle">无需注册，昵称仅在本局展示。</p>
        </div>
        <Button variant="ghost" size="sm" disabled={busy} onClick={onBack}>
          返回首页
        </Button>
      </header>

      {demo ? (
        <Banner tone="demo">演示模式：本页不会创建真实房间，也不会写入数据库。</Banner>
      ) : null}

      {connecting ? (
        <div className="panel" style={{ marginBottom: 'var(--bc-space-4)' }}>
          <Loading label="正在连接联机服务并校验游客会话" />
        </div>
      ) : null}

      {error ? (
        <div style={{ marginBottom: 'var(--bc-space-4)' }}>
          <Banner
            tone="error"
            role="alert"
            actions={
              <>
                <Button size="sm" variant="ghost" onClick={onRetry}>
                  重新连接
                </Button>
                <Button size="sm" variant="muted" onClick={onBack}>
                  返回首页
                </Button>
              </>
            }
          >
            {error}
          </Banner>
        </div>
      ) : null}

      <section className="panel" style={{ marginBottom: 'var(--bc-space-4)' }}>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>昵称（仅本局展示）</span>
          <input
            disabled={busy}
            value={nickname}
            maxLength={24}
            placeholder="留空则自动生成"
            onChange={event => onNickname(event.target.value)}
          />
          <span className="hint">1 至 24 个字符；加入房间后不可修改。</span>
        </label>
      </section>

      {entryError && <Banner tone="error" role="alert">{entryError}</Banner>}
      <div className="bc-lobby__grid">
        <section className="bc-lobby__card">
          <h2>
            <span className="bc-lobby__index">1</span>
            创建房间
          </h2>
          <p className="bc-subtitle">设置目标人数，创建后不可修改。</p>
          <div className="field" style={{ marginBottom: 0 }}>
            <span>目标人数</span>
            <Segmented
              options={COUNT_OPTIONS}
              value={target}
              onChange={onTarget}
              disabled={busy || !connected}
              ariaLabel="创建房间的目标人数"
            />
            <span className="hint">达到目标人数且全员准备后才能开始游戏。</span>
          </div>
          <Button
            variant="primary"
            block
            loading={busy && pendingEntry === 'create'}
            disabled={busy || !connected}
            onClick={onCreate}
          >
            创建房间
          </Button>
          {!connected && !connecting ? <p className="hint hint--warn">连接断开，暂时无法创建房间。</p> : null}
        </section>

        <section className="bc-lobby__card bc-lobby__card--join">
          <h2>
            <span className="bc-lobby__index">2</span>
            加入房间
          </h2>
          <p className="bc-subtitle">输入好友发来的六位房间号，或直接打开邀请链接。</p>
          <RoomCodeInput
            value={codeInput}
            onChange={onCode}
            disabled={busy || !connected}
            onEnter={submitJoin}
            error={codeError}
          />
          <Button variant="accent" block loading={busy && pendingEntry === 'join'} disabled={busy || !connected} onClick={submitJoin}>
            加入房间
          </Button>
        </section>
      </div>

      <section className="panel" style={{ marginTop: 'var(--bc-space-4)' }}>
        <h3>邀请与开局说明</h3>
        <ul className="plain-list">
          <li>创建成功后进入等待房间，把房间号或邀请链接发给好友即可加入。</li>
          <li>房间人数 2 至 5 人；对局进行中禁止新玩家加入。</li>
          <li>对局中主动离开会进入解散投票流程；等待状态离开直接释放座位。</li>
        </ul>
        <div className="bc-btn-row" style={{ marginTop: 12 }}>
          <Button size="sm" variant="ghost" onClick={() => setRulesOpen(true)}>
            查看房间规则
          </Button>
        </div>
      </section>

      {rulesOpen ? (
        <Modal title="房间规则" onClose={() => setRulesOpen(false)} sheet>
          <ul className="plain-list">
            <li>目标人数 2 至 5 人，创建后不可修改。</li>
            <li>必须达到目标人数且所有在座玩家准备后，房主才能开始。</li>
            <li>对局中禁止新玩家加入；对局结束回到等待状态后允许加入。</li>
            <li>等待状态退出直接释放座位；对局中退出进入解散投票。</li>
            <li>申请解散需手动发起，除申请者外全员同意才通过，投票时限 2 分钟。</li>
          </ul>
          <div className="modal__actions">
            <Button variant="primary" onClick={() => setRulesOpen(false)}>
              知道了
            </Button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

export interface WaitingRoomViewProps {
  room: RoomView;
  me: string;
  busy: boolean;
  connected: boolean;
  onToggleReady: () => void;
  onStart: () => void;
  onRemove: (playerId: string) => void;
  onLeave: () => void;
  demo?: boolean;
  demoNote?: string;
}

/** G-06 等待房间：座位、准备、邀请与房主操作。 */
export function WaitingRoomView({
  room,
  me,
  busy,
  connected,
  onToggleReady,
  onStart,
  onRemove,
  onLeave,
  demo,
  demoNote,
}: WaitingRoomViewProps) {
  const [copyMessage, setCopyMessage] = useState('');
  const [copying, setCopying] = useState(false);
  useEffect(() => {
    if (!copyMessage) return;
    const timer = window.setTimeout(() => setCopyMessage(''), 4000);
    return () => window.clearTimeout(timer);
  }, [copyMessage]);
  const [removeTarget, setRemoveTarget] = useState<{ playerId: string; nickname: string } | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);

  const mine = room.members.find(member => member.playerId === me) ?? null;
  const isHost = room.ownerPlayerId === me;
  const full = room.members.length >= room.targetPlayerCount;
  const notReady = room.members.filter(member => !member.isReady);
  const canStart = isHost && full && notReady.length === 0 && room.status === 'waiting';
  const gameNo = room.lastGame ? room.lastGame.gameNo + 1 : 1;
  const invite = `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, '')}/room/${room.roomCode}`;
  const percent = Math.round((room.members.length / room.targetPlayerCount) * 100);
  const closed = room.status === 'dissolved' || room.status === 'closed';
  const emptySeats = Math.max(0, room.targetPlayerCount - room.members.length);

  const copy = async (value: string, label: string) => {
    setCopying(true);
    setCopyMessage('');
    try {
      await navigator.clipboard.writeText(value);
      setCopyMessage(label + '已复制');
    } catch {
      setCopyMessage('复制失败，请手动选择' + label + '并复制');
    } finally {
      setCopying(false);
    }
  };

  const blockReason = !full
    ? `还差 ${room.targetPlayerCount - room.members.length} 人，达到目标人数后才能开始。`
    : notReady.length > 0
      ? `等待 ${notReady.map(member => member.nickname).join('、')} 准备。`
      : !isHost
        ? '等待房主开始游戏。'
        : '';

  return (
    <div className="bc-page" style={{ maxWidth: 880 }}>
      <header className="topbar">
        <div>
          <p className="topbar__eyebrow">房间号 {room.roomCode} · 第 {gameNo} 局</p>
          <h1 className="bc-title">
            {closed ? (room.status === 'dissolved' ? '房间已解散' : '房间已关闭') : '等待开局'}
          </h1>
          <div className="bc-room__status">
            {mine ? <Pill tone="me">座位 {mine.seat}</Pill> : null}
            {isHost ? <Pill tone="host">房主</Pill> : <Pill tone="wait">玩家</Pill>}
            <Pill tone="wait">{room.members.length} / {room.targetPlayerCount} 人</Pill>
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setLeaveOpen(true)} disabled={busy}>
          {closed ? '返回大厅' : '离开房间'}
        </Button>
      </header>

      {demo ? <Banner tone="demo">{demoNote ?? '演示模式：本地模拟房间，不连接服务器。'}</Banner> : null}

      {!connected && !demo ? (
        <Banner tone="error">与联机服务的连接已断开，正在自动重连；重连前操作不可用。</Banner>
      ) : null}

      {closed ? (
        <section className="panel" style={{ marginTop: 'var(--bc-space-3)' }}>
          <Banner tone="warn">
            {room.status === 'dissolved'
              ? '本局已通过解散投票结束，房间进入归档状态。'
              : '房间已到达保留期限并关闭。'}
          </Banner>
          <div className="result-actions">
            <Button variant="primary" onClick={onLeave}>
              返回大厅
            </Button>
          </div>
        </section>
      ) : (
        <>
          <section className="panel" style={{ marginTop: 'var(--bc-space-3)' }}>
            <div className="bc-progress">
              <div className="bc-progress__meta">
                <span>
                  目标 {room.targetPlayerCount} 人 · 当前 {room.members.length} 人
                </span>
                <span>{full ? '人数已满' : `还差 ${emptySeats} 人`}</span>
              </div>
              <div className="bc-progress__bar">
                <div className="bc-progress__fill" style={{ width: `${percent}%` }} />
              </div>
            </div>

            <div className="bc-invite" style={{ marginTop: 'var(--bc-space-3)' }}>
              <span className="bc-invite__url">{invite}</span>
              <Button size="sm" disabled={copying} onClick={() => void copy(room.roomCode, '房间号')}>
                复制房间号
              </Button>
              <Button size="sm" disabled={copying} onClick={() => void copy(invite, '邀请链接')}>
                复制邀请链接
              </Button>
            </div>
            <p role="status" className="hint">{copyMessage}</p>
          </section>

          <section className="panel">
            <div className="bc-hand__head" style={{ marginBottom: 'var(--bc-space-3)' }}>
              <h3 style={{ margin: 0 }}>玩家座位</h3>
              <span className="bc-note">座位顺序与加入顺序一致</span>
            </div>
            <div className="bc-seat-grid" aria-live="polite" aria-relevant="all">
              {room.members.map(member => {
                const removable = isHost && member.playerId !== me;
                return (
                  <article
                    key={member.playerId}
                    className={[
                      'bc-seat-card',
                      member.playerId === me ? 'bc-seat-card--me' : '',
                      member.online ? '' : 'bc-seat-card--offline',
                      member.eliminated ? 'bc-seat-card--out' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    <div className="bc-seat-card__top">
                      <Avatar
                        name={member.nickname}
                        seat={member.seat}
                        eliminated={member.eliminated}
                      />
                      <div className="bc-seat-card__name">
                        <strong>{member.nickname}</strong>
                        <span>座位 {member.seat}</span>
                      </div>
                      <OnlineDot online={member.online} />
                    </div>
                    <div className="bc-seat-card__tags">
                      {member.isHost ? <Pill tone="host">房主</Pill> : null}
                      {member.playerId === me ? <Pill tone="me">我</Pill> : null}
                      {member.eliminated ? <Pill tone="out">已淘汰</Pill> : null}
                      {!member.online ? (
                        <Pill tone="offline">离线</Pill>
                      ) : member.isReady ? (
                        <Pill tone="ready">已准备</Pill>
                      ) : (
                        <Pill tone="wait">未准备</Pill>
                      )}
                    </div>
                    {removable ? (
                      <Button
                        size="tiny"
                        disabled={busy || !connected}
                        variant="ghost"
                        onClick={() => setRemoveTarget({ playerId: member.playerId, nickname: member.nickname })}
                      >
                        移出房间
                      </Button>
                    ) : null}
                  </article>
                );
              })}
              {Array.from({ length: emptySeats }).map((_, index) => (
                <article key={`empty-${index}`} className="bc-seat-card bc-seat-card--empty">
                  <span>座位 {room.members.length + index + 1}</span>
                  <strong>等待加入</strong>
                </article>
              ))}
            </div>

            {room.members.length <= 1 ? (
              <div style={{ marginTop: 'var(--bc-space-3)' }}>
                <EmptyState
                  title="还没有其他玩家"
                  description="把邀请链接发给好友，或等待好友输入房间号加入。"
                />
              </div>
            ) : null}
          </section>

          {room.lastGame ? (
            <section className="panel panel--muted">
              <h3>上一局结果</h3>
              <p className="hint">
                第 {room.lastGame.gameNo} 局 ·{' '}
                {room.lastGame.outcome === 'abandoned'
                  ? '对局中止'
                  : `获胜者 ${room.members.find(member => member.playerId === room.lastGame?.winnerPlayerId)?.nickname ?? '已离开的玩家'}`}
              </p>
            </section>
          ) : null}

          <section className="panel">
            {blockReason ? (
              <div className="bc-blocked" role="status">
                <Pill tone="wait">待满足</Pill>
                <span>{blockReason}</span>
              </div>
            ) : (
              <Banner tone="default">条件已满足，等待房主开始游戏。</Banner>
            )}

            <div className="bc-room__actions" style={{ marginTop: 'var(--bc-space-3)' }}>
              <Button
                variant={mine?.isReady ? 'muted' : 'primary'}
                disabled={!mine || busy || !connected}
                onClick={onToggleReady}
              >
                {mine?.isReady ? '取消准备' : '准备'}
              </Button>
              {isHost ? (
                <Button variant="accent" disabled={!canStart || busy || !connected} onClick={onStart}>
                  开始游戏
                </Button>
              ) : null}
            </div>

            <ul className="plain-list" style={{ marginTop: 'var(--bc-space-3)' }}>
              <li>房主也可以准备；必须达到目标人数且全员准备后才能开始。</li>
              <li>对局开始后房间锁定，禁止新玩家加入。</li>
              <li>等待状态离开直接释放座位，不触发解散投票。</li>
            </ul>
          </section>
        </>
      )}

      {leaveOpen ? (
        <Modal
          title="离开房间"
          onClose={() => setLeaveOpen(false)}
          narrow
          description={
            closed
              ? '房间已结束，离开后可返回大厅创建或加入其他房间。'
              : '当前处于等待状态，离开会直接释放座位，不会发起解散投票。'
          }
        >
          <div className="modal__actions">
            <Button
              variant="danger"
              onClick={() => {
                setLeaveOpen(false);
                onLeave();
              }}
            >
              确认离开
            </Button>
            <Button variant="muted" onClick={() => setLeaveOpen(false)}>
              取消
            </Button>
          </div>
        </Modal>
      ) : null}

      {removeTarget ? (
        <Modal
          title="移出玩家"
          onClose={() => setRemoveTarget(null)}
          narrow
          description={`将 ${removeTarget.nickname} 移出房间？被移出的玩家会立即退出，座位与人数同步释放；该玩家可以重新加入。`}
        >
          <div className="modal__actions">
            <Button
              variant="danger"
              onClick={() => {
                onRemove(removeTarget.playerId);
                setRemoveTarget(null);
              }}
            >
              确认移出
            </Button>
            <Button variant="muted" onClick={() => setRemoveTarget(null)}>
              取消
            </Button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
