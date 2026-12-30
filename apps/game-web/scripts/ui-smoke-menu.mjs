/**
 * 本地 UI 冒烟脚本：用系统 Chrome 的 CDP 接口驱动真实页面。
 * 覆盖：16:9 至 20:9 横屏菜单分层、触控高度、弹窗边界与退出确认。
 * 用法：先启动 `pnpm dev`，再执行 `pnpm --filter @bombcat/game-web ui:smoke:menu`。
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const APP_URL = process.env.APP_URL || 'http://localhost:5200/';
const PORT = Number(process.env.CDP_PORT || 9333);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function log(...args) {
  console.log(`[ui-smoke]`, ...args);
}

async function waitFor(check, timeoutMs, intervalMs = 300) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const value = await check();
    if (value) return value;
    await sleep(intervalMs);
  }
  return null;
}

const profileDir = await mkdtemp(path.join(tmpdir(), 'boomcat-ui-'));
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--window-size=1440,1000',
    ...(process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
    'about:blank',
  ],
  { stdio: 'ignore' },
);


let socket;
let nextId = 1;
const pendingCalls = new Map();
const pageErrors = [];

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pendingCalls.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (pendingCalls.has(id)) {
        pendingCalls.delete(id);
        reject(new Error(`CDP 超时：${method}`));
      }
    }, 20000);
  });
}

async function evaluate(expression) {
  const response = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  }
  return response.result?.value;
}

async function clickText(text) {
  return evaluate(
    `(() => {
      const norm = (t) => (t || '').replace(/\\s+/g, '');
      const target = norm(${JSON.stringify(text)});
      const button = [...document.querySelectorAll('button')]
        .find((el) => !el.disabled && norm(el.textContent).includes(target));
      if (!button) return false;
      button.click();
      return true;
    })()`,
  );
}

async function clickSelector(selector) {
  return evaluate(
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el || el.disabled) return false;
      el.click();
      return true;
    })()`,
  );
}

let exitCode = 1;
try {
  const target = await waitFor(async () => {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await response.json();
      return list.find((item) => item.type === 'page') ?? null;
    } catch {
      return null;
    }
  }, 20000);
  if (!target) throw new Error('无法连接 Chrome 调试端口');

  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pendingCalls.has(message.id)) {
      const { resolve, reject } = pendingCalls.get(message.id);
      pendingCalls.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') {
      pageErrors.push(message.params.exceptionDetails?.exception?.description || '脚本异常');
    }
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__uiErrors = [];
      window.addEventListener('error', (event) => window.__uiErrors.push(String(event.message)));
      window.addEventListener('unhandledrejection', (event) => window.__uiErrors.push(String(event.reason)));`,
  });
  await send('Page.navigate', { url: APP_URL + 'demo' });
  await sleep(1600);


  log('PWA 安装资格', await send('Page.getInstallabilityErrors'));
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  async function check(label) {
    const result = await evaluate(`(() => {
      const modal = document.querySelector('.modal'); const rect = modal?.getBoundingClientRect();
      const small = [...(modal?.querySelectorAll('button,input') || [])].filter(el => !el.disabled && (el.getBoundingClientRect().height < 44 || el.getBoundingClientRect().width < 44)).map(el => [el.textContent,el.getBoundingClientRect().height]);
      return {rect: rect?.toJSON(), small, pageScroll: document.documentElement.scrollHeight > innerHeight, title: modal?.getAttribute('aria-label')};
    })()`);
    log(label, result);
    assert(result.rect && result.rect.y >= 0 && result.rect.bottom <= height, '弹窗越界: '+label);
    if (label.includes('快捷入口')) assert(result.rect.x < 60, '抽屉未靠左停靠');
    assert(!result.pageScroll, '页面纵向滚动: '+label);
    assert(!result.small.length, '触控高度不足: '+label);
    const hudHidden = await evaluate(`!document.querySelector('.menu-shell') || [...document.querySelectorAll('.turn-reminder')].every(el => getComputedStyle(el).display === 'none')`);
    assert(hudHidden, '回合提示露在菜单遮罩上方');
    const primary = await evaluate(`!document.querySelector('.settings-center footer .btn') || document.querySelector('.settings-center footer .btn').getBoundingClientRect().height >= 48`);
    assert(primary, '完成按钮高度不足');
  }
  let height;
  for (const [width,h] of [[640,360],[720,360],[800,360],[844,390],[960,540]]) {
    height=h;
    await send('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:true});
    await send('Page.navigate', {url:APP_URL+'demo'}); await sleep(900);
    const hud = await evaluate(`(() => {
      const buttons = [...document.querySelectorAll('.bc-game__head button')].filter(el => el.getBoundingClientRect().width);
      const rects = buttons.map(el => el.getBoundingClientRect());
      return rects.every(r => r.width >= 44 && r.height >= 44) && rects.every((r,i) => rects.every((other,j) => i === j || r.right <= other.left || other.right <= r.left || r.bottom <= other.top || other.bottom <= r.top));
    })()`);
    assert(hud, 'HUD 触控区域不足或入口相互遮挡');
    assert(await clickSelector('[aria-label="游戏菜单"]'), '无菜单'); await sleep(100);
    await check(`${width}x${height} 快捷入口`);
    await clickText('设置'); await sleep(100); await check('声音');
    await clickText('牌桌与卡牌'); await sleep(100); await check('主题');
    await clickText('隐私与其他'); await sleep(100); await check('隐私');
    await clickSelector('[aria-label="关闭设置中心"]'); await clickSelector('[aria-label="游戏菜单"]'); await clickText('规则'); await sleep(100); await check('规则');
    await clickText('完整规则'); await check('完整规则'); await clickSelector('[aria-label="关闭游戏规则"]');
    await clickSelector('.hud-room'); await sleep(100); await check('房间');
    await clickText('查看出牌记录'); await sleep(100); await check('记录');
    await clickText('谁拿了谁的牌'); await sleep(100); await check('拿牌记录');
    await clickSelector('[aria-label="关闭对局记录"]'); await clickSelector('[aria-label="游戏菜单"]'); await clickText('退出练习');
    assert(await evaluate(`document.querySelector('.modal')?.innerText.includes('本次练习不会保存')`), '退出确认缺失');
    await evaluate(`document.querySelector('.bc-backdrop').click()`);
    assert(await evaluate(`!!document.querySelector('.modal')`), '危险确认被遮罩关闭');
  }
  assert(!pageErrors.length, pageErrors.join(' | '));
  log('横屏菜单验证通过');
  exitCode=0;
} catch(error) { log('失败', error.message); }
finally { socket?.close(); chrome.kill('SIGTERM'); await sleep(500); await rm(profileDir,{recursive:true,force:true}); process.exit(exitCode); }
