/**
 * 非牌桌页面主题同步。
 *
 * 主题值只来自现有 visualSettings（localStorage 键 bombcat:visual-settings:v1），
 * 不新增存储、不改变牌桌读取方式。本模块仅把主题序号映射到根节点 data-game-theme，
 * 并同步浏览器顶栏 theme-color，供 --g-* 主题变量与后续页面消费。
 */
import { getTheme } from '../visual/tokens';
import {
  visualSettings,
  type VisualSettings,
  type VisualSettingsStore,
} from '../visual/settings';

export type GameThemeId = 0 | 1 | 2 | 3;

export const GAME_THEME_ATTRIBUTE = 'data-game-theme';

/** 将设置中的主题序号收敛到牌桌支持的四套主题，缺省或非法值回退午夜天台。 */
export function resolveGameThemeId(theme: number | undefined | null): GameThemeId {
  return getTheme(theme ?? 0).id as GameThemeId;
}

/** 应用主题到根节点与 theme-color；不写入存储，不修改牌桌使用的 --v8-* 变量。 */
export function applyGameTheme(
  theme: number | undefined | null,
  doc: Document = document,
): GameThemeId {
  const resolved = getTheme(theme ?? 0);
  const id = resolved.id as GameThemeId;
  doc.documentElement.setAttribute(GAME_THEME_ATTRIBUTE, String(id));
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = resolved.bodyBackground;
  return id;
}

/**
 * 启动同步并订阅 visualSettings 更新。
 * 返回取消订阅函数；根节点属性保留最后一次主题值。
 */
export function initGameTheme(
  store: VisualSettingsStore = visualSettings,
  doc: Document = document,
): () => void {
  const sync = (settings: VisualSettings) => {
    applyGameTheme(settings.theme, doc);
    doc.documentElement.toggleAttribute("data-low-fx", settings.lowFx);
  };
  sync(store.get());
  return store.subscribe(sync);
}
