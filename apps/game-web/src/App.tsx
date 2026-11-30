import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GameEngine,
  SNAPSHOT_SCHEMA_VERSION,
  getGameView,
  type GameAction,
  type GameView,
} from '@bombcat/game-core';
import { HomeScreen } from './screens/HomeScreen';
import { RoomScreen } from './screens/RoomScreen';
import { TableScreen, type PlayExtras } from './screens/TableScreen';
import { ResultScreen } from './screens/ResultScreen';
import { DemoScreen } from './screens/DemoScreen';
import { MultiplayerApp } from './multiplayer/MultiplayerApp';
import {
  loadSnapshot,
  saveSnapshot,
  type GameSnapshot,
  type SnapshotConfig,
} from './storage';
import { createSecureSeed } from './seed';

type Screen = 'home' | 'room' | 'table' | 'result' | 'demo' | 'multiplayer';
type PlayerCount = 2 | 3 | 4 | 5;
type RoomConfig = SnapshotConfig;

const ME = 'p1';

function newActionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `act-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function screenFor(view: GameView): Screen {
  if (view.phase === 'playing') return 'table';
  if (view.phase === 'finished') return 'result';
  return 'room';
}

function initialScreen(): Screen {
  const query = new URLSearchParams(window.location.search);
  if (query.get('room')) return 'multiplayer';
  if (/\/room\/[A-HJ-NP-Z2-9]{6}\/?$/i.test(window.location.pathname)) return 'multiplayer';
  return 'home';
}

export function App() {
  const engineRef = useRef<GameEngine | null>(null);
  const configRef = useRef<RoomConfig>({ count: 4, name: '我', startSeat: 1 });
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [view, setView] = useState<GameView | null>(null);
  const [toast, setToast] = useState('');
  const [stuck, setStuck] = useState(false);
  const [botError, setBotError] = useState('');
  const [savedSnapshot, setSavedSnapshot] = useState<GameSnapshot | null>(() => loadSnapshot());

  const refresh = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setView(getGameView(engine, ME));
  }, []);

  const apply = useCallback((action: GameAction): boolean => {
    const engine = engineRef.current;
    if (!engine) return false;
    const result = engine.apply(action, newActionId());
    if (!result.ok) {
      setToast(result.error ?? '操作失败');
      return false;
    }
    setToast('');
    refresh();
    return true;
  }, [refresh]);

  const createRoom = useCallback(
    (count: PlayerCount, name: string, seed: number | undefined, startSeat = 1) => {
      const seat = Math.min(Math.max(1, startSeat), count);
      let resolvedSeed: number;
      try {
        // 单机权威种子：玩家填了就用填的，否则用浏览器安全随机源生成；不可用时报错，不降级。
        resolvedSeed = seed ?? createSecureSeed();
      } catch (err) {
        const reason = err instanceof Error ? err.message : '无法生成对局种子';
        setToast(reason);
        return;
      }
      let engine: GameEngine;
      try {
        engine = GameEngine.createRoom({
          targetPlayerCount: count,
          hostName: name,
          seed: resolvedSeed,
        });
      } catch (err) {
        const reason = err instanceof Error ? err.message : '无法创建对局';
        setToast(reason);
        return;
      }
      engineRef.current = engine;
      configRef.current = { count, name, seed: resolvedSeed, startSeat: seat };
      setStuck(false);
      setBotError('');
      setView(getGameView(engine, ME));
      setScreen('room');
    },
    [],
  );

  useEffect(() => {
    setScreen((prev) => {
      if (!view) return prev;
      if (view.phase === 'playing') return 'table';
      if (view.phase === 'finished') return 'result';
      return prev;
    });
  }, [view?.phase]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !view) return;
    const snapshot: GameSnapshot = {
      version: 2,
      savedAt: new Date().toISOString(),
      config: configRef.current,
      snapshotSchemaVersion: SNAPSHOT_SCHEMA_VERSION,
      state: engine.snapshot(),
    };
    saveSnapshot(snapshot);
    setSavedSnapshot(snapshot);
  }, [view]);

  useEffect(() => {
    if (!view || view.phase !== 'playing' || stuck || botError || screen === 'demo') return;
    const engine = engineRef.current;
    if (!engine) return;
    const step = engine.planBotStep();
    if (!step) return;
    const timer = setTimeout(() => {
      const result = engine.apply(step.action, newActionId());
      if (!result.ok) {
        setBotError(`模拟玩家操作失败：${result.error ?? '未知错误'}`);
        setStuck(true);
        setToast('');
        return;
      }
      refresh();
    }, 620);
    return () => clearTimeout(timer);
  }, [view, stuck, botError, screen, refresh]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const joinBot = useCallback(() => {
    if (!apply({ type: 'JOIN_ROOM', isBot: true, name: '' })) return;
    const engine = engineRef.current;
    if (!engine) return;
    const preferredSeat = configRef.current.startSeat;
    const state = engine.snapshot();
    if (preferredSeat <= 1 || state.startPlayerId) return;
    const target = state.players.find((p) => p.seat === preferredSeat);
    if (target) {
      apply({ type: 'SET_START_PLAYER', playerId: ME, startPlayerId: target.id });
    }
  }, [apply]);

  const backHome = () => {
    engineRef.current = null;
    setView(null);
    setStuck(false);
    setBotError('');
    setScreen('home');
  };

  const continueSaved = useCallback(() => {
    if (!savedSnapshot) return;
    let restored: GameEngine;
    try {
      // 单机存档与快照 Schema 是两种格式，这里按存档记录的快照版本显式构造包装并交给恢复入口校验。
      // 旧存档记录为版本 1，由 game-core 的 V1 → V2 迁移升级，不使用旧字段冒充当前版本。
      restored = GameEngine.restore({
        schemaVersion: savedSnapshot.snapshotSchemaVersion,
        gameId: savedSnapshot.state.gameId,
        roomId: savedSnapshot.state.roomId,
        state: savedSnapshot.state,
      });
    } catch (err) {
      // 恢复失败不改动本地存档，避免用户进度被静默删除。
      const reason = err instanceof Error ? err.message : '存档无法安全恢复';
      setToast(`本地存档无法恢复：${reason}`);
      return;
    }
    engineRef.current = restored;
    configRef.current = savedSnapshot.config;
    const nextView = getGameView(restored, ME);
    setStuck(false);
    setBotError('');
    setToast('');
    setView(nextView);
    setScreen(screenFor(nextView));
  }, [savedSnapshot]);

  const restart = () => {
    const config = configRef.current;
    const winnerSeat = view?.winnerPlayerId
      ? view.players.find((p) => p.id === view.winnerPlayerId)?.seat ?? 1
      : 1;
    createRoom(config.count, config.name, config.seed, winnerSeat);
  };

  const returnToRoom = useCallback(() => {
    const config = configRef.current;
    const engine = engineRef.current;
    const winnerSeat = engine?.snapshot().winnerPlayerId
      ? engine
          .snapshot()
          .players.find((p) => p.id === engine.snapshot().winnerPlayerId)?.seat ?? 1
      : 1;
    let next: GameEngine;
    try {
      next = GameEngine.createRoom({
        targetPlayerCount: config.count,
        hostName: config.name,
        // 续开新局沿用本局已确定的种子，保留可复现性；config.seed 在创建房间时已解析为具体值。
        seed: config.seed ?? createSecureSeed(),
      });
    } catch (err) {
      // 安全随机源不可用或种子非法时明确提示，不静默降级到可预测随机数。
      setToast(err instanceof Error ? err.message : '无法创建对局');
      return;
    }
    for (let seat = 2; seat <= config.count; seat += 1) {
      next.apply({ type: 'JOIN_ROOM', isBot: true, name: '', playerId: `p${seat}` }, newActionId());
    }
    if (winnerSeat > 1) {
      next.apply({ type: 'SET_START_PLAYER', playerId: ME, startPlayerId: `p${winnerSeat}` }, newActionId());
    }
    engineRef.current = next;
    configRef.current = { ...config, startSeat: winnerSeat };
    setStuck(false);
    setBotError('');
    setView(getGameView(next, ME));
    setScreen('room');
  }, []);

  const retryBots = () => {
    setBotError('');
    setStuck(false);
  };

  return (
    <div className="app">
      {botError ? (
        <div className="banner banner--error" role="alert">
          <span>{botError}。对局已暂停，进度已保存到本地。</span>
          <div className="banner__actions">
            <button type="button" className="btn btn--tiny" onClick={retryBots}>
              重试
            </button>
            <button type="button" className="btn btn--tiny" onClick={backHome}>
              返回首页
            </button>
          </div>
        </div>
      ) : null}

      {screen === 'home' ? (
        <HomeScreen
          onCreate={createRoom}
          onDemo={() => setScreen('demo')}
          onMultiplayer={() => setScreen('multiplayer')}
          hasSavedGame={Boolean(savedSnapshot)}
          onContinue={continueSaved}
        />
      ) : null}

      {screen === 'multiplayer' ? <MultiplayerApp onExit={backHome} /> : null}

      {screen === 'demo' ? <DemoScreen onBack={backHome} /> : null}

      {screen === 'room' && view ? (
        <RoomScreen
          view={view}
          onJoinBot={joinBot}
          onToggleReady={() => apply({ type: 'SET_READY', playerId: ME, ready: !view.myReady })}
          onStart={() => apply({ type: 'START_GAME', playerId: ME })}
          onBack={backHome}
        />
      ) : null}

      {screen === 'table' && view ? (
        <TableScreen
          view={view}
          onPlay={(cardIds: string[], extras: PlayExtras) =>
            apply({ type: 'PLAY_CARD', playerId: ME, cardIds, ...extras })}
          onDraw={() => apply({ type: 'DRAW_CARD', playerId: ME })}
          onCounter={(useNope) => apply({ type: 'RESPOND_COUNTER', playerId: ME, useNope })}
          onFavorGive={(cardId) => apply({ type: 'CHOOSE_FAVOR_CARD', playerId: ME, cardId })}
          onResolveBomb={(useDefuse) => apply({ type: 'RESOLVE_BOMB', playerId: ME, useDefuse })}
          onInsertBomb={(index) => apply({ type: 'CHOOSE_BOMB_INSERT', playerId: ME, index })}
          onAckFuture={() => apply({ type: 'ACK_SEE_FUTURE', playerId: ME })}
        />
      ) : null}

      {screen === 'result' && view ? (
        <ResultScreen
          view={view}
          onRestart={restart}
          onReturnRoom={returnToRoom}
          onHome={backHome}
        />
      ) : null}

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}
