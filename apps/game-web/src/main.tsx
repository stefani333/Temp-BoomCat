import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PALETTE, THEMES } from './visual/tokens';
import { initGameTheme } from './game-ui/theme';
import './styles.css';

// 手机浏览器只允许在用户手势后锁定方向或进入全屏。首次触摸时同时尝试，
// 已安装的 PWA 则由 manifest 在启动时直接使用横屏布局。
const requestLandscapePlayMode = () => {
  const root = document.documentElement as HTMLElement & { requestFullscreen?: () => Promise<void> };
  const orientation = screen.orientation as ScreenOrientation & { lock?: (value: 'landscape') => Promise<void> };
  void root.requestFullscreen?.().catch(() => undefined);
  void orientation.lock?.('landscape').catch(() => undefined);
  window.removeEventListener('pointerdown', requestLandscapePlayMode);
};
window.addEventListener('pointerdown', requestLandscapePlayMode, { once: true, passive: true });

// 在根节点提供 V8 原色，让 portal 弹层和普通页面使用同一套变量。
const midnight = THEMES[0]!;
const colors = { ...PALETTE, night: midnight.bodyBackground, sky: midnight.sky, twilight: midnight.skyGradient[1] };
for (const [name, value] of Object.entries(colors)) {
  if (typeof value === 'string') document.documentElement.style.setProperty('--v8-' + name, value);
}

// 非牌桌主题跟随 visualSettings；牌桌仍按自身 settings.theme 读取，不改存储与渲染。
initGameTheme();

// 键盘可能只改变视觉视口。仅调整浮层与表单滚动余量，避免重排牌桌。
const viewport = window.visualViewport;
if (viewport) {
  const updateViewport = () => {
    const style = document.documentElement.style;
    const zoomed = viewport.scale !== 1;
    style.setProperty('--visible-height', zoomed ? '100dvh' : viewport.height + 'px');
    style.setProperty('--visible-top', zoomed ? '0px' : viewport.offsetTop + 'px');
    const inset = zoomed ? 0 : Math.max(0, window.innerHeight - viewport.height);
    style.setProperty('--keyboard-inset', inset + 'px');
    const field = document.activeElement;
    if (inset && field instanceof HTMLInputElement) {
      const rect = field.getBoundingClientRect();
      if (rect.bottom > viewport.offsetTop + viewport.height || rect.top < viewport.offsetTop) {
        field.scrollIntoView({ block: 'center' });
      }
    }
  };
  viewport.addEventListener('resize', updateViewport);
  viewport.addEventListener('scroll', updateViewport);
  updateViewport();
}

const root = document.getElementById('root');
if (!root) throw new Error('缺少 #root 节点');

createRoot(root).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
