import { validateNickname } from '@bombcat/room-core';
/*
 * G-05 联机大厅与 G-06 等待房间的展示层。
 * 只负责渲染与交互回调，所有房间状态来自服务端 RoomView，不做本地乐观修改。
 */
import { useEffect, useState } from 'react';
import { Banner, Button, Field, Loading, Modal, OnlineDot, Pill, RoomCodeInput, Segmented } from './ui';
import { ROOM_CODE_PATTERN, inviteUrl } from '../router';
import { CatAvatar } from '../components/CatAvatar';
import type { RoomView } from '../multiplayer/types';
import './roomViews.css';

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

/** G-05 联机大厅：横屏双栏，创建与加入各自只有一个主按钮。 */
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
  const [nickOpen, setNickOpen] = useState(false);
  const [draftNickname, setDraftNickname] = useState(nickname);
  const displayNickname = nickname.trim() || '自动生成';

  useEffect(() => {
    if (codeInput.length === 6) setCodeError('');
  }, [codeInput]);

  const submitJoin = () => {
    if (busy || !connected) return;
    if (!ROOM_CODE_PATTERN.test(codeInput)) {
      setCodeError('请输入六位合法房间号');
      return;
    }
    setCodeError('');
    onJoin();
  };

  const openNickname = () => {
    setDraftNickname(nickname);
    setNickOpen(true);
  };

  return (
    <div className="bc-page clay mp-lobby" style={{ maxWidth: 900 }}>
      <header className="topbar mp-lobby__top">
        <div className="mp-lobby__heading">
          <p className="topbar__eyebrow">多人联机</p>
          <h2 className="bc-title">
            <span className="mp-lobby__title-prefix">多人联机 · </span>
            创建或加入房间
          </h2>
        </div>
        <div className="mp-lobby__top-actions">
          <button
            type="button"
            className="mp-lobby__nick-trigger"
            disabled={busy}
            onClick={openNickname}
            aria-label={`编辑昵称，${displayNickname}`}
          >
            <span className="mp-lobby__nick-label">昵称</span>
            <strong>{displayNickname}</strong>
            <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
              <path fill="currentColor" d="M2 18l1-5L15 1l4 4L7 17z"/>
            </svg>
          </button>
          <Button size="sm" variant="ghost" onClick={() => setRulesOpen(true)}>
            房间规则
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onBack}>
            返回首页
          </Button>
        </div>
      </header>

      <div className="mp-lobby__body">
        <div className="mp-lobby__alerts">
          {demo ? (
            <Banner tone="demo">演示模式：本页不会创建真实房间，也不会写入数据库。</Banner>
          ) : null}

          {connecting ? (
            <div className="panel" style={{ marginBottom: 'var(--bc-space-4)' }}>
              <Loading label="正在进入大厅" />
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

          {entryError && <Banner tone="error" role="alert">{entryError}</Banner>}
        </div>

        <div className="bc-lobby__grid">
          <section className="bc-lobby__card mp-lobby__create">
            <h2>
              <span className="bc-lobby__index">1</span>
              创建房间
            </h2>
            <p className="mp-lobby__note">开房后人数不可改</p>
            <div className="field" style={{ marginBottom: 0 }}>
              <span>房间人数</span>
              <Segmented
                options={COUNT_OPTIONS}
                value={target}
                onChange={onTarget}
                disabled={busy || !connected}
                ariaLabel="创建房间的房间人数"
              />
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

          <section className="bc-lobby__card bc-lobby__card--join mp-lobby__join">
            <h2>
              <span className="bc-lobby__index">2</span>
              加入房间
            </h2>
            <RoomCodeInput
              value={codeInput}
              onChange={onCode}
              disabled={busy || !connected}
              onEnter={submitJoin}
              error={codeError}
            />
            <Button
              variant="accent"
              block
              loading={busy && pendingEntry === 'join'}
              disabled={busy || !connected || !ROOM_CODE_PATTERN.test(codeInput)}
              onClick={submitJoin}
            >
              加入房间
            </Button>
          </section>
        </div>
      </div>

      {rulesOpen ? (
        <Modal title="房间规则" onClose={() => setRulesOpen(false)} sheet>
          <ul className="plain-list">
            <li>房间人数 2 至 5 人，创建后不可修改。</li>
            <li>人齐并且都准备好，房主就能开局。</li>
            <li>不能中途加入，等大家打完这局再来吧。</li>
            <li>开局前可以直接离开，开局后离开会发起解散投票。</li>
            <li>申请解散需手动发起，除申请者外全员同意才通过，投票时限 2 分钟。</li>
          </ul>
          <div className="modal__actions">
            <Button variant="primary" onClick={() => setRulesOpen(false)}>
              知道了
            </Button>
          </div>
        </Modal>
      ) : null}

      {nickOpen ? (
        <Modal title="编辑昵称" onClose={() => setNickOpen(false)}>
          <form
            className="lobby-editor"
            onSubmit={event => {
              event.preventDefault();
              if (draftNickname.trim() && validateNickname(draftNickname.trim())) return;
              onNickname(draftNickname.trim());
              setNickOpen(false);
            }}
          >
            <Field label="昵称" hint="2–8个汉字或4–16个英文、数字，可含下划线；汉字计2，其余计1">
              <input
                autoFocus
                value={draftNickname}
                aria-invalid={!!draftNickname.trim() && !!validateNickname(draftNickname.trim())}
                maxLength={16}
                placeholder="留空则自动生成"
                onChange={event => setDraftNickname(event.target.value)}
              />
            </Field>
            <Button variant="muted" onClick={() => setNickOpen(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={!!draftNickname.trim() && !!validateNickname(draftNickname.trim())}>
              确认
            </Button>
          </form>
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
  const [rulesOpen, setRulesOpen] = useState(false);

  const mine = room.members.find(member => member.playerId === me) ?? null;
  const isHost = room.ownerPlayerId === me;
  const full = room.members.length >= room.targetPlayerCount;
  const notReady = room.members.filter(member => !member.isReady);
  const canStart = isHost && full && notReady.length === 0 && room.status === 'waiting';
  const gameNo = room.lastGame ? room.lastGame.gameNo + 1 : 1;
  const invite = inviteUrl(room.roomCode);
  const percent = Math.round((room.members.length / room.targetPlayerCount) * 100);
  const closed = room.status === 'dissolved' || room.status === 'closed';
  const emptySeats = Math.max(0, room.targetPlayerCount - room.members.length);
  const progressText = `${room.members.length}/${room.targetPlayerCount}人 · ${full ? '人数已满' : `还差${emptySeats}人`}`;
  const statusText = !full
    ? '等待玩家加入'
    : notReady.length > 0
      ? '等待全员准备'
      : isHost
        ? '全员已准备，可以开始游戏'
        : '全员已准备，等待房主开始游戏';
  const statusTone = !full ? 'wait' : notReady.length > 0 ? 'wait' : 'ready';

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

  const hostAlone = isHost && room.members.length <= 1;

  return (
    <div className="bc-page clay mp-waiting" style={{ maxWidth: 880 }}>
      <header className="topbar mp-waiting__top">
        <div className="mp-waiting__heading">
          <p className="topbar__eyebrow">房间号 <strong>{room.roomCode}</strong></p>
          <h1 className="bc-title">
            {closed ? (room.status === 'dissolved' ? '房间已解散' : '房间已关闭') : `第 ${gameNo} 局 · 等待开局`}
          </h1>
        </div>
        <div className="mp-waiting__top-actions">
          <span className="mp-waiting__progress-text">{progressText}</span>
          <Button size="sm" variant="ghost" onClick={() => setRulesOpen(true)}>
            房间规则
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setLeaveOpen(true)} disabled={busy}>
            {closed ? '返回大厅' : '离开房间'}
          </Button>
        </div>
      </header>

      {demo ? <Banner tone="demo">{demoNote ?? '演示模式：本地模拟房间，不连接服务器。'}</Banner> : null}

      {!connected && !demo ? (
        <Banner tone="error">掉线了，正在尝试重新连接…</Banner>
      ) : null}

      {closed ? (
        <section className="panel mp-waiting__closed" style={{ marginTop: 'var(--bc-space-3)' }}>
          <Banner tone="warn">
            {room.status === 'dissolved'
              ? '大家同意解散，房间已关闭。'
              : '房间已到达保留期限并关闭。'}
          </Banner>
          <div className="result-actions">
            <Button variant="primary" onClick={onLeave}>
              返回大厅
            </Button>
          </div>
        </section>
      ) : (
        <div className="mp-waiting__body">
          <section className="panel mp-waiting__info" style={{ marginTop: 'var(--bc-space-3)' }}>
            <h3>邀请好友</h3>
            <div className="bc-invite">
              <Button size="sm" disabled={copying} onClick={() => void copy(room.roomCode, '房间号')}>
                复制房间号
              </Button>
              <Button size="sm" disabled={copying} onClick={() => void copy(invite, '邀请链接')}>
                复制邀请链接
              </Button>
            </div>
            <p role="status" className="hint">{copyMessage || '好友可以通过房间号或链接加入'}</p>
            {copyMessage.startsWith('复制失败') && <input className="mp-invite-fallback" readOnly
              aria-label="手动复制" value={copyMessage.includes('邀请链接') ? invite : room.roomCode}
              onFocus={event => event.target.select()} />}
            <div className="bc-progress" aria-hidden="true">
              <div className="bc-progress__bar">
                <div className="bc-progress__fill" style={{ width: `${percent}%` }} />
              </div>
            </div>
          </section>

          <section className="panel mp-waiting__seats">
            <div className="bc-hand__head" style={{ marginBottom: 'var(--bc-space-3)' }}>
              <h3 style={{ margin: 0 }}>玩家座位</h3>
            </div>
            <div
              className="bc-seat-grid"
              data-count={room.targetPlayerCount}
              aria-live="polite"
              aria-relevant="all"
            >
              {Array.from({ length: room.targetPlayerCount }, (_, index) => {
                const seat = index + 1;
                const member = room.members.find(player => player.seat === seat);
                if (!member) return (
                  <article key={`empty-${seat}`} className="bc-seat-card bc-seat-card--empty">
                    <span>座位 {seat}</span>
                    <strong>等待加入</strong>
                  </article>
                );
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
                      <span className="mp-seat-avatar">
                        <CatAvatar index={member.seat - 1} />
                        <OnlineDot online={member.online} />
                      </span>
                      <div className="bc-seat-card__name">
                        <strong>{member.nickname}</strong>
                        <span>{[member.isHost && '房主', member.playerId === me && '我'].filter(Boolean).join(' · ') || `座位 ${member.seat}`}</span>
                      </div>
                    </div>
                    <div className="bc-seat-card__tags">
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
                        移出
                      </Button>
                    ) : null}
                  </article>
                );
              })}
            </div>

          </section>

          {room.lastGame ? (
            <section className="panel panel--muted mp-waiting__last">
              <h3>上一局结果</h3>
              <p className="hint">
                第 {room.lastGame.gameNo} 局 ·{' '}
                {room.lastGame.outcome === 'abandoned'
                  ? '对局中止'
                  : `获胜者 ${room.members.find(member => member.playerId === room.lastGame?.winnerPlayerId)?.nickname ?? '已离开的玩家'}`}
              </p>
            </section>
          ) : null}

          <section className="panel mp-waiting__actions">
            <p className="mp-waiting__status" role="status" data-tone={statusTone}>
              {statusText}
            </p>
            <div className="bc-room__actions" style={{ marginTop: 'var(--bc-space-3)' }}>
              <Button
                variant={mine?.isReady ? 'muted' : 'primary'}
                disabled={!mine || busy || !connected}
                onClick={onToggleReady}
              >
                {mine?.isReady ? '取消准备' : '准备'}
              </Button>
              {isHost ? (
                <Button
                  variant={canStart ? 'primary' : 'accent'}
                  disabled={!canStart || busy || !connected}
                  onClick={onStart}
                >
                  开始游戏
                </Button>
              ) : null}
            </div>
          </section>
        </div>
      )}

      {rulesOpen ? (
        <Modal title="房间规则" onClose={() => setRulesOpen(false)} sheet>
          <ul className="plain-list">
            <li>人齐后，房主和好友都要点准备。</li>
            <li>对局开始后房间锁定，禁止新玩家加入。</li>
            <li>开局前可以直接离开；房主离开会移交给下一位玩家，最后一人离开会解散房间。</li>
          </ul>
          <div className="modal__actions">
            <Button variant="primary" onClick={() => setRulesOpen(false)}>
              知道了
            </Button>
          </div>
        </Modal>
      ) : null}

      {leaveOpen ? (
        <Modal
          title={hostAlone ? '解散房间？' : isHost ? '离开房间并移交房主？' : '离开房间'}
          onClose={() => setLeaveOpen(false)}
          narrow
          description={
            closed
              ? '房间已结束，离开后可返回大厅创建或加入其他房间。'
              : hostAlone
                ? '你是最后一名玩家，离开后房间会立即解散。'
                : isHost
                  ? '你是房主，离开后房主会自动移交给下一位玩家，房间继续等待。'
                  : '还没开局，离开后其他人可以坐你的位置。'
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
          description={`将 ${removeTarget.nickname} 移出房间？对方仍然可以重新加入。`}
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
