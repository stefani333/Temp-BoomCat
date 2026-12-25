/**
 * V8 视觉 tokens。
 *
 * 数值全部取自 BombCat-V8.html（SHA-256 4580d4ad…b588620）的 paint()、backdrop()、midnight()、
 * board()、stack()、hand()、layout()、popup()、button()、settings() 等函数，迁移时不做主观调整。
 * V8 使用 1060×510 的固定逻辑舞台，本文件的坐标、尺寸、字号均以该逻辑分辨率为基准；
 * 实际渲染时的缩放与 DPR 由舞台外壳负责，不写进 token。
 */

/** V8 逻辑舞台尺寸（paint 画布 1060×510，backdrop 离屏 2120×1020 即 2 倍）。 */
export const STAGE = {
  width: 1060,
  height: 510,
  /** V8 场景离屏缓存使用的固定缩放倍数。 */
  sceneryScale: 2,
} as const;

/** V8 基础色板：paint() 里的 ink / gold / white，以及各绘制分支实际使用的固定色。 */
export const PALETTE = {
  ink: '#19102e',
  gold: '#ffdc59',
  white: '#fff3da',
  /** 按钮脉冲描边与选中高亮（button()、gallery 播放态）。 */
  goldSoft: '#ffe28a',
  /** 按钮悬停高亮与 winIntro 光斑。 */
  goldGlow: '#ffd86b',
  /** 牌堆底座（stack() 抽牌堆）。 */
  pileFill: '#092631',
  pileBorder: '#528989',
  /** 牌堆数量条。 */
  pileLabelFill: '#071929',
  pileLabelBorder: '#547478',
  /** 弃牌堆卡背的三档描边。 */
  cardEdge: ['#fff2cb', '#c2a585', '#735343'] as const,
  cardBackFill: '#24264c',
  cardBackBorder: '#f7cf86',
  cardBackInner: '#b1976e',
  cardBackGlyph: '#ebbb77',
  /** popup() 面板与遮罩。 */
  panelFill: '#10253a',
  panelBorder: '#ceaa70',
  overlayInner: 'rgba(12,5,34,0.78)',
  overlayOuter: 'rgba(12,5,34,0.93)',
  /** button() 默认外观。 */
  buttonFill: '#233853',
  buttonFaceDisabled: '#192738',
  buttonBorderDisabled: '#425066',
  buttonTextDisabled: '#9589ab',
  buttonBorderActive: '#ac936d',
  buttonBorderHover: '#f0d9a4',
  buttonGoldBorder: '#fff1a7',
  buttonGoldBorderHover: '#fff6c9',
  /** 危险 / 安全状态（拆除牌计数、音乐开关）。 */
  dangerFill: '#9f173c',
  dangerBorder: '#ffb798',
  safeFill: '#145747',
  safeBorder: '#84efc5',
  /** 名牌与淘汰。 */
  plateActiveBorder: '#9470b1',
  plateDeadBorder: '#7c688e',
  plateDeadText: '#d9cfe8',
  deadStampFill: '#b3163b',
  hitFlash: '#ff3b5c',
  turnBadgeFill: '#c21f3f',
} as const;

/** 四套主题：settings() 中的 themes 表与 midnight() 的天空渐变、body 背景一一对应。 */
export interface VisualTheme {
  /** 主题序号，与 V8 pref.style 一致。 */
  id: number;
  /** V8 主题标题。 */
  title: string;
  /** V8 曲目名（BGM 索引与 id 相同）。 */
  track: string;
  /** settings() 预览里的天幕底色。 */
  sky: string;
  /** settings() 预览里的牌桌毡面。 */
  felt: string;
  /** 主题强调色。 */
  accent: string;
  /** backdrop() 设置的 document.body 背景色。 */
  bodyBackground: string;
  /** midnight() 使用的天空渐变（自上而下）。 */
  skyGradient: readonly [string, string, string, string];
  /** 主题头像精灵索引（V8 主题预览与 winIntro 使用）。 */
  avatarIndex: number;
}

export const THEMES: readonly VisualTheme[] = [
  {
    id: 0,
    title: '午夜天台',
    track: '月光摇摆',
    sky: '#24224b',
    felt: '#226467',
    accent: '#ffc666',
    bodyBackground: '#080f22',
    skyGradient: ['#0a1230', '#31356a', '#a15c80', '#feac79'],
    avatarIndex: 16,
  },
  {
    id: 1,
    title: '暗夜古堡',
    track: '迷雾回声',
    sky: '#170d29',
    felt: '#45233b',
    accent: '#ff6872',
    bodyBackground: '#060510',
    skyGradient: ['#080816', '#261630', '#84314e', '#bd5542'],
    avatarIndex: 5,
  },
  {
    id: 2,
    title: '暖灯山居',
    track: '橘色晚风',
    sky: '#c8533a',
    felt: '#8b3328',
    accent: '#ffdc83',
    bodyBackground: '#30141e',
    skyGradient: ['#bc5060', '#fe9656', '#ffd988', '#f18451'],
    avatarIndex: 0,
  },
  {
    id: 3,
    title: '极光雪林',
    track: '北境星河',
    sky: '#17406f',
    felt: '#215178',
    accent: '#76ffe2',
    bodyBackground: '#0a1d35',
    skyGradient: ['#071936', '#184659', '#4588a3', '#ceeced'],
    avatarIndex: 9,
  },
] as const;

/** 牌堆与卡牌几何：stack()、tile()、hand()、layout()、grid()。 */
export const CARD_METRICS = {
  /** 抽牌堆 / 弃牌堆底座。 */
  pile: { width: 96, height: 94, radius: 15, borderWidth: 1.5 },
  /** 牌堆里叠放的卡背。 */
  stackCard: { width: 90, height: 88, radius: 12 },
  /** 牌堆数量条。 */
  pileLabel: { width: 106, height: 25, radius: 11, fontSize: 16 },
  /** hand() 单行布局。 */
  handSingleRow: { step: 112, span: 600, maxWidth: 104, y: 406 },
  /** hand() 双行布局（普通牌在上、猫牌在下）。 */
  handDoubleRow: { step: 86, span: 600, maxWidth: 66, firstRowY: 355, rowGap: 94 },
  /** 手牌间距（layout() 的 step-6）。 */
  handGap: 6,
  /** 选中上浮与悬停上浮。 */
  selectLift: 22,
  hoverLift: 12,
  selectScale: 0.07,
  hoverScale: 0.03,
  /** tile() 卡面尺寸与名称条。 */
  tile: { labelHeight: 25, labelRadius: 11, labelFontSize: 16, labelWidthRatio: 0.82 },
  /** 手牌同名牌计数徽标。 */
  groupBadge: { width: 39, height: 22, radius: 10, fontSize: 15 },
} as const;

/** 玩家区域：board() 的对手区与自己区。 */
export const PLAYER_METRICS = {
  opponent: {
    avatarSize: 74,
    avatarRadius: 37,
    plate: { width: 154, height: 31, radius: 15 },
    plateOffsetY: 28,
    plateNameFontSize: 16,
    plateNameMaxWidth: 86,
    ringRadius: 42,
    turnGlowRadius: 66,
    hitFlashRadius: 35,
    deathSink: 5,
  },
  self: {
    avatarSize: 43,
    avatarRadius: 21,
    nameX: 147,
    nameMaxWidth: 126,
    nameFontSize: 17,
    turnGlowRadius: 46,
  },
  /** 轮次徽标（×2 / +2）。 */
  turnBadge: { width: 44, height: 22, radius: 11, fontSize: 14 },
} as const;

/** 文字层级：paint() 的默认 18，以及各处显式字号。 */
export const TYPOGRAPHY = {
  body: 18,
  title: 27,
  sectionTitle: 22,
  name: 17,
  opponentName: 16,
  turn: 19,
  button: 18,
  cardLabel: 16,
  winnerLetter: 46,
  winnerName: 22,
  hint: 16,
  log: 17,
} as const;

/** 面板与按钮几何：popup()、button()。 */
export const PANEL_METRICS = {
  popup: { x: 104, y: 49, width: 852, height: 416, radius: 34, borderWidth: 3, titleY: 90 },
  button: { height: 43, radius: 14, shadowOffset: 4, pressOffset: 2, borderWidth: 1.4, bounceMs: 160 },
  toast: { height: 34, radius: 17 },
  /** 观战条滑入高度。 */
  spectatorBarHeight: 132,
  /** 结算卡片缩放。 */
  settleScaleFrom: 0.94,
  settleDurationMs: 260,
} as const;

/** 回合与状态反馈的时间参数（board() / hover() / bump()）。 */
export const FEEDBACK_TIMING = {
  /** 当前玩家呼吸周期。 */
  breathePeriodMs: 620,
  /** 回合/头像弹跳。 */
  turnBounceMs: 420,
  /** 淘汰收尾（灰化 + 下沉 + 印章）。 */
  deathOutroMs: 300,
  /** 数值跳动。 */
  bumpMs: 420,
  /** 悬停指数趋近时间常数。 */
  hoverTauMs: 55,
  /** 手牌弹簧刚度与阻尼，V8 hand() 使用 kk=260、cc=18。 */
  handSpring: { stiffness: 260, damping: 18 },
  /** 不同色块淡入淡出。 */
  handSelectTauMs: 48,
  /** 转场淡入。 */
  fadeMs: 220,
  /** 结算名次列表条。 */
  settleRankRowHeight: 30,
} as const;

export type ThemeId = 0 | 1 | 2 | 3;

/** 按主题序号取主题，越界时回退到午夜天台，避免设置损坏导致渲染崩溃。 */
export function getTheme(id: number): VisualTheme {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0]!;
}
