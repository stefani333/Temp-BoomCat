/**
 * 联机牌桌的 Canvas 容器。
 *
 * 职责：
 * - 把 GameView 收敛成 TableScene（隐藏信息在 buildScene 中已被裁剪）
 * - 用 AnimMeta 队列驱动画面与音效
 * - 处理 Canvas 指针命中，转为选择/抽牌回调
 * 不订阅 socket、不读取引擎、不修改任何游戏状态。
 */

import { useCallback, useLayoutEffect, useRef, useSyncExternalStore, type MouseEvent } from 'react';
import type { GameView } from '@bombcat/game-core';
import { AudioScheduler } from '../visual/anim/audio';
import { bgmUrl } from '../visual/assets';
import { AnimationQueue } from '../visual/anim/lifecycle';
import { createAnimMeta } from '../visual/anim/meta';
import { visualSettings } from '../visual/settings';
import { planAnimations } from './animAdapter';
import { loadAtlas } from './canvas/atlas';
import { TableRenderer } from './canvas/renderer';
import { buildScene, cardKey } from './canvas/scene';

export interface TableCanvasProps {
  view: GameView;
  selectedIds: readonly string[];
  onToggleCard: (cardId: string) => void;
  onDraw: () => void;
  themeId?: number;
  dealOnMount?: boolean;
  disabled?: boolean;
  onDiscard?: () => void;
  insertIndex?: number;
  onRevealPending?: (version: number | null) => void;
  onIntroDone?: () => void;
  isSpectator?: boolean;
  offlinePlayerIds?: readonly string[];
}

export function TableCanvas({
  view,
  selectedIds,
  onToggleCard,
  onDraw,
  disabled = false,
  onDiscard,
  onRevealPending,
  insertIndex,
  onIntroDone,
  themeId = 0,
  dealOnMount = false,
  isSpectator = false,
  offlinePlayerIds = [],
}: TableCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<TableRenderer | null>(null);
  const queueRef = useRef<AnimationQueue | null>(null);
  const musicRef = useRef<HTMLAudioElement | null>(null);
  const audioRef = useRef<AudioScheduler | null>(null);
  const prevViewRef = useRef<GameView | null>(null);
  const reveal = useRef<string | null>(null);
  const lastEffectKey = useRef<string | null>(null);
  const settings = useSyncExternalStore(visualSettings.subscribe, visualSettings.get, visualSettings.get);

  // 初始化渲染器、动画队列与音频调度器；卸载时统一清理 RAF、队列与音频
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: TableRenderer;
    try {
      renderer = new TableRenderer(canvas, loadAtlas(() => renderer.renderNow()));
    } catch {
      return;
    }
    const audio = new AudioScheduler({ muted: !!settings.muted || !!settings.effectsMuted, lowFx: settings.lowFx });
    const finishCue = (event: { id: string }) => {
      audio.cancelAnimation(event.id);
      if (reveal.current === event.id) {
        reveal.current = null;
        onRevealPending?.(null);
      }
    };
    const queue = new AnimationQueue({
      onStart: (meta) => audio.startAnimation(meta),
      onComplete: (meta) => {
        finishCue(meta);
        if (meta.type === 'win') onIntroDone?.();
      },
      onCancel: finishCue,
    });
    renderer.setSettings({ lowFx: settings.lowFx, flash: settings.flash });
    renderer.setTheme(themeId);
    renderer.setFrameHook((now) => {
      queue.update(now);
      const current = queue.current;
      const effectKey = current ? `${current.meta.id}:${current.progress.toFixed(4)}` : null;
      if (effectKey !== lastEffectKey.current) {
        lastEffectKey.current = effectKey;
        renderer.setEffect(current ? { meta: current.meta, progress: current.progress } : null);
      }
    });

    rendererRef.current = renderer;
    queueRef.current = queue;
    audioRef.current = audio;

    const host = canvas.parentElement ?? canvas;
    const gesture = () => audio.retryAfterGesture();
    document.addEventListener('click', gesture, true);
    document.addEventListener('keydown', gesture, true);
    const resize = () => {
      const rect = host.getBoundingClientRect();
      if (renderer.resize(rect.width, rect.height) && !document.hidden) renderer.renderNow();
    };
    const hide = () => {
      renderer.stop();
      queue.cancelAll();
      audio.cancelAll();
      renderer.setEffect(null);
      lastEffectKey.current = null;
      if (prevViewRef.current?.phase === 'finished') onIntroDone?.();
    };
    const resume = () => {
      if (document.hidden) return hide();
      resize();
      renderer.start();
    };
    resume();
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', resume);
    window.addEventListener('resize', resize);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(resize);
      observer.observe(host);
    }

    return () => {
      document.removeEventListener('click', gesture, true);
      document.removeEventListener('keydown', gesture, true);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', resume);
      observer?.disconnect();
      if (typeof window !== 'undefined') window.removeEventListener('resize', resize);
      renderer.setFrameHook(null);
      renderer.dispose();
      queue.dispose();
      audio.dispose();
      rendererRef.current = null;
      queueRef.current = null;
      audioRef.current = null;
      prevViewRef.current = null;
      lastEffectKey.current = null;
    };
    // 只在挂载时初始化；themeId 与设置变化通过下面的 effect 应用
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onIntroDone]);

  useLayoutEffect(() => {
    const renderer = rendererRef.current;
    const audio = audioRef.current;
    if (!renderer) return;
    renderer.setTheme(themeId);
    renderer.setSettings({ lowFx: settings.lowFx, flash: settings.flash });
    renderer.renderNow();
    audio?.setLowFx(settings.lowFx);
  }, [themeId, settings.lowFx, settings.flash]);

  useLayoutEffect(() => {
    audioRef.current?.setMuted(!!settings.muted || !!settings.effectsMuted);
  }, [settings.muted, settings.effectsMuted, onIntroDone]);

  useLayoutEffect(() => {
    if (!settings.music || settings.muted || view.phase !== 'playing' || typeof Audio === 'undefined') return;
    let music: HTMLAudioElement;
    try {
      music = new Audio(bgmUrl(themeId));
      music.loop = true;
      musicRef.current = music;
    } catch { return; }
    const sync = () => {
      if (document.hidden) return music.pause();
      if (!music.paused || music.error) return;
      try {
        void music.play()?.catch(() => { /* 下一次用户手势重试 */ });
      } catch { /* 无可用解码器时保持静默 */ }
    };
    const pause = () => music.pause();
    document.addEventListener('click', sync);
    document.addEventListener('keydown', sync);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pagehide', pause);
    window.addEventListener('pageshow', sync);
    sync();
    return () => {
      document.removeEventListener('click', sync);
      document.removeEventListener('keydown', sync);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pagehide', pause);
      window.removeEventListener('pageshow', sync);
      music.pause();
      musicRef.current = null;
      music.removeAttribute('src');
      music.load();
    };
  }, [settings.music, settings.muted, themeId, view.gameId, view.phase]);

  useLayoutEffect(() => {
    if (musicRef.current) musicRef.current.volume = (settings.musicVolume ?? 4) / 10;
  }, [settings.musicVolume, settings.music, settings.muted, themeId, view.gameId, view.phase]);

  // 视图切换：只有 stateVersion 恰好 +1 才播放动画；重连与版本跳跃直接建立新基线
  useLayoutEffect(() => {
    const queue = queueRef.current;
    const audio = audioRef.current;
    const plan = planAnimations(prevViewRef.current, view);
    prevViewRef.current = view;
    if (!queue || !audio || document.hidden) {
      if (view.phase === 'finished') onIntroDone?.();
      return;
    }
    if (plan.mode === 'duplicate') return;
    if (plan.mode === 'initial' && dealOnMount && view.phase === 'playing') {
      const count = view.players.reduce((sum, player) => sum + player.handCount, 0);
      queue.enqueue([createAnimMeta({
        type: 'deal', effect: 'deal', gameId: view.gameId, stateVersion: view.stateVersion,
        order: 0, count, duration: 320 + 70 * (count - 1),
        cues: Array.from({ length: Math.ceil(count / view.players.length) },
          (_, i) => ({ at: i * view.players.length * 70 / (320 + 70 * (count - 1)), sfx: 'draw' })),
      })]);
    } else if (plan.mode === 'incremental') {
      if (queue.currentMeta?.effect === 'deal') queue.skip();
      if (view.phase === 'finished') queue.discardStale(() => false);
      queue.discardStale(meta => {
        if (view.phase === 'finished') return false;
        if (meta.type === 'turn') return meta.sourcePlayerId === view.currentPlayerId;
        if (meta.type === 'seeFuture') return view.pending?.awaiting === 'seeFutureAck';
        if (meta.visibility === 'self') return meta.cards.every(card => view.myHand.some(c => c.id === card.cardId));
        return view.stateVersion - meta.stateVersion <= 3;
      });
      const accepted = queue.enqueue(plan.events.map(event => event.type === 'insert' && event.params.mine
        ? { ...event, params: { ...event.params, localInsertIndex: insertIndex } } : event));
      const cue = accepted.find(event => event.params.mine &&
        ((event.type === 'defuse' && view.pending?.awaiting === 'bombInsert') ||
         (event.type === 'bomb' && view.pending?.awaiting === 'bombDecision') ||
         (event.type === 'seeFuture' && view.pending?.awaiting === 'seeFutureAck')));
      if (cue) {
        reveal.current = cue.id;
        onRevealPending?.(view.stateVersion);
      }
    } else {
      queue.cancelAll();
      audio.cancelAll();
    }
    rendererRef.current?.setEffect(null);
    lastEffectKey.current = null;
    if (view.phase === 'finished' && !queue.isAnimating) onIntroDone?.();
  }, [view, onIntroDone, dealOnMount, insertIndex]);

  useLayoutEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setScene(buildScene(view, { selectedIds, offlinePlayerIds, isSpectator }));
    if (!document.hidden) renderer.renderNow();
  }, [view, selectedIds, offlinePlayerIds, isSpectator]);

  const handleClick = useCallback((event: MouseEvent<HTMLCanvasElement>) => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const hit = renderer.hitTest(event.nativeEvent.offsetX, event.nativeEvent.offsetY);
    if (!hit) {
      queueRef.current?.skip();
      return;
    }
    if (hit.kind === 'discard') {
      if (view.phase === 'playing') onDiscard?.();
      return;
    }
    if (disabled || isSpectator || !view.canAct) return;
    if (hit.kind === 'draw') {
      if (view.drawPileCount > 0) onDraw();
      return;
    }
    if (hit.kind !== 'card') return;
    const group = view.myHand.filter((card) => cardKey(card) === hit.id);
    if (group.length === 0) return;
    const next = group.find((card) => !selectedIds.includes(card.id));
    audioRef.current?.selectionFeedback();
    if (next) onToggleCard(next.id);
    else group.forEach((card) => onToggleCard(card.id));
  }, [view, selectedIds, onDraw, onToggleCard, disabled, isSpectator, onDiscard]);

  const handleMove = useCallback((event: MouseEvent<HTMLCanvasElement>) => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const hit = renderer.hitTest(event.nativeEvent.offsetX, event.nativeEvent.offsetY);
    renderer.setHover(hit?.id ?? null);
  }, []);

  return (
    <div className="bc-canvas">
      <canvas
        ref={canvasRef}
        className="bc-canvas__surface"
        aria-hidden="true"
        onClick={handleClick}
        onPointerDown={handleMove}
        onPointerMove={event => { if (event.pointerType === 'mouse') handleMove(event); }}
        onPointerUp={event => { if (event.pointerType !== 'mouse') rendererRef.current?.setHover(null); }}
        onPointerCancel={() => rendererRef.current?.setHover(null)}
        onPointerLeave={() => rendererRef.current?.setHover(null)}
      />
    </div>
  );
}
