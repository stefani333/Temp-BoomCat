import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// 直接读取源文件，避免 Vitest 的 CSS stub 将 ?raw 导入替换为空字符串。
const cssDir = resolve(process.cwd(), 'src/game-ui');
const tokensCss = readFileSync(resolve(cssDir, 'tokens.css'), 'utf8');
const gameUiCss = readFileSync(resolve(cssDir, 'game-ui.css'), 'utf8');

function block(css: string, selector: string) {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`找不到选择器 ${selector}`);
  const end = css.indexOf('}', start);
  return css.slice(start, end);
}

describe('Game UI tokens', () => {
  it('D.2 基础变量保持审查报告确定的数值', () => {
    const root = block(tokensCss, ':root');
    const expected = [
      '--g-bg-deep: #080f22;',
      '--g-surface: #10253a;',
      '--g-surface-panel: #10263b;',
      '--g-surface-2: #233853;',
      '--g-surface-sunken: #071929;',
      '--g-surface-overlay: rgba(12, 5, 34, 0.78);',
      '--g-surface-overlay-strong: rgba(12, 5, 34, 0.93);',
      '--g-border: #ac936d;',
      '--g-border-strong: #ceaa70;',
      '--g-border-bright: #f0d9a4;',
      '--g-border-subtle: #425066;',
      '--g-border-danger: #ffb798;',
      '--g-text: #fff3da;',
      '--g-text-muted: #c6d6e9;',
      '--g-text-faint: #a0b6cf;',
      '--g-ink: #19102e;',
      '--g-text-on-gold: #361e1a;',
      '--g-gold: #ffdc59;',
      '--g-gold-soft: #ffe28a;',
      '--g-gold-glow: #ffd86b;',
      '--g-mint: #84efc5;',
      '--g-mint-deep: #145747;',
      '--g-danger: #9f173c;',
      '--g-danger-border: #ffb798;',
      '--g-disabled: #192738;',
      '--g-disabled-border: #425066;',
      '--g-disabled-text: #9589ab;',
      '--g-focus: rgba(255, 220, 89, 0.42);',
      '--g-radius-xs: 10px;',
      '--g-radius-sm: 14px;',
      '--g-radius-md: 18px;',
      '--g-radius-lg: 24px;',
      '--g-radius-xl: 32px;',
      '--g-radius-pill: 999px;',
      '--g-space-1: 4px;',
      '--g-space-2: 8px;',
      '--g-space-3: 12px;',
      '--g-space-4: 16px;',
      '--g-space-5: 20px;',
      '--g-space-6: 24px;',
      '--g-space-7: 32px;',
      '--g-space-8: 48px;',
      '--g-gutter-mobile: 16px;',
      '--g-gutter-desktop: 32px;',
      '--g-topbar-h: 56px;',
      '--g-dock-h: 72px;',
      '--g-tap: 44px;',
      '--g-cta-h: 52px;',
      '--g-dur-press: 120ms;',
      '--g-dur-fast: 160ms;',
      '--g-dur-page: 220ms;',
      '--g-dur-sheet: 280ms;',
      '--g-dur-slow: 420ms;',
    ];
    for (const line of expected) expect(root).toContain(line);
  });

  it('四套主题的天空、毡面、强调色与页面底色均与牌桌一致', () => {
    const themes = [
      {
        id: '0',
        values: [
          '--g-bg-deep: #080f22;',
          '--g-sky-1: #0a1230;',
          '--g-sky-2: #31356a;',
          '--g-sky-3: #a15c80;',
          '--g-sky-4: #feac79;',
          '--g-felt: #226467;',
          '--g-theme-accent: #ffc666;',
        ],
      },
      {
        id: '1',
        values: [
          '--g-bg-deep: #060510;',
          '--g-sky-1: #080816;',
          '--g-sky-2: #261630;',
          '--g-sky-3: #84314e;',
          '--g-sky-4: #bd5542;',
          '--g-felt: #45233b;',
          '--g-theme-accent: #ff6872;',
        ],
      },
      {
        id: '2',
        values: [
          '--g-bg-deep: #30141e;',
          '--g-sky-1: #bc5060;',
          '--g-sky-2: #fe9656;',
          '--g-sky-3: #ffd988;',
          '--g-sky-4: #f18451;',
          '--g-felt: #8b3328;',
          '--g-theme-accent: #ffdc83;',
        ],
      },
      {
        id: '3',
        values: [
          '--g-bg-deep: #0a1d35;',
          '--g-sky-1: #071936;',
          '--g-sky-2: #184659;',
          '--g-sky-3: #4588a3;',
          '--g-sky-4: #ceeced;',
          '--g-felt: #215178;',
          '--g-theme-accent: #76ffe2;',
        ],
      },
    ];
    for (const theme of themes) {
      const css = block(tokensCss, `[data-game-theme='${theme.id}']`);
      for (const value of theme.values) expect(css).toContain(value);
    }
  });

  it('交互底座保持触控尺寸、指针隔离与减少动效规则', () => {
    expect(gameUiCss).toContain('.g-btn--lg');
    expect(gameUiCss).toContain('min-height: var(--g-cta-h);');
    expect(gameUiCss).toContain('min-height: var(--g-tap);');
    expect(gameUiCss).toContain('width: var(--g-tap);');
    expect(gameUiCss).toContain('height: var(--g-tap);');
    expect(gameUiCss).toContain('pointer-events: none;');
    expect(gameUiCss).toContain('@media (prefers-reduced-motion: reduce)');
    expect(gameUiCss).toContain('.g-backdrop[data-low-fx=\'true\'] .g-backdrop__stars');
  });
});
