import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GameEngine,
  SNAPSHOT_SCHEMA_VERSION,
  getGameView,
  type GameAction,
  type GameView,
} from '@bombcat/game-core';
import { HomeScreen, type SavedGameSummary } from './screens/HomeScreen';
import { RoomScreen } from './screens/RoomScreen';
import { TableScreen, type PlayExtras } from './screens/TableScreen';
import { ResultScreen } from './screens/ResultScreen';
import { DemoScreen } from './screens/DemoScreen';
import { RulesScreen } from './screens/RulesScreen';
import { DesignSystemPage } from './design/DesignSystemPage';
import { PrototypeApp } from './prototype/PrototypeApp';
import { MultiplayerApp } from './multiplayer/MultiplayerApp';
import { clearSnapshot, loadSnapshot, saveSnapshot, type GameSnapshot, type SnapshotConfig } from './storage';
import { createSecureSeed } from './seed';
import { navigate, useRoute } from './router';

type PlayerCount = 2 | 3 | 4 | 5;
type RoomConfig = SnapshotConfig;

const ME = 'p1';
const BOT_NAMES = ['小橘', '奶盖', '芝麻', '豆包', '布丁'];

function newActionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `act-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function stageOf(view: GameView): 'waiting' | 'table' | 'result' {
  if (view.phase === 'playing') return 'table';
  if (view.phase === 'finished') return 'result';
  return 'waiting';
}

export function App() {
  const route = useRoute();
  const engineRef = useRef<GameEngine | null>(null);
  const configRef = useRef<RoomConfig>({ count: 4, name: '我', startSeat: 1 });
  const [view, setView] = useState<GameView | null>(null);
  const [dealing, setDealing] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const finishIntro = useCallback(() => setFinishing(false), []);
  const [toast, setToast] = useState('');
  const [stuck, setStuck] = useState(false);
  const [botError, setBotError] = useState('');
  const [savedSnapshot, setSavedSnapshot] = useState<GameSnapshot | null>(() => loadSnapshot());

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(current => (current === message ? '' : current)), 3200);
  }, []);

  const refresh = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const next = getGameView(engine, ME);
    setFinishing(next.phase === 'finished');
    setView(next);
  }, []);

  const apply = useCallback(
    (action: GameAction): boolean => {
      const engine = engineRef.current;
      if (!engine) return false;
      const result = engine.apply(action, newActionId());
      if (!result.ok) {
        showToast(result.error ?? '操作失败');
        return false;
      }
      setToast('');
      setDealing(action.type === 'START_GAME');
      refresh();
      return true;
    },
    [refresh, showToast],
  );

  const createRoom = useCallback(
    (count: PlayerCount, name: string, seed: number | undefined, startSeat = 1, quickStart = false) => {
      const seat = Math.min(Math.max(1, startSeat), count);
      let resolvedSeed: number;
      try {
        // 单机权威种子：有指定值就沿用，否则用浏览器安全随机源生成；不可用时报错，不降级。
        resolvedSeed = seed ?? createSecureSeed();
      } catch {
        showToast('没能开局，请刷新后再试');
        return;
      }
      let engine: GameEngine;
      try {
        engine = GameEngine.createRoom({ targetPlayerCount: count, hostName: name, seed: resolvedSeed });
        if (quickStart) {
          const actions: GameAction[] = BOT_NAMES.filter(bot => bot !== name)
            .slice(0, count - 1)
            .map(bot => ({ type: 'JOIN_ROOM', isBot: true, name: bot }));
          actions.push({ type: 'SET_READY', playerId: ME, ready: true }, { type: 'START_GAME', playerId: ME });
          for (const action of actions) {
            const result = engine.apply(action, newActionId());
            if (!result.ok) throw new Error(result.error ?? '无法开始游戏');
          }
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '无法创建对局');
        return;
      }
      engineRef.current = engine;
      configRef.current = { count, name, seed: resolvedSeed, startSeat: seat };
      setStuck(false);
      setBotError('');
      setView(getGameView(engine, ME));
      setDealing(quickStart);
      navigate(quickStart ? '/solo/table' : '/solo/waiting');
    },
    [showToast],
  );

  const restoreSaved = useCallback((): boolean => {
    const saved = loadSnapshot();
    if (!saved) return false;
    try {
      // 单机存档与快照 Schema 是两种格式：按存档记录的快照版本显式包装后交给恢复入口校验。
      const restored = GameEngine.restore({
        schemaVersion: saved.snapshotSchemaVersion,
        gameId: saved.state.gameId,
        roomId: saved.state.roomId,
        state: saved.state,
      });
      engineRef.current = restored;
      configRef.current = saved.config;
      const nextView = getGameView(restored, ME);
      setStuck(false);
      setBotError('');
      setView(nextView);
      return true;
    } catch {
      // 恢复失败不改动本地存档，避免用户进度被静默删除。
      showToast('上局进度打不开了，请重新开局');
      return false;
    }
  }, [showToast]);

  // 直接访问 /solo/* 时从本地存档恢复；没有可恢复对局则回到首页。
  useEffect(() => {
    if (route.name !== 'solo' || engineRef.current) return;
    if (restoreSaved()) return;
    showToast('没找到上局进度，请开一局新游戏');
    navigate('/', { replace: true });
  }, [route.name, restoreSaved, showToast]);

  // 路由阶段与本地对局状态保持一致，地址栏不会停留在与当前阶段不符的路径。
  useEffect(() => {
    if (route.name !== 'solo' || !view) return;
    if (finishing && route.stage === 'table' && view.phase === 'finished') {
      const timer = window.setTimeout(finishIntro, 6500);
      return () => window.clearTimeout(timer);
    }
    const stage = stageOf(view);
    if (route.stage !== stage) {
      navigate(`/solo/${stage}`, { replace: true });
    }
  }, [route, view, finishing, finishIntro]);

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

  // 模拟玩家只在单机牌桌推进，离开该路由后停止，避免后台空转。
  useEffect(() => {
    if (route.name !== 'solo' || route.stage !== 'table') return;
    if (!view || view.phase !== 'playing' || stuck || botError) return;
    const engine = engineRef.current;
    if (!engine) return;
    const step = engine.planBotStep();
    if (!step) return;
    const timer = window.setTimeout(() => {
      setDealing(false);
      const result = engine.apply(step.action, newActionId());
      if (!result.ok) {
        setBotError('电脑没能出牌');
        setStuck(true);
        return;
      }
      refresh();
    }, dealing ? 1900 : 1050);
    return () => window.clearTimeout(timer);
  }, [route, view, stuck, botError, refresh, dealing]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const joinBot = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const players = engine.snapshot().players;
    const name = BOT_NAMES.find(n => !players.some(p => p.name === n));
    if (!apply({ type: 'JOIN_ROOM', isBot: true, name: name ?? '电脑' })) return;
    const preferredSeat = configRef.current.startSeat;
    const state = engine.snapshot();
    if (preferredSeat <= 1 || state.startPlayerId) return;
    const target = state.players.find(p => p.seat === preferredSeat);
    if (target) {
      apply({ type: 'SET_START_PLAYER', playerId: ME, startPlayerId: target.id });
    }
  }, [apply]);

  const backHome = useCallback(() => {
    engineRef.current = null;
    setDealing(false);
    setFinishing(false);
    setView(null);
    setStuck(false);
    setBotError('');
    navigate('/');
  }, []);

  const continueSaved = useCallback(() => {
    if (!restoreSaved()) return;
    const engine = engineRef.current;
    if (!engine) return;
    navigate(`/solo/${stageOf(getGameView(engine, ME))}`);
  }, [restoreSaved]);

  const forgetSave = useCallback(() => {
    clearSnapshot();
    setSavedSnapshot(null);
    showToast('上局进度已删除');
  }, [showToast]);

  const restart = useCallback(() => {
    const config = configRef.current;
    const winnerSeat = view?.winnerPlayerId
      ? view.players.find(p => p.id === view.winnerPlayerId)?.seat ?? 1
      : config.startSeat;
    createRoom(config.count, config.name, config.seed, winnerSeat);
  }, [createRoom, view]);

  const returnToRoom = useCallback(() => {
    const config = configRef.current;
    const engine = engineRef.current;
    const snapshot = engine?.snapshot();
    const winnerSeat = snapshot?.winnerPlayerId
      ? snapshot.players.find(p => p.id === snapshot.winnerPlayerId)?.seat ?? 1
      : config.startSeat;
    let next: GameEngine;
    try {
      next = GameEngine.createRoom({
        targetPlayerCount: config.count,
        hostName: config.name,
        // 续开新局沿用本局已确定的种子，保留可复现性。
        seed: config.seed ?? createSecureSeed(),
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '无法创建对局');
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
    navigate('/solo/waiting');
  }, [showToast]);

  const savedGame: SavedGameSummary | null = savedSnapshot
    ? {
        playerCount: savedSnapshot.config.count,
        turnNumber: savedSnapshot.state.turnNumber,
        savedAt: savedSnapshot.savedAt,
      }
    : null;

  const soloMeta = {
    onTurnTimeout: () => {
      const current = engineRef.current?.snapshot();
      if (!current || current.gameId !== view?.gameId || current.stateVersion !== view.stateVersion
        || current.currentPlayerId !== ME || current.pending || !view.canAct) return;
      if (apply({ type: 'DRAW_CARD', playerId: ME })) showToast('回合超时，已自动抽牌');
    },
    roomCode: view?.roomId,
    leaveLabel: '退出对局',
    dealOnMount: dealing,
    finishing,
    onIntroDone: finishIntro,
    onLeave: backHome,
  };

  return (
    <div className="app">
      {botError ? (
        <div style={{ position: 'sticky', top: 0, zIndex: 50 }}>
          <div className="clay banner banner--error" role="alert">
            <span>{botError}。对局已暂停，进度已保存。</span>
            <div className="banner__actions">
              <button
                type="button"
                className="btn btn--tiny"
                onClick={() => {
                  setBotError('');
                  setStuck(false);
                }}
              >
                重试
              </button>
              <button type="button" className="btn btn--tiny" onClick={backHome}>
                返回首页
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {route.name === 'home' ? (
        <HomeScreen
          savedGame={savedGame}
          onCreate={(count, name, seed) => createRoom(count, name, seed, 1, true)}
          onContinue={continueSaved}
          onForgetSave={forgetSave}
          onJoinCode={code => navigate(`/room/${code}`)}
          onMultiplayer={() => navigate('/multiplayer')}
          onRulesPage={() => navigate('/rules')}
          onDemo={() => navigate('/demo')}
        />
      ) : null}

      {route.name === 'rules' ? <RulesScreen onBack={() => navigate('/')} /> : null}

      {route.name === 'demo' ? <DemoScreen onBack={() => navigate('/')} /> : null}

      {route.name === 'design' ? <DesignSystemPage onBack={() => navigate('/')} /> : null}

      {route.name === 'preview' ? <PrototypeApp onExit={() => navigate('/')} /> : null}

      {route.name === 'multiplayer' || route.name === 'room' ? (
        <MultiplayerApp
          initialCode={route.name === 'room' ? route.code : undefined}
          onExit={() => navigate('/')}
        />
      ) : null}

      {route.name === 'solo' && view ? (
        route.stage === 'waiting' ? (
          <RoomScreen
            view={view}
            onJoinBot={joinBot}
            onToggleReady={() => apply({ type: 'SET_READY', playerId: ME, ready: !view.myReady })}
            onStart={() => apply({ type: 'START_GAME', playerId: ME })}
            onBack={backHome}
          />
        ) : route.stage === 'table' ? (
          <TableScreen
            view={view}
            meta={soloMeta}
            onPlay={(cardIds: string[], extras: PlayExtras) =>
              apply({ type: 'PLAY_CARD', playerId: ME, cardIds, ...extras })}
            onDraw={() => apply({ type: 'DRAW_CARD', playerId: ME })}
            onCounter={useNope => apply({ type: 'RESPOND_COUNTER', playerId: ME, useNope })}
            onFavorGive={cardId => apply({ type: 'CHOOSE_FAVOR_CARD', playerId: ME, cardId })}
            onResolveBomb={useDefuse => apply({ type: 'RESOLVE_BOMB', playerId: ME, useDefuse })}
            onInsertBomb={index => apply({ type: 'CHOOSE_BOMB_INSERT', playerId: ME, index })}
            onAckFuture={() => apply({ type: 'ACK_SEE_FUTURE', playerId: ME })}
          />
        ) : (
          <ResultScreen
            view={view}
            onRestart={restart}
            onReturnRoom={returnToRoom}
            onHome={backHome}
          />
        )
      ) : null}

      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
  );
}
