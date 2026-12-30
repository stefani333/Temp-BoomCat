import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PALETTE, THEMES } from './visual/tokens';
import { initGameTheme } from './game-ui/theme';
import { setupStage } from './design/stage';
import './styles.css';

setupStage();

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
