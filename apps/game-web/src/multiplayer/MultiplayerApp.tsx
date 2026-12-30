import { validateNickname } from '@bombcat/room-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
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
  const epoch = useRef(0);
  const actionRef = useRef<MultiplayerGameView | null>(null);
  const [sending, setSending] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [snapshot, setSnapshot] = useState(0);
  const [introDone, setIntroDone] = useState(false);
  const finishIntro = useCallback(() => setIntroDone(true), []);
  const identityRef = useRef('');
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
  const [turnClock, setTurnClock] = useState<MultiplayerGameView['turnClock']>();
  const [serverOffset, setServerOffset] = useState(0);
  // 通过邀请链接进入时先展示昵称确认入口，不在后台直接加入房间。
  const [invitePrompt, setInvitePrompt] = useState<string | null>(null);
  const [pendingEntry, setPendingEntry] = useState<'create' | 'join'>();
  const [entryError, setEntryError] = useState('');
  const [joinError, setJoinError] = useState('');

  const resetTable = useCallback(() => {
    epoch.current++;
    actionRef.current = null;
    viewRef.current = null;
    setSending(false);
    setSyncing(false);
    setTurnClock(undefined);
    setView(null);
    setEnded(null);
    setFinalView(null);
    setIntroDone(false);
  }, []);

  const [dealOnMount, setDealOnMount] = useState(false);
  const setRoomBoth = useCallback((next: RoomView | null) => {
    const current = roomRef.current;
    if (current && next) {
      if (current.roomId !== next.roomId || next.roomVersion < current.roomVersion) return;
    }
    if (!next || next.status === 'closed' || next.status === 'dissolved'
      || (next.status === 'waiting' && current?.status !== 'waiting')) resetTable();
    setDealOnMount(current?.status === 'waiting' && next?.status === 'playing');
    roomRef.current = next;
    setRoom(next);
  }, [resetTable]);

  const acceptView = useCallback((next: MultiplayerGameView, snapshot = false) => {
    const room = roomRef.current;
    const prev = viewRef.current;
    if (!room || room.roomId !== next.roomId || next.myPlayerId !== identityRef.current) return;
    if (!room.members.some(member => member.playerId === next.myPlayerId)) return;
    if (!prev && next.roomVersion < room.roomVersion && next.phase !== 'finished') return;
    if (next.phase === 'finished' && room.status === 'finished' && room.lastGame?.gameId !== next.gameId) return;
    if (room.status !== 'playing' && room.status !== 'voting' && room.status !== 'finished') return;
    if (room.status === 'finished' && next.phase !== 'finished') return;
    if (next.gameId === room.lastGame?.gameId && room.status !== 'finished') return;
    if (prev && (prev.gameId !== next.gameId || prev.stateVersion > next.stateVersion)) return;
    if (prev && prev.stateVersion === next.stateVersion && !snapshot) return;
    if (snapshot || prev) setDealOnMount(false);
    if (snapshot) setSnapshot(value => value + 1);
    viewRef.current = next;
    if (next.phase === 'finished') setFinalView(next);
    setTurnClock(next.turnClock);
    setView(next);
  }, []);

  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = useCallback((message: string) => {
    window.clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = window.setTimeout(() => setToast(current => (current === message ? '' : current)), 3200);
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
            resolve(ack ?? { ok: false, code: 'EMPTY_ACK', message: '还没收到答复，请稍等' });
          },
        );
      }),
    [],
  );

  const syncGuardRef = useRef<number | null>(null);

  const applySync = useCallback(
    (ack: SocketAck) => {
      if (!ack.ok) return false;
      const data = (ack.data ?? {}) as { room?: RoomView | null; game?: MultiplayerGameView | null };
      if (data.room === null) {
        setRoomBoth(null);
        navigate('/multiplayer', { replace: true });
        return true;
      }
      if (data.room) setRoomBoth(data.room);
      if (data.game) acceptView(data.game, true);
      return true;
    },
    [acceptView, setRoomBoth],
  );

  /** 超时后不假设失败：先拉取服务端权威房间状态，再决定提示与重试。 */
  const recoverFromTimeout = useCallback(async () => {
    const generation = epoch.current;
    if (syncGuardRef.current === generation) return;
    syncGuardRef.current = generation;
    setSyncing(true);
    try {
      const ack = await emit('room.sync', {}, SYNC_TIMEOUT_MS);
      if (generation !== epoch.current) return;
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
      if (generation === epoch.current) {
        syncGuardRef.current = null;
        setSyncing(false);
      }
    }
  }, [applySync, emit, showToast]);

  const handleAck = useCallback(
    (ack: SocketAck, inline = false): boolean => {
      if (ack.ok) return true;
      if (ack.code === 'TIMEOUT') {
        showToast('网络有点慢，正在查看房间…');
        void recoverFromTimeout();
        return false;
      }
      if (!inline) showToast(ack.message ?? '操作失败');
      if (ack.resyncRequired || ack.code === 'STALE_STATE') {
        void recoverFromTimeout();
      }
      return false;
    },
    [recoverFromTimeout, showToast],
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
        identityRef.current = current.guestId;
        saveSession(current);
        setSession(current);
        nicknameRef.current = loadNickname();
        socket = io({
          auth: { token: current.sessionToken },
          // 先走同源 HTTPS 轮询再升级 WebSocket：部分代理/网络只放行 HTTPS，直接连 WSS 会误报联机不可用。
          transports: ['polling', 'websocket'],
          tryAllTransports: true,
          reconnection: true,
          reconnectionDelay: 600,
          reconnectionAttempts: 20,
        });
        socketRef.current = socket;

        let restored = false;
        socket.on('disconnect', () => {
          restored = false;
          setConnected(false);
          resetTable();
        });
        socket.on('connect_error', () => {
          setConnection(state => (state === 'ready' ? state : 'error'));
          setError('暂时连不上，请检查网络后重试');
        });
        socket.on('session.ready', () => {
          setConnected(true);
          // 重连时服务端先恢复绑定，再发 session.ready。离线期间房间可能已被解散。
          if (roomRef.current && !restored) {
            void recoverFromTimeout();
          }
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
            setError('请重新进入联机大厅');
          }
        });
        socket.on('session.revoked', () => {
          setRoomBoth(null);
          showToast('你在另一个页面打开了游戏，请去那里继续玩');
        });
        socket.on('room.updated', (payload: { data?: { room?: RoomView; turnClock?: MultiplayerGameView['turnClock'] } }) => {
          const next = payload?.data?.room;
          if (!next || !next.members.some(member => member.playerId === current.guestId)) return;
          restored = true;
          setRoomBoth(next);
          const clock = payload.data?.turnClock;
          if (roomRef.current === next && clock && clock.gameId === viewRef.current?.gameId
            && clock.stateVersion === viewRef.current.stateVersion) setTurnClock(clock);
        });
        socket.on('room.dissolved', (payload: { data?: { room?: RoomView } }) => {
          if (payload?.data?.room) setRoomBoth(payload.data.room);
          showToast('房间已解散');
        });
        socket.on('room.closed', (payload: { data?: { room?: RoomView } }) => {
          if (payload?.data?.room) setRoomBoth(payload.data.room);
        });
        socket.on('room.removed', () => {
          setRoomBoth(null);
          showToast('你已被移出房间');
          navigate('/multiplayer', { replace: true });
        });
        // room.updated 已包含同一版本的投票，单独的 vote.updated 不可覆盖更新的房间。
        const receive = (payload: { data?: MultiplayerGameView }) => {
          const next = payload?.data;
          if (!next || disposed) return;
          // 同一个 Socket 批次可含多次连续动作，逐版本提交给牌桌的布局副作用。
          flushSync(() => acceptView(next));
        };
        socket.on('game.view', receive);
        socket.on('game.final_view', receive);
        socket.on('game.ended', (payload: { data?: GameEndedPayload }) => {
          const end = payload?.data;
          if (!end || end.room.roomId !== roomRef.current?.roomId
            || end.gameId !== viewRef.current?.gameId) return;
          setRoomBoth(end.room);
          setEnded(end);
        });
        socket.on('server.time', (payload: { now?: number }) => {
          if (typeof payload?.now === 'number') setServerOffset(payload.now - Date.now());
        });
      } catch (err) {
        if (disposed) return;
        setConnection('error');
        setError(err instanceof MultiplayerApiError ? err.message : '暂时进不了大厅，请再试一次');
      }
    };

    void boot();
    return () => {
      disposed = true;
      epoch.current++;
      window.clearTimeout(toastTimer.current);
      socket?.close();
      socketRef.current = null;
    };
  }, [acceptView, recoverFromTimeout, resetTable, setRoomBoth, showToast]);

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
    if (!connected || !room || room.status !== 'playing' || view || syncing) return;
    const generation = epoch.current;
    const key = [generation, room.roomId, room.roomVersion].join(':');
    if (syncedForRef.current === key) return;
    syncedForRef.current = key;
    void emit('room.sync').then(ack => {
      if (generation !== epoch.current || viewRef.current) return;
      if (!applySync(ack)) void recoverFromTimeout();
    });
  }, [connected, room, view, emit, syncing, applySync, recoverFromTimeout]);

  // 终局通知与个人终局视图分开发送。断包时允许显示房间的权威摘要。
  useEffect(() => {
    if (room?.status !== 'finished' || finalView || !view) return;
    const timer = window.setTimeout(finishIntro, SYNC_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [room?.status, finalView, view, finishIntro]);

  const me = session?.guestId ?? '';

  const submitEntry = (kind: 'create' | 'join', task: () => Promise<void>) => {
    if (busy || !connected) return;
    void runOnce('room.entry', async () => {
      setEntryError('');
      setPendingEntry(kind);
      try {
        await task();
      } finally {
        setPendingEntry(undefined);
      }
    });
  };

  const createRoom = useCallback(async () => {
    saveNickname(nickname);
    setBusy(true);
    try {
      const ack = await emit('room.create', {
        targetPlayerCount: target,
        nickname: nickname.trim() || undefined,
      });
      if (!ack.ok && ack.code !== 'TIMEOUT') setEntryError(ack.message ?? '创建房间失败');
      if (handleAck(ack, true)) {
        applyRoomAck(ack);
      }
    } finally {
      setBusy(false);
    }
  }, [applyRoomAck, emit, handleAck, nickname, target]);

  const joinRoom = useCallback(async () => {
    const code = codeInput.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      showToast('请输入六位房间号');
      return;
    }
    saveNickname(nickname);
    setBusy(true);
    try {
      const ack = await emit('room.join', { roomCode: code, nickname: nickname.trim() || undefined });
      if (!ack.ok && ack.code !== 'TIMEOUT') setEntryError(ack.message ?? '加入房间失败');
      if (handleAck(ack, true)) applyRoomAck(ack);
    } finally {
      setBusy(false);
    }
  }, [applyRoomAck, codeInput, emit, handleAck, nickname, showToast]);

  const confirmInviteJoin = useCallback(async () => {
    if (!invitePrompt) return;
    const trimmed = nickname.trim();
    if (trimmed && validateNickname(trimmed)) {
      setJoinError(validateNickname(trimmed)!.detail!);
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
      if (!handleAck(ack, true)) {
        if (ack.code !== 'TIMEOUT') setJoinError(ack.message ?? '加入房间失败');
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
        if (handleAck(ack)) applyRoomAck(ack);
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
        if (roomRef.current?.status !== 'voting') return;
        showToast('已发起解散投票，请等大家投完票');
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
      if (!current || current !== view || current.phase !== 'playing' || current.isSpectator
        || current.eliminated || roomRef.current?.status !== 'playing'
        || !connected || busy || syncing || actionRef.current) return false;
      if ((action.type === 'PLAY_CARD' || action.type === 'DRAW_CARD') && !current.canAct) return false;
      actionRef.current = current;
      setSending(true);
      void emit('game.action', {
        baseStateVersion: current.stateVersion,
        action,
      }).then(async ack => {
        if (actionRef.current !== current) return;
        if (handleAck(ack) && viewRef.current?.stateVersion === current.stateVersion) {
          // ACK 本身不解锁旧版本，也不产生动画。广播缺失时主动读回权威视图。
          await recoverFromTimeout();
        }
        if (actionRef.current === current) {
          actionRef.current = null;
          setSending(false);
        }
      });
      return true;
    },
    [view, connected, busy, syncing, emit, handleAck, recoverFromTimeout],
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
      <div className="bc-page clay" style={{ maxWidth: 560 }}>
        <section className="panel">
          <h1 className="bc-title">联机不可用</h1>
          <p role="alert" className="hint" style={{ margin: '12px 0' }}>
            {error || '暂时连不上，请稍后再试'}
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
      <div className="bc-page clay" style={{ maxWidth: 560 }}>
        <section className="panel">
          <Loading label="正在进入大厅" />
          <div className="bc-btn-row" style={{ marginTop: 12 }}>
            <Button variant="ghost" size="sm" onClick={backHome}>
              返回首页
            </Button>
          </div>
        </section>
      </div>
    );
  }

  const finishing = room?.status === 'finished' && view && !introDone;
  const result = room?.lastGame ?? ended?.result;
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
      {!connected && room && (room.status === 'finished' || (!view && (room.status === 'playing' || room.status === 'voting'))) ? (
        <div style={{ position: 'sticky', top: 0, zIndex: 50 }}>
          <Banner tone="error" role="alert">
            掉线了，正在重新连接…
          </Banner>
        </div>
      ) : null}

      {!room && invitePrompt ? (
        <section className="bc-page clay" style={{ maxWidth: 560 }}>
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
                disabled={busy}
                aria-invalid={!!joinError}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !event.repeat && !event.nativeEvent.isComposing) {
                    submitEntry('join', confirmInviteJoin);
                  }
                }}
                value={nickname}
                maxLength={16}
                placeholder="留空则自动生成"
                onChange={event => {
                  setNickname(event.target.value);
                  nicknameRef.current = event.target.value;
                  if (joinError) setJoinError('');
                }}
              />
              <span className="hint">2–8个汉字或4–16个英文、数字，可含下划线；汉字计2，其余计1，留空自动生成。</span>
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
                onClick={() => submitEntry('join', confirmInviteJoin)}
              >
                加入房间
              </Button>
              <Button variant="muted" disabled={busy} onClick={cancelInvite}>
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
          pendingEntry={pendingEntry}
          entryError={entryError}
          onNickname={value => {
            setEntryError('');
            setNickname(value);
            nicknameRef.current = value;
          }}
          onCode={value => { setEntryError(''); setCodeInput(value); }}
          onTarget={value => { setEntryError(''); setTarget(value); }}
          onCreate={() => submitEntry('create', createRoom)}
          onJoin={() => submitEntry('join', joinRoom)}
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

      {room && (room.status === 'playing' || room.status === 'voting' || finishing) ? (
        view ? (
          <TableScreen
            key={view.gameId}
            view={view}
            meta={{
              roomCode: room.roomCode,
              busy: busy || syncing || !connected || room.status === 'finished',
              actionPending: sending,
              snapshot,
              dealOnMount,
              finishing: Boolean(finishing),
              onIntroDone: finishIntro,
              spectator: view.isSpectator || view.eliminated,
              ownerPlayerId: room.ownerPlayerId,
              reconnecting: !connected,
              serverOffset,
              turnClock,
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
        ) : vote ? (
          <section className="bc-page clay">
            <h1 className="bc-title">解散投票进行中</h1>
            {vote.entries.map(entry => (
              <p key={entry.playerId}>{room.members.find(member => member.playerId === entry.playerId)?.nickname}
                {entry.choice === 'pending' ? ' 等待投票' : entry.choice === 'approve' ? ' 同意' : ' 拒绝'}
              </p>
            ))}
            {vote.entries.some(entry => entry.playerId === me && entry.choice === 'pending') && (
              <div className="modal__actions">
                <Button disabled={busy || !connected} onClick={() => void castVote('approve')}>同意解散</Button>
                <Button disabled={busy || !connected} onClick={() => void castVote('reject')}>拒绝解散</Button>
              </div>
            )}
          </section>
        ) : (
          <div className="bc-page clay" style={{ maxWidth: 560 }}>
            <section className="panel">
              <Loading label="正在回到牌桌" />
            </section>
          </div>
        )
      ) : null}

      {room?.status === 'finished' && !finishing ? (
        finalView ? (
          <ResultScreen
            view={finalView}
            roomCode={room.roomCode}
            multiplayer
            busy={busy}
            disconnected={!connected}
            disqualified={result?.winnerDisqualified}
            abandoned={result?.outcome === 'abandoned'}
            onRestart={() => void rematch()}
            onReturnRoom={() => void rematch()}
            onLobby={() => void leaveRoom()}
            onHome={backHome}
          />
        ) : (
          <div className="bc-page clay" style={{ maxWidth: 560 }}>
            <section className="panel">
              <h1 className="bc-title">{result?.outcome === 'abandoned' ? '对局中止' : '对局结束'}</h1>
              {result?.winnerDisqualified && <p>胜者离线，本局不计胜利</p>}
              <p role="status" className="hint">暂未收到完整结算，以下仅展示房间结果。</p>
              <p className="hint" style={{ margin: '8px 0 16px' }}>
                获胜者：
                {room.members.find(member => member.playerId === result?.winnerPlayerId)?.nickname ?? (result?.outcome === 'abandoned' ? '无' : '胜者信息暂不可用')}
              </p>
              <div className="modal__actions">
                <Button variant="primary" loading={busy} disabled={!connected} onClick={() => void rematch()}>
                  再来一局
                </Button>
                <Button onClick={() => void leaveRoom()} disabled={busy}>返回大厅</Button>
                <Button variant="ghost" onClick={backHome}>
                  返回首页
                </Button>
              </div>
            </section>
          </div>
        )
      ) : null}

      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </>
  );
}
