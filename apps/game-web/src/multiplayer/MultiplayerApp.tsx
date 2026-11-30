import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { TableScreen, type PlayExtras } from '../screens/TableScreen';
import { ResultScreen } from '../screens/ResultScreen';
import {
  MultiplayerApiError,
  clearSession,
  ensureGuest,
  joinCodeFromPath,
  loadNickname,
  loadSession,
  saveNickname,
  saveSession,
} from './api';
import type {
  GameEndedPayload,
  GuestSession,
  MultiplayerGameView,
  RoomView,
  SocketAck,
} from './types';

interface MultiplayerAppProps {
  onExit: () => void;
}

type ConnectionState = 'boot' | 'connecting' | 'ready' | 'error';

function newRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `mp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function initialCode(): string {
  const fromQuery = new URLSearchParams(window.location.search).get('room');
  return (fromQuery ?? joinCodeFromPath() ?? '').trim().toUpperCase();
}

export function MultiplayerApp({ onExit }: MultiplayerAppProps) {
  const socketRef = useRef<Socket | null>(null);
  const roomRef = useRef<RoomView | null>(null);
  const viewRef = useRef<MultiplayerGameView | null>(null);
  const nicknameRef = useRef(loadNickname());
  const pendingJoinRef = useRef<string | null>(initialCode() || null);

  const [session, setSession] = useState<GuestSession | null>(loadSession());
  const [connection, setConnection] = useState<ConnectionState>('boot');
  const [error, setError] = useState('');
  const [room, setRoom] = useState<RoomView | null>(null);
  const [view, setView] = useState<MultiplayerGameView | null>(null);
  const [finalView, setFinalView] = useState<MultiplayerGameView | null>(null);
  const [ended, setEnded] = useState<GameEndedPayload | null>(null);
  const [nickname, setNickname] = useState(nicknameRef.current);
  const [codeInput, setCodeInput] = useState(initialCode());
  const [target, setTarget] = useState<2 | 3 | 4 | 5>(4);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [connected, setConnected] = useState(false);
  const [clockTick, setClockTick] = useState(Date.now());
  const [serverOffset, setServerOffset] = useState(0);

  const setRoomBoth = useCallback((next: RoomView | null) => {
    roomRef.current = next;
    setRoom(next);
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(current => (current === message ? '' : current)), 3200);
  }, []);

  useEffect(() => {
    let disposed = false;
    let socket: Socket | null = null;

    const boot = async () => {
      setConnection('connecting');
      try {
        const current = loadSession() ?? (await ensureGuest());
        if (disposed) return;
        saveSession(current);
        setSession(current);
        nicknameRef.current = loadNickname();
        socket = io({
          auth: { token: current.sessionToken },
          transports: ['websocket', 'polling'],
          reconnection: true,
          reconnectionDelay: 600,
          reconnectionAttempts: 20,
        });
        socketRef.current = socket;

        socket.on('connect', () => setConnected(true));
        socket.on('disconnect', () => setConnected(false));
        socket.on('connect_error', () => {
          setConnection(currentState => (currentState === 'ready' ? currentState : 'error'));
          setError('无法连接联机服务，请确认服务端已启动');
        });
        socket.on('session.ready', () => {
          setConnection('ready');
          setError('');
          const pending = pendingJoinRef.current;
          if (pending && !roomRef.current) {
            pendingJoinRef.current = null;
            socket?.emit(
              'room.join',
              {
                v: 1,
                type: 'room.join',
                reqId: newRequestId(),
                payload: { roomCode: pending, nickname: nicknameRef.current || undefined },
              },
              (ack: SocketAck) => {
                if (!ack.ok) {
                  showToast(ack.message ?? '加入房间失败');
                  setCodeInput(pending);
                }
              }
            );
          }
        });
        socket.on('session.error', (ack: SocketAck) => {
          if (ack.code === 'SESSION_EXPIRED' || ack.code === 'SESSION_INVALID') {
            clearSession();
            setConnection('error');
            setError('游客会话已失效，请重新进入联机模式');
          }
        });
        socket.on('session.revoked', () => {
          showToast('该游客已在其他页面连接，本页面已失去控制权');
        });
        socket.on('room.updated', (payload: { data?: { room?: RoomView } }) => {
          if (payload?.data?.room) setRoomBoth(payload.data.room);
        });
        socket.on('room.dissolved', (payload: { data?: { room?: RoomView; reason?: string } }) => {
          if (payload?.data?.room) setRoomBoth(payload.data.room);
          setView(null);
          showToast('房间已解散');
        });
        socket.on('room.closed', (payload: { data?: { room?: RoomView } }) => {
          if (payload?.data?.room) setRoomBoth(payload.data.room);
          setView(null);
        });
        socket.on('room.removed', () => {
          setRoomBoth(null);
          setView(null);
          showToast('你已被移出房间');
        });
        socket.on('vote.updated', (payload: { data?: { vote?: RoomView['vote'] } }) => {
          setRoom(currentRoom =>
            currentRoom ? { ...currentRoom, vote: payload?.data?.vote ?? null } : currentRoom
          );
        });
        socket.on('game.view', (payload: { data?: MultiplayerGameView }) => {
          if (!payload?.data) return;
          viewRef.current = payload.data;
          setView(payload.data);
          setFinalView(null);
          setEnded(null);
        });
        socket.on('game.final_view', (payload: { data?: MultiplayerGameView }) => {
          if (payload?.data) setFinalView(payload.data);
        });
        socket.on('game.ended', (payload: { data?: GameEndedPayload }) => {
          if (payload?.data) setEnded(payload.data);
        });
        socket.on('server.time', (payload: { now?: number }) => {
          if (typeof payload?.now === 'number') setServerOffset(payload.now - Date.now());
        });
      } catch (err) {
        if (disposed) return;
        setConnection('error');
        setError(err instanceof MultiplayerApiError ? err.message : '联机模式初始化失败');
      }
    };

    void boot();
    return () => {
      disposed = true;
      socket?.close();
      socketRef.current = null;
    };
  }, [setRoomBoth, showToast]);

  useEffect(() => {
    const timer = window.setInterval(() => setClockTick(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  const me = session?.guestId ?? '';
  const myMember = room?.members.find(member => member.playerId === me) ?? null;

  const emit = useCallback(
    (event: string, payload: Record<string, unknown> = {}): Promise<SocketAck> =>
      new Promise(resolve => {
        const socket = socketRef.current;
        if (!socket || !socket.connected) {
          resolve({ ok: false, code: 'OFFLINE', message: '连接已断开，正在重连' });
          return;
        }
        socket.timeout(8_000).emit(
          event,
          { v: 1, type: event, reqId: newRequestId(), payload },
          (err: unknown, ack: SocketAck) => {
            if (err) {
              resolve({ ok: false, code: 'TIMEOUT', message: '请求超时，请重试' });
              return;
            }
            resolve(ack ?? { ok: false, code: 'EMPTY_ACK', message: '服务端未返回结果' });
          }
        );
      }),
    []
  );

  const handleAck = useCallback(
    (ack: SocketAck): boolean => {
      if (ack.ok) return true;
      showToast(ack.message ?? '操作失败');
      if (ack.resyncRequired || ack.code === 'STALE_STATE') {
        void emit('room.sync');
      }
      return false;
    },
    [emit, showToast]
  );

  const createRoom = useCallback(async () => {
    saveNickname(nickname);
    setBusy(true);
    try {
      const ack = await emit('room.create', {
        targetPlayerCount: target,
        nickname: nickname.trim() || undefined,
      });
      if (handleAck(ack)) {
        const created = (ack.data as { room?: RoomView } | undefined)?.room;
        if (created) {
          setRoomBoth(created);
          window.history.replaceState(null, '', `?room=${created.roomCode}`);
        }
      }
    } finally {
      setBusy(false);
    }
  }, [emit, handleAck, nickname, setRoomBoth, target]);

  const joinRoom = useCallback(async () => {
    const code = codeInput.trim().toUpperCase();
    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) {
      showToast('请输入六位房间号');
      return;
    }
    saveNickname(nickname);
    setBusy(true);
    try {
      const ack = await emit('room.join', {
        roomCode: code,
        nickname: nickname.trim() || undefined,
      });
      if (handleAck(ack)) {
        const joined = (ack.data as { room?: RoomView } | undefined)?.room;
        if (joined) {
          setRoomBoth(joined);
          window.history.replaceState(null, '', `?room=${joined.roomCode}`);
        }
      }
    } finally {
      setBusy(false);
    }
  }, [codeInput, emit, handleAck, nickname, setRoomBoth, showToast]);

  const toggleReady = useCallback(async () => {
    if (!myMember) return;
    const ack = await emit('room.ready', { ready: !myMember.isReady });
    if (!handleAck(ack)) return;
    const next = (ack.data as { room?: RoomView } | undefined)?.room;
    if (next) setRoomBoth(next);
  }, [emit, handleAck, myMember, setRoomBoth]);

  const startGame = useCallback(async () => {
    setBusy(true);
    try {
      const ack = await emit('room.start');
      handleAck(ack);
    } finally {
      setBusy(false);
    }
  }, [emit, handleAck]);

  const rematch = useCallback(async () => {
    setBusy(true);
    try {
      const ack = await emit('room.rematch');
      if (handleAck(ack)) {
        const next = (ack.data as { room?: RoomView } | undefined)?.room;
        if (next) setRoomBoth(next);
        setEnded(null);
        setFinalView(null);
        setView(null);
      }
    } finally {
      setBusy(false);
    }
  }, [emit, handleAck, setRoomBoth]);

  const leaveRoom = useCallback(async () => {
    if (!room) {
      onExit();
      return;
    }
    if (room.status === 'playing') {
      const confirmed = window.confirm('对局中离开将发起解散投票，确定离开？');
      if (!confirmed) return;
    }
    setBusy(true);
    try {
      const ack = await emit('room.leave');
      handleAck(ack);
    } finally {
      setBusy(false);
    }
    onExit();
  }, [emit, handleAck, onExit, room]);

  const removeMember = useCallback(
    async (playerId: string) => {
      const ack = await emit('room.remove', { playerId });
      handleAck(ack);
    },
    [emit, handleAck]
  );

  const castVote = useCallback(
    async (choice: 'approve' | 'reject') => {
      const ack = await emit('vote.cast', { choice });
      handleAck(ack);
    },
    [emit, handleAck]
  );

  const exit = useCallback(() => {
    socketRef.current?.close();
    window.history.replaceState(null, '', window.location.pathname);
    onExit();
  }, [onExit]);

  const sendAction = useCallback(
    (action: Record<string, unknown>): boolean => {
      const current = viewRef.current;
      if (!current || current.phase !== 'playing') return false;
      void emit('game.action', {
        baseStateVersion: current.stateVersion,
        action,
      }).then(ack => {
        if (!handleAck(ack)) return;
        if (ack.stateVersion !== undefined && viewRef.current) {
          // 服务端会推送新视图；这里只记录已接受的动作，不做本地乐观推演。
        }
      });
      return true;
    },
    [emit, handleAck]
  );

  const retrySession = () => {
    clearSession();
    window.location.reload();
  };

  if (connection === 'error' && !room) {
    return (
      <div className="shell shell--narrow">
        <section className="panel">
          <h2>联机不可用</h2>
          <p className="hint">{error || '无法连接联机服务'}</p>
          <div className="modal__actions">
            <button type="button" className="btn btn--primary" onClick={retrySession}>
              重新进入
            </button>
            <button type="button" className="btn btn--ghost" onClick={onExit}>
              返回首页
            </button>
          </div>
        </section>
      </div>
    );
  }

  if (connection === 'boot' || connection === 'connecting') {
    return (
      <div className="shell shell--narrow">
        <section className="panel">
          <h2>正在连接联机服务</h2>
          <p className="hint">正在校验游客会话并恢复房间状态。</p>
        </section>
      </div>
    );
  }

  const offlineMembers = room?.members.filter(member => !member.online && member.playerId !== me) ?? [];
  const vote = room?.vote ?? null;
  const voteRemaining = vote
    ? Math.max(0, vote.deadlineAt - (clockTick + serverOffset))
    : 0;
  const myVote = vote?.entries.find(entry => entry.playerId === me)?.choice ?? 'pending';

  return (
    <div className="app">
      {!connected ? (
        <div className="banner banner--error" role="alert">
          <span>与联机服务的连接已断开，正在自动重连。</span>
        </div>
      ) : null}
      {offlineMembers.length > 0 && room?.status === 'playing' ? (
        <div className="banner" role="status">
          <span>
            {offlineMembers.map(member => member.nickname).join('、')} 已离线，重连后可继续对局。
          </span>
        </div>
      ) : null}

      {!room ? (
        <MultiplayerLobby
          nickname={nickname}
          codeInput={codeInput}
          target={target}
          busy={busy}
          onNickname={value => {
            setNickname(value);
            nicknameRef.current = value;
          }}
          onCode={setCodeInput}
          onTarget={setTarget}
          onCreate={() => void createRoom()}
          onJoin={() => void joinRoom()}
          onExit={exit}
        />
      ) : null}

      {room && (room.status === 'waiting' || room.status === 'dissolved' || room.status === 'closed') ? (
        <MultiplayerWaiting
          room={room}
          me={me}
          busy={busy}
          onToggleReady={() => void toggleReady()}
          onStart={() => void startGame()}
          onRemove={playerId => void removeMember(playerId)}
          onLeave={() => void leaveRoom()}
        />
      ) : null}

      {room && (room.status === 'playing' || room.status === 'voting') ? (
        view ? (
          <>
            <TableScreen
              view={view}
              onPlay={(cardIds: string[], extras: PlayExtras) =>
                sendAction({ type: 'PLAY_CARD', cardIds, ...extras })}
              onDraw={() => sendAction({ type: 'DRAW_CARD' })}
              onCounter={(useNope: boolean) =>
                sendAction({ type: 'RESPOND_COUNTER', useNope })}
              onFavorGive={(cardId: string) =>
                sendAction({ type: 'CHOOSE_FAVOR_CARD', cardId })}
              onResolveBomb={(useDefuse: boolean) =>
                sendAction({ type: 'RESOLVE_BOMB', useDefuse })}
              onInsertBomb={(index: number) =>
                sendAction({ type: 'CHOOSE_BOMB_INSERT', index })}
              onAckFuture={() => sendAction({ type: 'ACK_SEE_FUTURE' })}
            />
            <button type="button" className="btn btn--ghost mp-exit" onClick={() => void leaveRoom()}>
              离开房间
            </button>
          </>
        ) : (
          <div className="shell shell--narrow">
            <section className="panel">
              <h2>正在同步对局</h2>
              <p className="hint">已加入房间，正在获取权威游戏视图。</p>
            </section>
          </div>
        )
      ) : null}

      {room?.status === 'finished' ? (
        finalView ? (
          <ResultScreen
            view={finalView}
            onRestart={() => void rematch()}
            onReturnRoom={() => void rematch()}
            onHome={exit}
          />
        ) : (
          <div className="shell shell--narrow">
            <section className="panel">
              <h2>对局结束</h2>
              <p className="hint">
                获胜者：
                {room.members.find(member => member.playerId === ended?.result?.winnerPlayerId)
                  ?.nickname ?? '无'}
              </p>
              <div className="modal__actions">
                <button type="button" className="btn btn--primary" onClick={() => void rematch()}>
                  再来一局
                </button>
                <button type="button" className="btn btn--ghost" onClick={exit}>
                  返回首页
                </button>
              </div>
            </section>
          </div>
        )
      ) : null}

      {vote ? (
        <div className="modal-backdrop">
          <div className="modal" role="dialog" aria-modal="true" aria-label="解散投票">
            <h3>解散投票</h3>
            <p className="modal__desc">
              剩余 {Math.ceil(voteRemaining / 1000)} 秒。全员同意后房间解散；超时按同意处理。
            </p>
            <ul className="plain-list">
              {vote.entries.map(entry => {
                const member = room?.members.find(item => item.playerId === entry.playerId);
                return (
                  <li key={entry.playerId}>
                    {member?.nickname ?? entry.playerId}：
                    {entry.choice === 'pending'
                      ? '未投票'
                      : entry.choice === 'approve'
                        ? '同意'
                        : '拒绝'}
                    {entry.implicit ? '（默认）' : ''}
                  </li>
                );
              })}
            </ul>
            <div className="modal__actions">
              <button
                type="button"
                className="btn btn--primary"
                disabled={myVote !== 'pending'}
                onClick={() => void castVote('approve')}
              >
                同意解散
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={myVote !== 'pending'}
                onClick={() => void castVote('reject')}
              >
                继续对局
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}

interface LobbyProps {
  nickname: string;
  codeInput: string;
  target: 2 | 3 | 4 | 5;
  busy: boolean;
  onNickname: (value: string) => void;
  onCode: (value: string) => void;
  onTarget: (value: 2 | 3 | 4 | 5) => void;
  onCreate: () => void;
  onJoin: () => void;
  onExit: () => void;
}

function MultiplayerLobby(props: LobbyProps) {
  return (
    <div className="shell shell--narrow">
      <header className="topbar">
        <div>
          <p className="topbar__eyebrow">多人联机</p>
          <h2>创建或加入房间</h2>
        </div>
        <button type="button" className="btn btn--ghost" onClick={props.onExit}>
          返回首页
        </button>
      </header>

      <section className="panel">
        <label className="field">
          <span>昵称（仅本局展示，后续不可修改）</span>
          <input
            value={props.nickname}
            maxLength={24}
            placeholder="留空则自动生成"
            onChange={event => props.onNickname(event.target.value)}
          />
        </label>
        <div className="field">
          <span>创建房间的目标人数</span>
          <div className="segmented">
            {([2, 3, 4, 5] as const).map(value => (
              <button
                key={value}
                type="button"
                className={value === props.target ? 'is-active' : ''}
                onClick={() => props.onTarget(value)}
              >
                {value} 人
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          className="btn btn--primary btn--block"
          disabled={props.busy}
          onClick={props.onCreate}
        >
          创建房间
        </button>
      </section>

      <section className="panel">
        <h3>加入房间</h3>
        <label className="field">
          <span>六位房间号</span>
          <input
            value={props.codeInput}
            maxLength={6}
            placeholder="例如 ABC234"
            onChange={event => props.onCode(event.target.value.toUpperCase())}
          />
        </label>
        <button
          type="button"
          className="btn btn--accent btn--block"
          disabled={props.busy}
          onClick={props.onJoin}
        >
          加入房间
        </button>
        <p className="panel__note">
          房间号不区分大小写。目标人数创建后不可修改，达到人数且全员准备后才能开始。
        </p>
      </section>
    </div>
  );
}

interface WaitingProps {
  room: RoomView;
  me: string;
  busy: boolean;
  onToggleReady: () => void;
  onStart: () => void;
  onRemove: (playerId: string) => void;
  onLeave: () => void;
}

function MultiplayerWaiting(props: WaitingProps) {
  const { room, me } = props;
  const mine = room.members.find(member => member.playerId === me);
  const isHost = room.ownerPlayerId === me;
  const full = room.members.length === room.targetPlayerCount;
  const allReady = room.members.every(member => member.isReady);
  const canStart = isHost && full && allReady && room.status === 'waiting';
  const invite = `${window.location.origin}${window.location.pathname}?room=${room.roomCode}`;

  return (
    <div className="shell shell--narrow">
      <header className="topbar">
        <div>
          <p className="topbar__eyebrow">房间号 {room.roomCode}</p>
          <h2>
            {room.status === 'waiting'
              ? '等待开局'
              : room.status === 'dissolved'
                ? '房间已解散'
                : '房间已关闭'}
          </h2>
        </div>
        <button type="button" className="btn btn--ghost" disabled={props.busy} onClick={props.onLeave}>
          {room.status === 'waiting' ? '离开房间' : '返回首页'}
        </button>
      </header>

      {room.status === 'waiting' ? (
        <section className="panel">
          <div className="room-meta">
            <span>目标人数 {room.targetPlayerCount} 人</span>
            <span>
              当前 {room.members.length} / {room.targetPlayerCount}
            </span>
            <span>{full ? '人数已满' : `还差 ${room.targetPlayerCount - room.members.length} 人`}</span>
          </div>
          <p className="hint">
            邀请链接：
            <button
              type="button"
              className="linkish"
              onClick={() => {
                void navigator.clipboard?.writeText(invite);
              }}
            >
              复制链接
            </button>
            <span className="mp-invite">{invite}</span>
          </p>

          <ul className="seat-list">
            {room.members.map(member => (
              <li key={member.playerId} className="seat">
                <span className="seat__index">{member.seat}</span>
                <span className="seat__name">
                  {member.nickname}
                  {member.isHost ? <em>房主</em> : null}
                  {member.playerId === me ? <em>我</em> : null}
                </span>
                <span className={member.online ? 'seat__ready' : 'seat__wait'}>
                  {member.online ? (member.isReady ? '已准备' : '未准备') : '离线'}
                </span>
                {isHost && member.playerId !== me && member.online ? (
                  <button
                    type="button"
                    className="btn btn--tiny"
                    onClick={() => props.onRemove(member.playerId)}
                  >
                    移出
                  </button>
                ) : null}
              </li>
            ))}
            {Array.from({ length: Math.max(0, room.targetPlayerCount - room.members.length) }).map(
              (_, index) => (
                <li key={`empty-${index}`} className="seat seat--empty">
                  <span className="seat__index">{room.members.length + index + 1}</span>
                  <span className="seat__name">等待加入</span>
                </li>
              )
            )}
          </ul>

          <div className="modal__actions">
            <button
              type="button"
              className={isHost ? 'btn btn--ghost' : 'btn btn--primary'}
              disabled={props.busy}
              onClick={props.onToggleReady}
            >
              {mine?.isReady ? '取消准备' : '准备'}
            </button>
            {isHost ? (
              <button
                type="button"
                className="btn btn--primary"
                disabled={!canStart || props.busy}
                onClick={props.onStart}
              >
                开始游戏
              </button>
            ) : null}
          </div>
          {isHost && !canStart ? (
            <p className="panel__note">
              {full ? '等待所有玩家准备后开始。' : '人满且全员准备后才能开始。'}
            </p>
          ) : null}
        </section>
      ) : (
        <section className="panel">
          <p className="hint">
            {room.status === 'dissolved'
              ? '本局已通过解散投票结束，房间进入归档状态。'
              : '房间已到达保留期限并关闭。'}
          </p>
        </section>
      )}
    </div>
  );
}
