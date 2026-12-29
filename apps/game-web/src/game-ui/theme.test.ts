import { beforeEach, describe, expect, it } from 'vitest';
import { createVisualSettingsStore, VISUAL_SETTINGS_KEY } from '../visual/settings';
import {
  GAME_THEME_ATTRIBUTE,
  applyGameTheme,
  initGameTheme,
  resolveGameThemeId,
} from './theme';

function themeMeta() {
  return document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!;
}

beforeEach(() => {
  document.documentElement.removeAttribute(GAME_THEME_ATTRIBUTE);
  document.documentElement.removeAttribute('data-low-fx');
  document.head.innerHTML = '<meta name="theme-color" content="#080f22" />';
});

describe('Game UI 主题同步', () => {
  it('无主题设置时使用午夜天台，并写入根节点与 theme-color', () => {
    const store = createVisualSettingsStore({ lowFx: false, flash: true });
    const stop = initGameTheme(store, document);
    expect(document.documentElement.getAttribute(GAME_THEME_ATTRIBUTE)).toBe('0');
    expect(themeMeta().content).toBe('#080f22');
    stop();
  });

  it('visualSettings 更新后立即同步四套主题与浏览器顶栏颜色', () => {
    const store = createVisualSettingsStore({ lowFx: false, flash: true });
    const stop = initGameTheme(store, document);
    const expected = [
      { theme: 1, color: '#060510' },
      { theme: 2, color: '#30141e' },
      { theme: 3, color: '#0a1d35' },
      { theme: 0, color: '#080f22' },
    ];
    for (const item of expected) {
      store.update({ theme: item.theme });
      expect(document.documentElement.getAttribute(GAME_THEME_ATTRIBUTE)).toBe(String(item.theme));
      expect(themeMeta().content).toBe(item.color);
    }
    stop();
  });

  it('取消订阅后不再跟随 store 更新', () => {
    const store = createVisualSettingsStore({ lowFx: false, flash: true });
    const stop = initGameTheme(store, document);
    store.update({ theme: 2 });
    stop();
    store.update({ theme: 3 });
    expect(document.documentElement.getAttribute(GAME_THEME_ATTRIBUTE)).toBe('2');
  });

  it('继续使用既有 localStorage 键，刷新后可从存储恢复主题', () => {
    const store = createVisualSettingsStore({ lowFx: false, flash: true });
    store.update({ theme: 3 });
    const raw = JSON.parse(localStorage.getItem(VISUAL_SETTINGS_KEY) ?? '{}');
    expect(raw.theme).toBe(3);
    expect(localStorage.length).toBe(1);

    const reloaded = createVisualSettingsStore();
    const stop = initGameTheme(reloaded, document);
    expect(document.documentElement.getAttribute(GAME_THEME_ATTRIBUTE)).toBe('3');
    expect(themeMeta().content).toBe('#0a1d35');
    stop();
  });

  it('页面和弹层跟随已有低特效偏好，不改变主题', () => {
    const store = createVisualSettingsStore({ lowFx: true, flash: true, theme: 2 });
    const stop = initGameTheme(store, document);
    expect(document.documentElement.hasAttribute('data-low-fx')).toBe(true);
    store.update({ lowFx: false });
    expect(document.documentElement.hasAttribute('data-low-fx')).toBe(false);
    expect(document.documentElement.getAttribute(GAME_THEME_ATTRIBUTE)).toBe('2');
    stop();
  });

  it('非法主题序号回退午夜天台', () => {
    expect(resolveGameThemeId(undefined)).toBe(0);
    expect(resolveGameThemeId(99)).toBe(0);
    expect(applyGameTheme(42, document)).toBe(0);
    expect(document.documentElement.getAttribute(GAME_THEME_ATTRIBUTE)).toBe('0');
  });
});
