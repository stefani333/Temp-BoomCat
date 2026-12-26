import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PALETTE, THEMES } from './visual/tokens';
import './styles.css';

// 在根节点提供 V8 原色，让 portal 弹层和普通页面使用同一套变量。
const midnight = THEMES[0]!;
const colors = { ...PALETTE, night: midnight.bodyBackground, sky: midnight.sky, twilight: midnight.skyGradient[1] };
for (const [name, value] of Object.entries(colors)) {
  if (typeof value === 'string') document.documentElement.style.setProperty('--v8-' + name, value);
}

const root = document.getElementById('root');
if (!root) throw new Error('缺少 #root 节点');

createRoot(root).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
