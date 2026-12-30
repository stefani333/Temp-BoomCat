import { rooftopSky, sageFelt } from './materials';
/**
 * 牌桌 Canvas 渲染器。
 *
 * 只负责像素输出与命中检测：不订阅 socket、不读 GameView、不改游戏状态。
 * 绘制输入是已经过 buildScene 收敛的 TableScene 与 AnimMeta 动画帧。
 */

import { paintCatReaction, paintReticle } from './characterFeedback';
import type { AnimMeta } from '../../visual/anim/meta';
import { createSeedRng } from '../../visual/particles';
import { PALETTE, getTheme, type VisualTheme } from '../../visual/tokens';
import { paintScenery } from './scenery';
import type { AtlasImages } from './atlas';
import { spriteIndexOf } from './atlas';
import { paintEffect, type EffectEnv } from './effects';
import { computeLayout, handSlots, stageScale, type Point, type TableLayout } from './layout';
import { box, drawCardBack, drawSprite, drawTile, text, withLocal } from './primitives';
import { avatarForSeat, type SceneHandGroup, type TableScene } from './scene';

export interface HitRegion {
  kind: 'card' | 'draw' | 'discard' | 'seat';
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RendererSettings {
  lowFx: boolean;
  flash: boolean;
}

const EMPTY_SCENE: TableScene = {
  phase: 'playing',
  turn: { number: 1, remaining: 1, currentName: '', mine: false, canAct: false },
  me: { id: '', name: '我', seat: 0, alive: true, handCount: 0, defuseCount: 0, spectator: false },
  opponents: [],
  groups: [],
  piles: { draw: 0, discard: [] },
  pending: null,
  winnerName: null,
  selectedIds: [],
  targets: [],
};

export class TableRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private layout: TableLayout = computeLayout(1060, 510, 0);
  private scene: TableScene = EMPTY_SCENE;
  private effect: { meta: AnimMeta; progress: number } | null = null;
  private theme: VisualTheme = getTheme(0);
  private settings: RendererSettings = { lowFx: false, flash: true };
  private hoverKey: string | null = null;
  private motions = new Map<string, { x: number; y: number; vx: number; vy: number; w: number; vw: number; sp: number; hv: number }>();
  private lastDraw = 0;
  private zoom = 1;
  private dealSlots: { point: Point; sprite: number | null }[] = [];
  private launch: Point | undefined;
  private selectedOrigin: Point | undefined;
  private atlas: AtlasImages = { a: null, b: null };
  private regions: HitRegion[] = [];
  private dpr = 1;
  private cssWidth = 0;
  private cssHeight = 0;
  private frame: number | null = null;
  private dirty = true;
  private disposed = false;
  private frameHook: ((now: number) => void) | null = null;

  private drag?: { id: number; key: string; start: Point; dx: number; dy: number; released?: number };
  private reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)');
  private get still() { return this.settings.lowFx || !!this.reduced && this.reduced.matches; }

  private suppressDrop = false;
  private pointer = (e: PointerEvent) => {
    if (e.type === 'pointerdown') {
      if (!e.isPrimary || e.button !== 0) return;
      this.suppressDrop = false;
      this.drag = undefined;
      const hit = this.hitPointer(e);
      if (hit?.kind === 'card' && this.scene.canInspect && !this.scene.targets.length) {
        this.drag = { id: e.pointerId, key: hit.id, start: { x: e.clientX, y: e.clientY }, dx: 0, dy: 0 };
      }
      return;
    }
    const drag = this.drag;
    if (!drag || e.pointerId !== drag.id || drag.released !== undefined) return;
    if (e.type === 'pointermove') {
      const dx = e.clientX - drag.start.x;
      const dy = e.clientY - drag.start.y;
      if (!drag.dx && !drag.dy && Math.hypot(dx, dy) < 6) return;
      const scale = stageScale(this.layout, this.cssWidth, this.cssHeight) * this.zoom;
      drag.dx = dx / scale;
      drag.dy = dy / scale;
    } else if (drag.dx || drag.dy) {
      this.suppressDrop = true;
      drag.released = performance.now();
    } else this.drag = undefined;
    this.dirty = true;
  };

  private guardDrop = (event: MouseEvent) => {
    if (event.detail && this.suppressDrop) {
      event.stopPropagation();
      this.suppressDrop = false;
    }
  };

  private readonly pointerEvents = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'pointerleave'] as const;

  constructor(canvas: HTMLCanvasElement, atlas: AtlasImages) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('当前环境不支持 Canvas 2D');
    this.canvas = canvas;
    this.ctx = ctx;
    this.atlas = atlas;
    for (const type of this.pointerEvents) canvas.addEventListener?.(type, this.pointer);
    canvas.addEventListener?.('click', this.guardDrop, true);
  }

  /** 每帧回调：由容器在这里推进动画队列，渲染器只负责绘制。 */
  setFrameHook(hook: ((now: number) => void) | null): void {
    this.frameHook = hook;
  }

  setTheme(themeId: number): void {
    const next = getTheme(themeId);
    if (next.id === this.theme.id) return;
    this.background = null;
    this.theme = next;
    this.dirty = true;
  }

  setSettings(settings: RendererSettings): void {
    if (this.settings.lowFx !== settings.lowFx) this.background = null;
    this.settings = settings;
    this.dirty = true;
  }

  setScene(scene: TableScene): void {
    if (this.scene.selectedIds.length && !scene.selectedIds.length) {
      const key = this.scene.groups.find(group => group.selected)?.key;
      const slot = key && this.motions.get(key);
      if (slot) this.selectedOrigin = { x: slot.x, y: slot.y - 14 * slot.sp - 10 * slot.hv };
    }
    this.scene = scene;
    this.layout = computeLayout(this.cssWidth, this.cssHeight, scene.opponents.length);
    this.dirty = true;
  }

  setEffect(effect: { meta: AnimMeta; progress: number } | null): void {
    if (effect && effect.meta.id !== this.effect?.meta.id) {
      this.launch = effect.meta.type === 'play' && effect.meta.params.mine ? this.selectedOrigin : undefined;
      if (this.launch) this.selectedOrigin = undefined;
    }
    this.effect = effect;
    this.dirty = true;
  }

  setHover(cardKey: string | null): void {
    if (this.hoverKey === cardKey) return;
    this.hoverKey = cardKey;
    this.dirty = true;
  }

  resize(cssWidth: number, cssHeight: number): boolean {
    const dpr = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1);
    if (this.cssWidth === cssWidth && this.cssHeight === cssHeight && this.dpr === dpr) return false;
    this.background = null;
    this.drag = undefined;
    this.motions.clear();
    this.launch = this.selectedOrigin = undefined;
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    this.layout = computeLayout(this.cssWidth, this.cssHeight, this.scene.opponents.length);
    this.dpr = dpr;
    const width = Math.round(this.cssWidth * dpr);
    const height = Math.round(this.cssHeight * dpr);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.dirty = true;
    return true;
  }

  /** 立即绘制一帧，用于首屏与测试。 */
  renderNow(): void {
    this.dirty = false;
    if (!this.disposed) this.draw();
  }

  start(): void {
    if (this.frame !== null || this.disposed) return;
    let lastFrame = -Infinity;
    const loop = (now: number): void => {
      if (this.disposed) return;
      if (now - lastFrame >= (this.settings.lowFx ? 32 : 16)) {
        lastFrame = now;
        this.frameHook?.(performance.now());
        if (this.dirty || now - this.lastDraw >= (this.settings.lowFx ? 125 : 50)) this.renderNow();
      }
      if (!this.disposed) this.frame = requestAnimationFrame(loop);
    };
    this.frame = requestAnimationFrame(loop);
  }

  stop(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  dispose(): void {
    this.stop();
    this.background = null;
    for (const type of this.pointerEvents) this.canvas.removeEventListener?.(type, this.pointer);
    this.canvas.removeEventListener?.('click', this.guardDrop, true);
    this.disposed = true;
    this.effect = null;
    this.regions = [];
  }

  /** 屏幕坐标（相对 canvas 左上角）→ 命中区域。 */
  // 画布按显示尺寸渲染，缩放后 offsetX/Y 仍是布局尺寸，统一用视口坐标。
  hitPointer({ clientX, clientY }: Pick<MouseEvent, 'clientX' | 'clientY'>) {
    const rect = this.canvas.getBoundingClientRect();
    return this.hitTest(clientX - rect.left, clientY - rect.top);
  }

  hitTest(offsetX: number, offsetY: number): HitRegion | null {
    const scale = stageScale(this.layout, this.cssWidth, this.cssHeight);
    const originX = (this.cssWidth - this.layout.logicalWidth * scale) / 2;
    const originY = (this.cssHeight - this.layout.logicalHeight * scale) / 2;
    const x = ((offsetX - this.cssWidth / 2) / this.zoom + this.cssWidth / 2 - originX) / scale;
    const y = ((offsetY - this.cssHeight / 2) / this.zoom + this.cssHeight / 2 - originY) / scale;
    for (let i = this.regions.length - 1; i >= 0; i -= 1) {
      const region = this.regions[i];
      if (!region) continue;
      if (x >= region.x && x <= region.x + region.w && y >= region.y && y <= region.y + region.h) {
        return region;
      }
    }
    return null;
  }

  private draw(): void {
    const { ctx, layout } = this;
    const dpr = this.dpr;
    const scale = stageScale(layout, this.cssWidth, this.cssHeight);
    const originX = (this.cssWidth - layout.logicalWidth * scale) / 2;
    const originY = (this.cssHeight - layout.logicalHeight * scale) / 2;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = this.theme.bodyBackground;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * originX, dpr * originY);

    this.regions = [];
    const impact = this.effect && ['bomb', 'boom'].includes(this.effect.meta.effect);
    this.zoom = impact && !this.settings.lowFx ? 1 + 0.06 * Math.sin(this.effect!.progress * Math.PI) : 1;
    if (this.zoom !== 1) {
      ctx.setTransform(dpr * scale * this.zoom, 0, 0, dpr * scale * this.zoom,
        dpr * (this.cssWidth / 2 - layout.logicalWidth * scale * this.zoom / 2),
        dpr * (this.cssHeight / 2 - layout.logicalHeight * scale * this.zoom / 2));
    }
    this.drawBackground();
    this.drawOpponents();
    this.drawPiles();
    this.drawSelf();
    this.drawHand();
    this.drawTurnBanner();
    this.lastDraw = performance.now();

    if (this.effect) {
      const env: EffectEnv = {
        ctx,
        atlas: this.atlas,
        layout,
        scene: this.scene,
        lowFx: this.settings.lowFx,
        flash: this.settings.flash,
        launch: this.launch,
        dealSlots: this.dealSlots,
        landing: this.motions.get(this.effect.meta.cards[0]?.key ?? ''),
        seatOf: (playerId) => this.seatOf(playerId),
        handCenter: { x: layout.logicalWidth / 2, y: layout.handRowY.single - 110 },
      };
      paintEffect(this.effect.meta, this.effect.progress, env);
    }
  }

  private seatOf(playerId: string | null): Point {
    if (!playerId || playerId === this.scene.me.id) {
      return { x: this.layout.logicalWidth / 2, y: this.layout.handRowY.single - 110 };
    }
    const index = this.scene.opponents.findIndex((opponent) => opponent.id === playerId);
    return this.layout.seats[index] ?? this.layout.center;
  }

  private background: HTMLCanvasElement | null = null;

  // 缓存静态天空、山脊和毡面，动画帧只更新座位、手牌与前景。
  private drawBackground(): void {
    if (!this.background && this.canvas.ownerDocument) {
      const layer = this.canvas.ownerDocument.createElement('canvas');
      layer.width = this.canvas.width;
      layer.height = this.canvas.height;
      const context = layer.getContext('2d');
      if (context) {
        // 缓存不带震动和镜头缩放的背景。
        const scale = stageScale(this.layout, this.cssWidth, this.cssHeight);
        context.setTransform(this.dpr * scale, 0, 0, this.dpr * scale,
          this.dpr * (this.cssWidth - this.layout.logicalWidth * scale) / 2,
          this.dpr * (this.cssHeight - this.layout.logicalHeight * scale) / 2);
        this.drawBackdrop(context);
        this.drawTable(context);
        this.background = layer;
      }
    }
    if (!this.background) {
      this.drawBackdrop(this.ctx);
      this.drawTable(this.ctx);
      return;
    }
    this.ctx.save();
    this.ctx.resetTransform();
    const { width, height } = this.background;
    this.ctx.drawImage(this.background, width * (1 - this.zoom) / 2, height * (1 - this.zoom) / 2,
      width * this.zoom, height * this.zoom);
    this.ctx.restore();
  }

  private drawBackdrop(ctx: CanvasRenderingContext2D): void {
    if (!this.layout.portrait) return paintScenery(ctx, this.theme.id, this.settings.lowFx);
    const { layout } = this;
    const gradient = ctx.createLinearGradient(0, 0, 0, layout.logicalHeight * 0.45);
    const sky = this.theme.id === 0 ? rooftopSky : this.theme.skyGradient;
    sky.forEach((color, index) => {
      gradient.addColorStop(index / (sky.length - 1), color);
    });
    box(ctx, 0, 0, layout.logicalWidth, layout.logicalHeight, 0, gradient);

    const rng = createSeedRng(761);
    const stars = this.settings.lowFx ? 90 : 200;
    for (let i = 0; i < stars; i += 1) {
      const x = rng() * layout.logicalWidth;
      const y = rng() * layout.logicalHeight * 0.4;
      const radius = rng() * (layout.portrait ? 1.6 : 1.1);
      ctx.globalAlpha = 0.55 + rng() * 0.35;
      ctx.fillStyle = this.theme.id === 2 ? '#fff6c9' : '#f5ffff';
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 主题天体
    const moonX = layout.portrait ? 120 : 421;
    const moonY = layout.portrait ? 90 : 51;
    const glow = ctx.createRadialGradient(moonX, moonY, 0, moonX, moonY, 132);
    glow.addColorStop(0, this.theme.accent);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 132, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.theme.id === 1 ? '#ff5461' : '#f4fcff';
    ctx.beginPath();
    ctx.arc(moonX, moonY, this.theme.id === 1 ? 34 : 28, 0, Math.PI * 2);
    ctx.fill();

    // 远景山脊：三层剪影
    for (let layer = 0; layer < 3; layer += 1) {
      ctx.beginPath();
      ctx.moveTo(0, layout.logicalHeight);
      const base = layout.logicalHeight * 0.42 + layer * 26;
      for (let x = 0; x < layout.logicalWidth + 40; x += 40) {
        const y = base + Math.sin(x / 90 + layer * 2) * 18 + Math.sin(x / 37 + layer) * 8;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(layout.logicalWidth, layout.logicalHeight);
      ctx.closePath();
      ctx.fillStyle = this.theme.id === 0 ? ['#a25a43', '#794434', '#522d29'][layer]! : ['rgba(72,64,107,0.55)', 'rgba(41,44,84,0.65)', 'rgba(19,28,56,0.8)'][layer] ?? '#131c38';
      ctx.fill();
    }
  }

  private drawTable(ctx: CanvasRenderingContext2D): void {
    if (!this.layout.portrait) return;
    const { layout } = this;
    const cx = layout.logicalWidth / 2;
    const extra = layout.logicalHeight - 900;
    const cy = layout.center.y + 30;
    const rx = 268;
    const ry = 240 + extra * 0.34;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    const felt = ctx.createRadialGradient(cx, cy - ry * 0.2, 40, cx, cy, rx);
    felt.addColorStop(0, this.theme.id === 0 ? sageFelt[0] : this.theme.felt);
    felt.addColorStop(1, this.theme.id === 0 ? sageFelt[2] : '#0b1424');
    ctx.fillStyle = felt;
    ctx.fill();
    ctx.strokeStyle = '#844520';
    ctx.lineWidth = 18;
    ctx.stroke();
    ctx.strokeStyle = '#ffd992';
    ctx.lineWidth = 5;
    ctx.stroke();
  }

  private portrait(id: string, alive: boolean, sprite: number, x: number, y: number, size: number, active: boolean) {
    const fx = this.effect;
    const source = fx?.meta.sourcePlayerId === id;
    const surprised = fx && ((source && fx.meta.type === 'bomb') ||
      (fx.meta.targetPlayerId === id && ['attack', 'favor'].includes(fx.meta.effect)));
    const pleased = source && fx && ['defuse', 'win'].includes(fx.meta.type);
    const reaction = fx && (surprised || pleased) && fx.progress > .15 && fx.progress < .8;
    const pop = this.still || !fx ? 0 : !alive && source && fx.meta.type === 'eliminate'
      ? Math.max(0, 1 - fx.progress * 4)
      : reaction ? Math.sin(Math.PI * (fx.progress - .15) / .65) : 0;
    if (!alive || reaction) {
      paintCatReaction(this.ctx, x, y - pop * 4, size * (1 + pop * .1),
        !alive ? 'out' : surprised ? 'startled' : 'happy');
    } else {
      drawSprite(this.ctx, this.atlas, sprite, x, y - (active && !this.still ? 2 : 0),
        size, size / 2, active ? PALETTE.gold : PALETTE.white);
    }
  }

  private drawOpponents(): void {
    const { ctx, layout, scene } = this;
    const now = typeof performance === 'undefined' ? 0 : performance.now();
    const breathe = this.still ? .5 : 0.5 + 0.5 * Math.sin(now / 620);
    const targeting = scene.targets.length > 0;
    this.scene.opponents.forEach((opponent, index) => {
      const base = layout.seats[index];
      if (!base) return;
      const targetable = scene.targets.includes(opponent.id);
      const targetHover = this.hoverKey === `seat:${opponent.id}`;
      const hit = this.effect?.meta.targetPlayerId === opponent.id &&
        ['attack', 'favor', 'play'].includes(this.effect.meta.effect) ? this.effect.progress : 0;
      const recoil = this.still ? 0 : Math.max(0, 1 - Math.abs(hit - .56) * 10);
      const seat = { x: base.x + recoil * 10 * Math.sin(hit * 140), y: base.y - recoil * 5 };
      if (opponent.current && opponent.alive) {
        const glow = ctx.createRadialGradient(seat.x, seat.y, 18, seat.x, seat.y, 66);
        glow.addColorStop(0, `rgba(255,216,107,${(0.26 + 0.24 * breathe).toFixed(3)})`);
        glow.addColorStop(1, 'rgba(255,216,107,0)');
        box(ctx, seat.x - 66, seat.y - 66, 132, 132, 66, glow);
      }
      // 选目标阶段：可选对手保持全亮并加瞄准环，其余座位压暗，避免误点。
      ctx.globalAlpha = targeting && !targetable ? 0.5 : 1;
      this.portrait(opponent.id, opponent.alive, opponent.avatarIndex, seat.x, seat.y, 74, opponent.current);
      if (recoil && this.settings.flash) box(ctx, seat.x - 36, seat.y - 36, 72, 72, 36, 'rgba(255,50,80,.45)');

      const plateY = seat.y + 28;
      box(ctx, seat.x - 77, plateY, 154, 31, 15, PALETTE.ink, opponent.current ? PALETTE.gold : PALETTE.plateActiveBorder);
      const count = this.effect?.meta.type === 'deal'
        ? Math.min(opponent.handCount, Math.max(0, Math.ceil((this.arrivals() - index - 1) / (this.scene.opponents.length + 1))))
        : opponent.handCount - Number(this.effect?.meta.type === 'draw' &&
          this.effect.meta.sourcePlayerId === opponent.id && this.effect.progress < .9 && opponent.handCount > 0);
      text(ctx, opponent.name + '  ' + count + ' 张', seat.x, plateY + 16, 16,
        opponent.current ? PALETTE.gold : PALETTE.white, 146);

      if (!opponent.alive) {
        box(ctx, seat.x + 12, plateY + 8, 46, 22, 8, PALETTE.deadStampFill, PALETTE.gold, 1.5);
        text(ctx, '淘汰', seat.x + 35, plateY + 19, 14, PALETTE.white, 40);
      }
      if (opponent.offline) {
        ctx.fillStyle = '#ff9aa6';
        ctx.beginPath();
        ctx.arc(seat.x + 30, seat.y - 26, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (opponent.current) {
        ctx.beginPath();
        ctx.arc(seat.x, seat.y, 42 + 2.5 * breathe, 0, Math.PI * 2);
        ctx.strokeStyle = PALETTE.gold;
        ctx.lineWidth = 2 + 2 * breathe;
        ctx.stroke();
      }
      if (targetable) {
        const pulse = this.still ? 0 : Math.sin(now * Math.PI / 600);
        paintReticle(ctx, seat.x, seat.y, targetHover ? 1 : pulse);
        box(ctx, seat.x - 48, plateY + 34, 96, 24, 12, targetHover ? PALETTE.gold : 'rgba(13,24,50,.92)', PALETTE.gold, 1.5);
        text(ctx, '选为目标', seat.x, plateY + 46, 13, targetHover ? PALETTE.ink : PALETTE.gold, 84);
        this.regions.push({ kind: 'seat', id: opponent.id, x: seat.x - 64, y: seat.y - 58, w: 128, h: 144 });
      }
      ctx.globalAlpha = 1;
    });
  }

  private arrivals(): number {
    const deal = this.effect;
    return deal?.meta.type === 'deal'
      ? Math.max(0, Math.floor((deal.progress * deal.meta.duration - 320) / 70) + 1) : 0;
  }

  private drawPiles(): void {
    const { ctx, layout, scene } = this;
    const draw = layout.drawPile;
    const discard = layout.discardPile;
    const deal = this.effect?.meta.type === 'deal' ? this.effect : null;
    const remaining = scene.piles.draw + (deal ? Math.max(0, deal.meta.count - this.arrivals()) : 0);
    const stack = (point: Point, count: number, discardStack: boolean) => {
      const hot = this.hoverKey === (discardStack ? 'discard' : 'draw');
      if (hot) box(ctx, point.x - 56, point.y - 54, 112, 112, 20, 'rgba(255,216,107,.22)');
      withLocal(ctx, point.x, point.y - (hot ? 4 : 0), discardStack ? .035 : -.045, () => {
        if (!discardStack && this.effect && (deal || this.effect.meta.effect === 'draw')) {
          const pop = 1 + .14 * Math.sin(Math.PI * Math.min(1, this.effect.progress / .9));
          ctx.scale(pop, pop);
        }
        box(ctx, -48, -46, 96, 94, 15, '#092631', '#528989', 1.5);
        if (!count) text(ctx, '◇', 0, -6, 40, '#759593');
        for (let i = 0; i < count; i++) {
          const x = -.24 * i, y = -.87 * i;
          box(ctx, x - 45, y - 43, 90, 88, 12, i % 5 === 0 ? '#735343' : i % 2 ? '#c2a585' : '#fff2cb');
          if (i !== count - 1) continue;
          const card = scene.piles.discard[i];
          if (!discardStack) drawCardBack(ctx, x, y, 90, 88);
          else if (card) {
            const sprite = spriteIndexOf(card.cat ?? card.type);
            if (sprite === null) drawTile(ctx, this.atlas, null, labelOf(card), x, y, 88);
            else drawSprite(ctx, this.atlas, sprite, x, y, 88, 12, PALETTE.gold);
          }
        }
      });
    };
    stack(draw, remaining, false);
    box(ctx, draw.x - 53, draw.y + 43, 106, 25, 11, PALETTE.pileLabelFill, PALETTE.pileLabelBorder, 1);
    text(ctx, `抽牌堆 ${remaining}`, draw.x, draw.y + 56, 16, PALETTE.white, 100);
    this.regions.push({ kind: 'draw', id: 'draw', x: draw.x - 58, y: draw.y - 91, w: 116, h: 164 });

    let discardCount = scene.piles.discard.length;
    const active = this.effect;
    if (active?.meta.type === 'play' && active.progress < .97) {
      const played = active.meta.cards;
      while (discardCount && played.some(card => card.cardId === scene.piles.discard[discardCount - 1]?.id)) {
        discardCount--;
      }
    }
    stack(discard, discardCount, true);
    box(ctx, discard.x - 53, discard.y + 43, 106, 25, 11, PALETTE.pileLabelFill, PALETTE.pileLabelBorder, 1);
    text(ctx, `弃牌堆 ${discardCount}`, discard.x, discard.y + 56, 16, PALETTE.white, 100);
    this.regions.push({ kind: 'discard', id: 'discard', x: discard.x - 58, y: discard.y - 52, w: 116, h: 130 });
  }

  private drawSelf(): void {
    const { ctx, layout, scene } = this;
    const portrait = layout.portrait;
    const x = portrait ? 60 : 53;
    const y = portrait ? layout.handRowY.single - 128 : 289;
    if (scene.turn.mine && scene.me.alive) {
      const glow = ctx.createRadialGradient(x, y, 20, x, y, 48);
      glow.addColorStop(0, 'rgba(255,216,107,.46)');
      glow.addColorStop(1, 'rgba(255,216,107,0)');
      box(ctx, x - 48, y - 48, 96, 96, 48, glow);
    }
    this.portrait(scene.me.id, scene.me.alive, avatarForSeat(scene.me.seat), x, y, 43, scene.turn.mine);
    text(ctx, scene.me.name, x + 90, y + 1, 17, PALETTE.white, 126);
    if (scene.me.alive) {
      const safe = scene.me.defuseCount > 0;
      // 横屏右上为全屏和规则保留两个 44px 触控位。
      const badgeX = portrait ? 20 : 692;
      const badgeY = portrait ? 34 : 18;
      box(ctx, badgeX, badgeY, 124, 40, 18, safe ? PALETTE.safeFill : PALETTE.dangerFill, safe ? PALETTE.safeBorder : PALETTE.dangerBorder, 2);
      text(ctx, safe ? `拆除 × ${scene.me.defuseCount}` : '无拆除牌', badgeX + 62, badgeY + 20, 15, PALETTE.white, 112);
    }
  }

  private drawHand(): void {
    const { ctx, layout, scene } = this;
    this.dealSlots.length = 0;
    if (!scene.me.alive || scene.me.spectator) {
      text(ctx, '你已被淘汰，正在观战', layout.logicalWidth / 2, layout.handRowY.single - 40, 20, PALETTE.white, 360);
      return;
    }
    const drag = this.drag;
    const t = drag?.released === undefined ? 0 : this.still ? 1 : Math.min(1, (performance.now() - drag.released) / 240);
    if (t === 1) this.drag = undefined;
    else if (t > 0) this.dirty = true;
    const groups: SceneHandGroup[] = scene.groups;
    const dt = Math.min(.032, Math.max(0, (performance.now() - this.lastDraw) / 1000));
    const dealing = this.effect?.meta.type === 'deal';
    const arrived = Math.ceil(this.arrivals() / (scene.opponents.length + 1));
    let ordinal = 0;
    for (const key of this.motions.keys()) if (!groups.some(g => g.key === key)) this.motions.delete(key);
    const twoRows = groups.length > 7;
    const rows = twoRows
      ? [groups.filter((group) => !group.cards[0]?.cat), groups.filter((group) => !!group.cards[0]?.cat)]
      : [groups];
    const slots = handSlots(layout, rows.map((row) => row.length));
    const tiles: { order: number; paint: () => void }[] = [];
    rows.forEach((row, rowIndex) => {
      const rowSlots = slots[rowIndex] ?? [];
      row.forEach((group, index) => {
        const target = rowSlots[index];
        if (!target) return;
        const selected = group.selected > 0;
        const hovered = !!scene.canInspect && this.hoverKey === group.key && !(drag?.dx || drag?.dy);
        const slot = this.motions.get(group.key) ?? { ...target, vx: 0, vy: 0, vw: 0, sp: 0, hv: 0 };
        const held = drag?.key === group.key && !!(drag.dx || drag.dy);
        const pull = held ? (1 - t) ** 3 : 0;
        const dx = held ? drag.dx * pull : 0;
        const dy = held ? drag.dy * pull : 0;
        const fraction = Number(selected);
        if (this.still) Object.assign(slot, target, { vx: 0, vy: 0, vw: 0 });
        const ease = this.still ? 1 : 1 - Math.exp(-dt / .048);
        slot.sp += (fraction - slot.sp) * ease;
        slot.hv += (Number(hovered) - slot.hv) * ease;
        slot.vw += (260 * (target.w - slot.w) - 18 * slot.vw) * dt;
        slot.w += slot.vw * dt;
        if (Math.abs(fraction - slot.sp) + Math.abs(Number(hovered) - slot.hv) > .01 ||
          Math.abs(slot.vw) + Math.abs(target.w - slot.w) > .4) this.dirty = true;
        slot.vx += (260 * (target.x - slot.x) - 18 * slot.vx) * dt;
        slot.vy += (260 * (target.y - slot.y) - 18 * slot.vy) * dt;
        slot.x += slot.vx * dt;
        slot.y += slot.vy * dt;
        this.motions.set(group.key, slot);
        if (Math.abs(slot.vx) + Math.abs(slot.vy) > .5) this.dirty = true;
        const lift = 14 * Math.max(slot.sp, pull) + 10 * slot.hv * (1 - pull);
        if (dealing) {
          const sprite = spriteIndexOf(group.cards[0]?.cat ?? group.cards[0]?.type ?? '');
          for (const _card of group.cards) this.dealSlots.push({ point: target, sprite });
        }
        const incoming = this.effect && ['draw', 'give'].includes(this.effect.meta.effect) &&
          this.effect.progress < .9 ? this.effect.meta.cards : [];
        const visible = dealing ? Math.min(group.cards.length, arrived - ordinal)
          : group.cards.filter(card => !incoming.some(flying => flying.cardId === card.id)).length;
        ordinal += group.cards.length;
        if (visible <= 0) return;
        const scale = 1 + Math.max(.4 * pull, (twoRows || scene.selectedIds.length > 1 ? .16 : .4) * slot.sp, .06 * slot.hv);
        const tilt = this.still ? 0 : Math.tanh(dx / 75) * Math.PI / 30;
        const card = group.cards[0];
        const key = card ? (card.cat ? card.cat : card.type) : group.key;
        tiles.push({ order: pull * 4 + slot.hv + slot.sp * .6, paint: () => {
          const p = this.launch && this.effect ? this.effect.progress : 1;
          const dim = Math.min(1, p / .2, (1 - p) / .1);
          withLocal(ctx, slot.x + dx, slot.y + dy - lift + 12 * dim, tilt, () => {
            ctx.globalAlpha = 1 - .45 * dim;
            ctx.scale(scale, scale);
            drawTile(ctx, this.atlas, spriteIndexOf(key), group.shortLabel, 0, 0, slot.w, selected ? PALETTE.gold : PALETTE.white);
            if (scene.turn.canAct && !selected) {
              box(ctx, -slot.w * .28, slot.w * .31 + 22, slot.w * .56, 2, 1, PALETTE.gold);
            }
            if (visible > 1 || selected) {
              box(ctx, slot.w / 2 - 35, -slot.w / 2 - 3, 39, 22, 10, selected ? PALETTE.gold : PALETTE.ink, selected ? PALETTE.gold : PALETTE.white, 2);
              text(ctx, selected ? `${group.selected}/${group.cards.length}` : `×${visible}`, slot.w / 2 - 15, -slot.w / 2 + 9, 14, selected ? PALETTE.ink : PALETTE.white, 35);
            }
          });
          this.regions.push({
            kind: 'card',
            id: group.key,
            x: slot.x - slot.w / 2 - 2,
            y: slot.y - lift - slot.w * scale / 2 - 6,
            w: slot.w + 4,
            h: (slot.w * .81 + 25) * scale + 7 + lift,
          });
        }});
      });
    });
    tiles.sort((a, b) => a.order - b.order).forEach(tile => tile.paint());
  }

  private drawTurnBanner(): void {
    const { ctx, layout, scene } = this;
    if (scene.phase === 'finished') return;
    if (this.effect) return;
    // 竖屏的回合信息由顶部 HUD 承担，画布不再重复绘制第二份回合播报。
    if (layout.portrait) return;
    const label = `第 ${scene.turn.number} 回合 · ${scene.turn.mine ? '轮到你了' : `${scene.turn.currentName} 行动中`}${scene.turn.remaining > 1 ? ` ×${scene.turn.remaining}` : ''}`;
    const y = layout.portrait ? 610 : 303;
    if (layout.portrait) box(ctx, layout.logicalWidth / 2 - 230, y - 17, 460, 34, 17, 'rgba(17,32,54,0.55)');
    text(ctx, label, layout.logicalWidth / 2, y, 18, PALETTE.gold, 430, 3);
  }
}

function labelOf(card: { cat?: string | null; type: string }): string {
  if (card.cat === 'iceCream') return '冰淇淋猫咪';
  if (card.cat === 'fries') return '薯条猫咪';
  if (card.cat === 'burger') return '汉堡猫咪';
  if (card.cat === 'burrito') return '卷饼猫咪';
  if (card.cat === 'friedChicken') return '炸鸡猫咪';
  const labels: Record<string, string> = {
    bomb: '炸弹猫',
    defuse: '拆除',
    nope: '休想',
    favor: '恩惠',
    attack: '攻击',
    skip: '跳过',
    shuffle: '洗混',
    seeFuture: '预见未来',
  };
  return labels[card.type] ?? '卡牌';
}

/** 供测试与调试：当前布局快照。 */
export function layoutFor(cssWidth: number, cssHeight: number, opponentCount: number): TableLayout {
  return computeLayout(cssWidth, cssHeight, opponentCount);
}
