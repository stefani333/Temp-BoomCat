/**
 * 牌桌布局计算（纯函数，可单测）。
 *
 * 横屏沿用 V8 的 1060×510 舞台与座位坐标；竖屏不套用 V8 的固定画布外壳，
 * 改为 620×900 的窄舞台：对手在顶部弧形排开，牌堆在中间，手牌在底部。
 */

export interface Point {
  x: number;
  y: number;
}

export interface HandSlot {
  x: number;
  y: number;
  w: number;
}

export interface TableLayout {
  logicalWidth: number;
  logicalHeight: number;
  portrait: boolean;
  seats: Point[];
  drawPile: Point;
  discardPile: Point;
  center: Point;
  handSpan: number;
  handWidth: { single: number; double: number };
  handRowY: { single: number; first: number; second: number };
}

/** V8 横屏对手座位坐标，按对手人数索引。 */
const LANDSCAPE_SEATS: Record<number, readonly Point[]> = {
  0: [],
  1: [{ x: 530, y: 71 }],
  2: [{ x: 167, y: 181 }, { x: 893, y: 181 }],
  3: [{ x: 148, y: 177 }, { x: 530, y: 71 }, { x: 912, y: 177 }],
  4: [{ x: 132, y: 183 }, { x: 349, y: 105 }, { x: 711, y: 105 }, { x: 928, y: 183 }],
};

/** 竖屏座位按顶部弧形排开，最多 4 名对手。 */
const PORTRAIT_SEATS: Record<number, readonly Point[]> = {
  0: [],
  1: [{ x: 310, y: 150 }],
  2: [{ x: 150, y: 168 }, { x: 470, y: 168 }],
  3: [{ x: 126, y: 168 }, { x: 310, y: 118 }, { x: 494, y: 168 }],
  4: [{ x: 78, y: 170 }, { x: 233, y: 112 }, { x: 387, y: 112 }, { x: 542, y: 170 }],
};

/** 竖屏阈值：容器明显高于宽时走竖屏布局。 */
export const PORTRAIT_ASPECT = 1.12;

export function computeLayout(cssWidth: number, cssHeight: number, opponentCount: number): TableLayout {
  const safeWidth = Math.max(1, cssWidth);
  const safeHeight = Math.max(1, cssHeight);
  const portrait = safeHeight / safeWidth > PORTRAIT_ASPECT;
  const count = Math.max(0, Math.min(4, opponentCount));
  if (portrait) {
    // 竖屏逻辑高度跟随容器比例：内容铺满可视高度，避免上下出现黑边。
    // 以 620×900 为基准布局，多出的高度一半留给桌面、一半留给底部手牌区。
    const logicalHeight = Math.max(900, Math.round(620 * safeHeight / safeWidth));
    const extra = logicalHeight - 900;
    const mid = extra * 0.5;
    return {
      logicalWidth: 620,
      logicalHeight,
      portrait: true,
      seats: [...(PORTRAIT_SEATS[count] ?? [])],
      drawPile: { x: 208, y: 430 + mid },
      discardPile: { x: 412, y: 430 + mid },
      center: { x: 310, y: 400 + mid },
      handSpan: 520,
      handWidth: { single: 88, double: 58 },
      handRowY: { single: 772 + extra, first: 726 + extra, second: 816 + extra },
    };
  }
  return {
    logicalWidth: 1060,
    logicalHeight: 510,
    portrait: false,
    seats: [...(LANDSCAPE_SEATS[count] ?? [])],
    drawPile: { x: 457, y: 220 },
    discardPile: { x: 602, y: 220 },
    center: { x: 530, y: 205 },
    handSpan: 600,
    handWidth: { single: 104, double: 66 },
    handRowY: { single: 406, first: 355, second: 449 },
  };
}

/**
 * 手牌槽位：与 V8 layout() 相同的规则，超过 7 组时拆成两行。
 * @param rowLengths 每行的手牌组数，顺序即从左到右
 */
export function handSlots(layout: TableLayout, rowLengths: readonly number[]): HandSlot[][] {
  const twoRows = rowLengths.length > 1;
  return rowLengths.map((length, rowIndex) => {
    const safeLength = Math.max(1, length);
    const step = Math.min(twoRows ? 86 : 112, layout.handSpan / safeLength);
    const maxWidth = twoRows ? layout.handWidth.double : layout.handWidth.single;
    const y = twoRows
      ? rowIndex === 0 ? layout.handRowY.first : layout.handRowY.second
      : layout.handRowY.single;
    return Array.from({ length: safeLength }, (_, index) => ({
      x: layout.logicalWidth / 2 + (index - (safeLength - 1) / 2) * step,
      y,
      w: Math.min(step - 6, maxWidth),
    }));
  });
}

/** 舞台缩放：等比适配容器，避免无限放大。 */
export function stageScale(layout: TableLayout, cssWidth: number, cssHeight: number): number {
  const scale = Math.min(cssWidth / layout.logicalWidth, cssHeight / layout.logicalHeight);
  return Math.max(0.2, Math.min(3, scale));
}
