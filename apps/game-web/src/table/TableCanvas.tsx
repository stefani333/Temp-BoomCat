/**
 * 联机牌桌的 Canvas 容器。
 *
 * 职责：
 * - 把 GameView 收敛成 TableScene（隐藏信息在 buildScene 中已被裁剪）
 * - 用 AnimMeta 队列驱动画面与音效
 * - 处理 Canvas 指针命中，转为选择/抽牌回调
 * 不订阅 socket、不读取引擎、不修改任何游戏状态。
 */

import { useCallback, useEffect, useRef, useSyncExternalStore, type MouseEvent } from 'react';
import type { GameView } from '@bombcat/game-core';
import { AudioScheduler } from '../visual/anim/audio';
import { AnimationQueue } from '../visual/anim/lifecycle';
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
  isSpectator?: boolean;
  offlinePlayerIds?: readonly string[];
}

export function TableCanvas({
  view,
  selectedIds,
  onToggleCard,
  onDraw,
  themeId = 0,
  isSpectator = false,
  offlinePlayerIds = [],
}: TableCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<TableRenderer | null>(null);
  const queueRef = useRef<AnimationQueue | null>(null);
  const audioRef = useRef<AudioScheduler | null>(null);
  const prevViewRef = useRef<GameView | null>(null);
  const lastEffectKey = useRef<string | null>(null);
  const settings = useSyncExternalStore(visualSettings.subscribe, visualSettings.get, visualSettings.get);

  // 初始化渲染器、动画队列与音频调度器；卸载时统一清理 RAF、队列与音频
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: TableRenderer;
    try {
      renderer = new TableRenderer(canvas, loadAtlas());
    } catch {
      return;
    }
    const audio = new AudioScheduler({ muted: false, lowFx: settings.lowFx });
    const queue = new AnimationQueue({
      onStart: (meta) => audio.startAnimation(meta),
      onComplete: (meta) => audio.cancelAnimation(meta.id),
      onCancel: (meta) => audio.cancelAnimation(meta.id),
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
    const resize = () => {
      const rect = host.getBoundingClientRect();
      renderer.resize(rect.width, rect.height);
    };
    resize();
    renderer.start();
    // 首帧同步绘制：即使页面在后台、rAF 被节流，也不留空白画布
    renderer.renderNow();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(resize);
      observer.observe(host);
    } else if (typeof window !== 'undefined') {
      window.addEventListener('resize', resize);
    }

    return () => {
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
  }, []);

  useEffect(() => {
    const renderer = rendererRef.current;
    const audio = audioRef.current;
    if (!renderer) return;
    renderer.setTheme(themeId);
    renderer.setSettings({ lowFx: settings.lowFx, flash: settings.flash });
    renderer.renderNow();
    audio?.setLowFx(settings.lowFx);
  }, [themeId, settings.lowFx, settings.flash]);

  // 视图切换：只有 stateVersion 恰好 +1 才播放动画；重连与版本跳跃直接建立新基线
  useEffect(() => {
    const queue = queueRef.current;
    const audio = audioRef.current;
    if (!queue || !audio) return;
    const plan = planAnimations(prevViewRef.current, view);
    prevViewRef.current = view;
    if (plan.mode === 'incremental') {
      if (plan.events.length > 0) queue.enqueue(plan.events);
    } else if (plan.mode === 'initial' || plan.mode === 'resync') {
      queue.cancelAll();
      audio.cancelAll();
    }
  }, [view]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setScene(buildScene(view, { selectedIds, offlinePlayerIds, isSpectator }));
    renderer.renderNow();
  }, [view, selectedIds, offlinePlayerIds, isSpectator]);

  const handleClick = useCallback((event: MouseEvent<HTMLCanvasElement>) => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const hit = renderer.hitTest(event.nativeEvent.offsetX, event.nativeEvent.offsetY);
    if (!hit) return;
    if (hit.kind === 'draw') {
      if (view.canAct) onDraw();
      return;
    }
    if (hit.kind !== 'card') return;
    const group = view.myHand.filter((card) => cardKey(card) === hit.id);
    if (group.length === 0) return;
    const next = group.find((card) => !selectedIds.includes(card.id));
    if (next) onToggleCard(next.id);
    else group.forEach((card) => onToggleCard(card.id));
  }, [view, selectedIds, onDraw, onToggleCard]);

  const handleMove = useCallback((event: MouseEvent<HTMLCanvasElement>) => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const hit = renderer.hitTest(event.nativeEvent.offsetX, event.nativeEvent.offsetY);
    renderer.setHover(hit?.kind === 'card' ? hit.id : null);
  }, []);

  return (
    <div className="bc-canvas">
      <canvas
        ref={canvasRef}
        className="bc-canvas__surface"
        aria-hidden="true"
        onClick={handleClick}
        onMouseMove={handleMove}
        onMouseLeave={() => rendererRef.current?.setHover(null)}
      />
    </div>
  );
}
