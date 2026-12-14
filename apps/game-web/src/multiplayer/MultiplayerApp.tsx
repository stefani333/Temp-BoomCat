import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { TableScreen, type PlayExtras, type VoteSnapshot } from '../screens/TableScreen';
import { ResultScreen } from '../screens/ResultScreen';
import { LobbyView, WaitingRoomView } from '../design/roomViews';
import { Banner, Button, Loading } from '../design/ui';
import { inviteUrl, navigate, toBrowserPath } from '../router';
import {
  MultiplayerApiError,
  clearSession,
  ensureGuest,
  loadNickname,
  loadSession,
  saveNickname,
  saveSession,
} from './api';
import type { GameEndedPayload, GuestSession, MultiplayerGameView, RoomView, SocketAck } from './types';

interface MultiplayerAppProps {
  initialCode?: string;
  onExit: () => void;
}

type ConnectionState = 'boot' | 'connecting' | 'ready' | 'error';

function newRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `mp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * 请求超时配置集中在此处，避免多处各写一套：
 * - ACK_TIMEOUT_MS：普通房间命令等待服务端 ACK 的上限；
 * - SYNC_TIMEOUT_MS：超时后拉取权威房间状态的更短上限，避免二次长等待。
 * 超时只表示本端没有收到 ACK，不代表服务端未执行，因此超时后必须同步权威状态。
 */
const ACK_TIMEOUT_MS = 8_000;
const SYNC_TIMEOUT_MS = 4_000;

export function MultiplayerApp({ initialCode, onExit }: MultiplayerAppProps) {
  const socketRef = useRef<Socket | null>(null);
  const roomRef = useRef<RoomView | null>(null);
  const viewRef = useRef<MultiplayerGameView | null>(null);
  const nicknameRef = useRef(loadNickname());
  const leavingRef = useRef(false);
  // 只在首次挂载时采用路由里的房间号，后续 URL 同步不会触发重复加入。
  const bootCodeRef = useRef(initialCode ?? '');
  const pendingJoinRef = useRef<string | null>(bootCodeRef.current || null);

  const [session, setSession] = useState<GuestSession | null>(loadSession());
  const [connection, setConnection] = useState<ConnectionState>('boot');
  const [error, setError] = useState('');
  const [room, setRoom] = useState<RoomView | null>(null);
  const [view, setView] = useState<MultiplayerGameView | null>(null);
  const [finalView, setFinalView] = useState<MultiplayerGameView | null>(null);
  const [ended, setEnded] = useState<GameEndedPayload | null>(null);
  const [nickname, setNickname] = useState(nicknameRef.current);
  const [codeInput, setCodeInput] = useState(bootCodeRef.current);
  const [target, setTarget] = useState<2 | 3 | 4 | 5>(4);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [connected, setConnected] = useState(false);
  const [serverOffset, setServerOffset] = useState(0);
  // 通过邀请链接进入时先展示昵称确认入口，不在后台直接加入房间。
  const [invitePrompt, setInvitePrompt] = useState<string | null>(null);
  const [joinError, setJoinError] = useState('');

  const setRoomBoth = useCallback((next: RoomView | null) => {
    roomRef.current = next;
    setRoom(next);
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(current => (current === message ? '' : current)), 3200);
  }, []);

  const emit = useCallback(
    (event: string, payload: Record<string, unknown> = {}, timeoutMs = ACK_TIMEOUT_MS): Promise<SocketAck> =>
      new Promise(resolve => {
        const socket = socketRef.current;
        if (!socket || !socket.connected) {
          resolve({ ok: false, code: 'OFFLINE', message: '连接已断开，正在重连' });
          return;
        }
        socket.timeout(timeoutMs).emit(
          event,
          { v: 1, type: event, reqId: newRequestId(), payload },
          (err: unknown, ack: SocketAck) => {
            if (err) {
              resolve({ ok: false, code: 'TIMEOUT', message: '请求超时' });
              return;
            }
            resolve(ack ?? { ok: false, code: 'EMPTY_ACK', message: '服务端未返回结果' });
          },
        );
      }),
    [],
  );

  const syncGuardRef = useRef(false);

  const applySync = useCallback(
    (ack: SocketAck) => {
      if (!ack.ok) return false;
      const data = (ack.data ?? {}) as { room?: RoomView | null; game?: MultiplayerGameView | null };
      if (data.room) setRoomBoth(data.room);
      if (data.game) {
        viewRef.current = data.game;
        setView(data.game);
      }
      return true;
    },
    [setRoomBoth],
  );

  /** 超时后不假设失败：先拉取服务端权威房间状态，再决定提示与重试。 */
  const recoverFromTimeout = useCallback(async () => {
    if (syncGuardRef.current) return;
    syncGuardRef.current = true;
    try {
      const ack = await emit('room.sync', {}, SYNC_TIMEOUT_MS);
      if (ack.ok) {
        applySync(ack);
        return;
      }
      // 同步同样超时说明连接可能已半开：主动重连，由服务端重新绑定房间并推送权威状态。
      showToast('连接异常，正在重新连接');
      setConnected(false);
      const socket = socketRef.current;
      socket?.disconnect();
      socket?.connect();
    } finally {
      syncGuardRef.current = false;
    }
  }, [applySync, emit, showToast]);

  const handleAck = useCallback(
    (ack: SocketAck): boolean => {
      if (ack.ok) return true;
      if (ack.code === 'TIMEOUT') {
        showToast('未收到服务端响应，正在同步房间状态');
        void recoverFromTimeout();
        return false;
      }
      showToast(ack.message ?? '操作失败');
      if (ack.resyncRequired || ack.code === 'STALE_STATE') {
        void emit('room.sync');
      }
      return false;
    },
    [emit, recoverFromTimeout, showToast],
  );

  const applyRoomAck = useCallback(
    (ack: SocketAck) => {
      const next = (ack.data as { room?: RoomView } | undefined)?.room;
      if (!next) return;
      const current = roomRef.current;
      // 房间广播可能先于 ACK 到达：旧 ACK 不得覆盖版本更新的权威状态。
      if (current && current.roomId === next.roomId && next.roomVersion < current.roomVersion) return;
      setRoomBoth(next);
    },
    [setRoomBoth],
  );

  // 同一命令在途时忽略重复触发，避免双击产生两次业务操作。
  const pendingRef = useRef<Set<string>>(new Set());
  const runOnce = useCallback(async (key: string, task: () => Promise<void>) => {
    if (pendingRef.current.has(key)) return;
    pendingRef.current.add(key);
    try {
      await task();
    } finally {
      pendingRef.current.delete(key);
    }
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
          setConnection(state => (state === 'ready' ? state : 'error'));
          setError('无法连接联机服务，请确认服务端已启动');
        });
        socket.on('session.ready', () => {
          setConnection('ready');
          setError('');
          const pending = pendingJoinRef.current;
          if (pending && !roomRef.current) {
            pendingJoinRef.current = null;
            // 邀请链接：先让玩家确认昵称，再显式加入房间。
            setInvitePrompt(pending);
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
        socket.on('room.dissolved', (payload: { data?: { room?: RoomView } }) => {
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
          navigate('/multiplayer', { replace: true });
        });
        socket.on('vote.updated', (payload: { data?: { vote?: RoomView['vote'] } }) => {
          setRoom(currentRoom =>
            currentRoom ? { ...currentRoom, vote: payload?.data?.vote ?? null } : currentRoom,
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
  }, [applyRoomAck, setRoomBoth, showToast]);

  // URL 与真实房间状态保持一致：房间存在时地址始终是 /room/:code，刷新可恢复。
  useEffect(() => {
    if (!room) return;
    const expected = toBrowserPath(`/room/${room.roomCode}`);
    if (window.location.pathname !== expected) {
      navigate(`/room/${room.roomCode}`, { replace: true });
    }
  }, [room?.roomCode]);

  // 对局已开始但本地暂无视图（例如刚刷新）时主动同步一次，避免空白牌桌。
  const syncedForRef = useRef('');
  useEffect(() => {
    if (!room) return;
    if (room.status !== 'playing' && room.status !== 'voting') return;
    if (view) return;
    const key = `${room.roomId}:${room.roomVersion}`;
    if (syncedForRef.current === key) return;
    syncedForRef.current = key;
    void emit('room.sync');
  }, [room, view, emit]);

  const me = session?.guestId ?? '';

  const createRoom = useCallback(async () => {
    saveNickname(nickname);
    setBusy(true);
    try {
      const ack = await emit('room.create', {
        targetPlayerCount: target,
        nickname: nickname.trim() || undefined,
      });
      if (handleAck(ack)) {
        applyRoomAck(ack);
        showToast('房间已创建，可复制邀请链接邀请好友');
      }
    } finally {
      setBusy(false);
    }
  }, [applyRoomAck, emit, handleAck, nickname, showToast, target]);

  const joinRoom = useCallback(async () => {
    const code = codeInput.trim().toUpperCase();
    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) {
      showToast('请输入六位房间号');
      return;
    }
    saveNickname(nickname);
    setBusy(true);
    try {
      const ack = await emit('room.join', { roomCode: code, nickname: nickname.trim() || undefined });
      if (handleAck(ack)) applyRoomAck(ack);
    } finally {
      setBusy(false);
    }
  }, [applyRoomAck, codeInput, emit, handleAck, nickname, showToast]);

  const confirmInviteJoin = useCallback(async () => {
    if (!invitePrompt) return;
    const trimmed = nickname.trim();
    if (Array.from(trimmed).length > 24) {
      setJoinError('昵称长度必须为 1 至 24 个字符');
      return;
    }
    setJoinError('');
    saveNickname(trimmed);
    setBusy(true);
    try {
      const ack = await emit('room.join', {
        roomCode: invitePrompt,
        nickname: trimmed || undefined,
      });
      if (!handleAck(ack)) {
        setJoinError(ack.message ?? '加入房间失败');
        return;
      }
      setInvitePrompt(null);
      applyRoomAck(ack);
    } finally {
      setBusy(false);
    }
  }, [applyRoomAck, emit, handleAck, invitePrompt, nickname]);

  const cancelInvite = useCallback(() => {
    setInvitePrompt(null);
    setJoinError('');
  }, []);

  const toggleReady = useCallback(async () => {
    // 以服务端权威房间状态推导准备目标值，避免本地状态过期导致反向切换。
    const mine = roomRef.current?.members.find(member => member.playerId === me) ?? null;
    if (!mine) return;
    await runOnce('room.ready', async () => {
      setBusy(true);
      try {
        const ack = await emit('room.ready', { ready: !mine.isReady });
        if (handleAck(ack)) applyRoomAck(ack);
      } finally {
        setBusy(false);
      }
    });
  }, [applyRoomAck, emit, handleAck, me, runOnce]);

  const startGame = useCallback(async () => {
    await runOnce('room.start', async () => {
      setBusy(true);
      try {
        const ack = await emit('room.start');
        if (handleAck(ack)) applyRoomAck(ack);
      } finally {
        setBusy(false);
      }
    });
  }, [applyRoomAck, emit, handleAck, runOnce]);

  const rematch = useCallback(async () => {
    await runOnce('room.rematch', async () => {
      setBusy(true);
      try {
        const ack = await emit('room.rematch');
        if (handleAck(ack)) {
          applyRoomAck(ack);
          setEnded(null);
          setFinalView(null);
          setView(null);
        }
      } finally {
        setBusy(false);
      }
    });
  }, [applyRoomAck, emit, handleAck, runOnce]);

  const leaveRoom = useCallback(async () => {
    if (leavingRef.current) return;
    const current = roomRef.current;
    const resetToLobby = () => {
      setRoomBoth(null);
      setView(null);
      setFinalView(null);
      setEnded(null);
      navigate('/multiplayer', { replace: true });
    };
    // 房间已解散/关闭或本地已无房间时，服务端已释放连接绑定，直接回到大厅。
    if (!current || current.status === 'dissolved' || current.status === 'closed') {
      resetToLobby();
      return;
    }
    leavingRef.current = true;
    setBusy(true);
    try {
      const ack = await emit('room.leave');
      if (!ack.ok) {
        // 服务端已视作离开（例如房间刚被解散）时按成功处理，避免卡在结束页。
        if (ack.code === 'NOT_IN_ROOM') {
          resetToLobby();
          return;
        }
        handleAck(ack);
        return;
      }
      const next = (ack.data as { room?: RoomView } | undefined)?.room;
      // 规则 12.5.3：对局中主动退出转为解散投票，申请者在投票期间仍留在房间并正常参与。
      // 只有真正释放座位（等待/已结束状态退出）时才离开页面。
      if (next?.vote || next?.status === 'voting') {
        setRoomBoth(next);
        showToast('对局中退出已转为解散投票，投票结束前你仍留在房间');
        return;
      }
      resetToLobby();
    } finally {
      leavingRef.current = false;
      setBusy(false);
    }
  }, [emit, handleAck, setRoomBoth, showToast]);

  const removeMember = useCallback(
    async (playerId: string) => {
      setBusy(true);
      try {
        const ack = await emit('room.remove', { playerId });
        if (handleAck(ack)) applyRoomAck(ack);
      } finally {
        setBusy(false);
      }
    },
    [applyRoomAck, emit, handleAck],
  );

  const requestDissolve = useCallback(async () => {
    setBusy(true);
    try {
      const ack = await emit('vote.start');
      if (handleAck(ack)) {
        applyRoomAck(ack);
        showToast('已发起解散投票，等待其他玩家');
      }
    } finally {
      setBusy(false);
    }
  }, [applyRoomAck, emit, handleAck, showToast]);

  const castVote = useCallback(
    async (choice: 'approve' | 'reject') => {
      setBusy(true);
      try {
        const ack = await emit('vote.cast', { choice });
        if (handleAck(ack)) applyRoomAck(ack);
      } finally {
        setBusy(false);
      }
    },
    [applyRoomAck, emit, handleAck],
  );

  const copyInvite = useCallback(async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(inviteUrl(room.roomCode));
      showToast('邀请链接已复制');
    } catch {
      showToast('复制失败，请手动选择房间号分享');
    }
  }, [room, showToast]);

  const sendAction = useCallback(
    (action: Record<string, unknown>): boolean => {
      const current = viewRef.current;
      if (!current || current.phase !== 'playing') return false;
      void emit('game.action', {
        baseStateVersion: current.stateVersion,
        action,
      }).then(ack => {
        handleAck(ack);
      });
      return true;
    },
    [emit, handleAck],
  );

  const retrySession = () => {
    clearSession();
    window.location.reload();
  };

  const backHome = () => {
    socketRef.current?.close();
    navigate('/', { replace: true });
    onExit();
  };

  if (connection === 'error' && !room) {
    return (
      <div className="bc-page" style={{ maxWidth: 560 }}>
        <section className="panel">
          <h1 className="bc-title">联机不可用</h1>
          <p className="hint" style={{ margin: '12px 0' }}>
            {error || '无法连接联机服务'}
          </p>
          <div className="modal__actions">
            <Button variant="primary" onClick={retrySession}>
              重新进入
            </Button>
            <Button variant="ghost" onClick={backHome}>
              返回首页
            </Button>
          </div>
        </section>
      </div>
    );
  }

  if ((connection === 'boot' || connection === 'connecting') && !room) {
    return (
      <div className="bc-page" style={{ maxWidth: 560 }}>
        <section className="panel">
          <h1 className="bc-title">正在连接联机服务</h1>
          <p className="hint" style={{ margin: '8px 0 16px' }}>
            正在校验游客会话并恢复房间状态。
          </p>
          <Loading label="连接中" />
          <div className="bc-btn-row" style={{ marginTop: 12 }}>
            <Button variant="ghost" size="sm" onClick={backHome}>
              返回首页
            </Button>
          </div>
        </section>
      </div>
    );
  }

  const offlineMembers = room?.members.filter(member => !member.online && member.playerId !== me) ?? [];
  const vote: VoteSnapshot | null = room?.vote
    ? {
        status: 'active',
        initiatorPlayerId: room.vote.initiatorPlayerId,
        deadlineAt: room.vote.deadlineAt,
        entries: room.vote.entries.map(entry => ({
          playerId: entry.playerId,
          choice: entry.choice,
          implicit: entry.implicit,
        })),
      }
    : null;

  return (
    <>
      {!connected && room ? (
        <div style={{ position: 'sticky', top: 0, zIndex: 50 }}>
          <Banner tone="error" role="alert">
            与联机服务的连接已断开，正在自动重连。
          </Banner>
        </div>
      ) : null}

      {!room && invitePrompt ? (
        <section className="bc-page" style={{ maxWidth: 560 }}>
          <header className="topbar">
            <div>
              <p className="topbar__eyebrow">邀请加入</p>
              <h1 className="bc-title">加入房间 {invitePrompt}</h1>
            </div>
          </header>
          <section className="panel">
            <p className="hint" style={{ marginTop: 0 }}>
              请输入你在本房间展示的昵称，确认后再加入。加入房间后昵称不可修改。
            </p>
            <label className="field">
              <span>昵称（仅本局展示）</span>
              <input
                value={nickname}
                maxLength={24}
                placeholder="留空则自动生成"
                onChange={event => {
                  setNickname(event.target.value);
                  nicknameRef.current = event.target.value;
                  if (joinError) setJoinError('');
                }}
              />
              <span className="hint">1 至 24 个字符；留空则自动生成。</span>
            </label>
            {joinError ? (
              <Banner tone="error" role="alert">
                {joinError}
              </Banner>
            ) : null}
            <div className="modal__actions" style={{ marginTop: 'var(--bc-space-3)' }}>
              <Button
                variant="primary"
                loading={busy}
                disabled={busy || !connected}
                onClick={() => void confirmInviteJoin()}
              >
                加入房间
              </Button>
              <Button variant="muted" onClick={cancelInvite}>
                取消
              </Button>
            </div>
            {!connected ? <p className="hint hint--warn">连接断开，暂时无法加入房间。</p> : null}
          </section>
        </section>
      ) : null}

      {!room && !invitePrompt ? (
        <LobbyView
          nickname={nickname}
          codeInput={codeInput}
          target={target}
          busy={busy}
          connected={connected}
          connecting={connection === 'connecting'}
          error={error}
          onNickname={value => {
            setNickname(value);
            nicknameRef.current = value;
          }}
          onCode={setCodeInput}
          onTarget={setTarget}
          onCreate={() => void createRoom()}
          onJoin={() => void joinRoom()}
          onRetry={retrySession}
          onBack={backHome}
        />
      ) : null}

      {room && (room.status === 'waiting' || room.status === 'dissolved' || room.status === 'closed') ? (
        <WaitingRoomView
          room={room}
          me={me}
          busy={busy}
          connected={connected}
          onToggleReady={() => void toggleReady()}
          onStart={() => void startGame()}
          onRemove={playerId => void removeMember(playerId)}
          onLeave={() => void leaveRoom()}
        />
      ) : null}

      {room && (room.status === 'playing' || room.status === 'voting') ? (
        view ? (
          <TableScreen
            view={view}
            meta={{
              roomCode: room.roomCode,
              busy,
              reconnecting: !connected,
              serverOffset,
              vote,
              offlinePlayerIds: offlineMembers.map(member => member.playerId),
              // 规则 12.6：对局进行中禁止新玩家加入，因此此阶段不提供可用的邀请入口。
              inviteAllowed: false,
              onCopyInvite: () => void copyInvite(),
              onRequestDissolve: () => void requestDissolve(),
              onCastVote: choice => void castVote(choice),
              onLeave: () => void leaveRoom(),
            }}
            onPlay={(cardIds: string[], extras: PlayExtras) =>
              sendAction({ type: 'PLAY_CARD', cardIds, ...extras })}
            onDraw={() => sendAction({ type: 'DRAW_CARD' })}
            onCounter={(useNope: boolean) => sendAction({ type: 'RESPOND_COUNTER', useNope })}
            onFavorGive={(cardId: string) => sendAction({ type: 'CHOOSE_FAVOR_CARD', cardId })}
            onResolveBomb={(useDefuse: boolean) => sendAction({ type: 'RESOLVE_BOMB', useDefuse })}
            onInsertBomb={(index: number) => sendAction({ type: 'CHOOSE_BOMB_INSERT', index })}
            onAckFuture={() => sendAction({ type: 'ACK_SEE_FUTURE' })}
          />
        ) : (
          <div className="bc-page" style={{ maxWidth: 560 }}>
            <section className="panel">
              <h1 className="bc-title">正在同步对局</h1>
              <p className="hint" style={{ margin: '8px 0 16px' }}>
                已加入房间，正在获取权威游戏视图。
              </p>
              <Loading label="同步中" />
            </section>
          </div>
        )
      ) : null}

      {room?.status === 'finished' ? (
        finalView ? (
          <ResultScreen
            view={finalView}
            roomCode={room.roomCode}
            multiplayer
            busy={busy}
            abandoned={ended?.result.outcome === 'abandoned'}
            onRestart={() => void rematch()}
            onReturnRoom={() => void rematch()}
            onLobby={() => void leaveRoom()}
            onHome={backHome}
          />
        ) : (
          <div className="bc-page" style={{ maxWidth: 560 }}>
            <section className="panel">
              <h1 className="bc-title">对局结束</h1>
              <p className="hint" style={{ margin: '8px 0 16px' }}>
                获胜者：
                {room.members.find(member => member.playerId === ended?.result?.winnerPlayerId)?.nickname ?? '无'}
              </p>
              <div className="modal__actions">
                <Button variant="primary" onClick={() => void rematch()}>
                  再来一局
                </Button>
                <Button variant="ghost" onClick={backHome}>
                  返回首页
                </Button>
              </div>
            </section>
          </div>
        )
      ) : null}

      {toast ? <div className="toast">{toast}</div> : null}
    </>
  );
}
