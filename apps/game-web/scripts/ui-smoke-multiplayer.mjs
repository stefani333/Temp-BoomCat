/**
 * 多人联机 UI 冒烟：两个独立 Chrome 实例模拟两名游客。
 * 覆盖：创建房间、邀请链接自动加入、准备、开局、双方拿到手牌、解散投票与拒绝后继续对局。
 * 用法：
 *   1. game-server 以 BOMBCAT_STORE=memory 启动（端口 7001）
 *   2. game-web dev server 启动（端口 5200，已配置 /api 与 /socket.io 代理）
 *   3. pnpm --filter @bombcat/game-web ui:smoke:mp
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const APP_URL = process.env.APP_URL || 'http://localhost:5200/';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function log(...args) {
  console.log('[ui-smoke:mp]', ...args);
}

class CdpClient {
  constructor(port, label) {
    this.port = port;
    this.label = label;
    this.nextId = 1;
    this.pending = new Map();
    this.errors = [];
    this.child = null;
  }

  async launch() {
    this.profile = await mkdtemp(path.join(tmpdir(), `boomcat-mp-${this.label}-`));
    this.child = spawn(CHROME, [
      '--headless=new',
      `--remote-debugging-port=${this.port}`,
      `--user-data-dir=${this.profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--window-size=1280,960',
      'about:blank',
    ], { stdio: 'ignore' });

    const target = await this.waitFor(async () => {
      try {
        const response = await fetch(`http://127.0.0.1:${this.port}/json/list`);
        const list = await response.json();
        return list.find(item => item.type === 'page') ?? null;
      } catch {
        return null;
      }
    }, 20_000);
    if (!target) throw new Error(`[${this.label}] 无法连接 Chrome 调试端口`);
    const wsUrl = target.webSocketDebuggerUrl
      || (target.devtoolsFrontendUrl?.match(/ws=([^&]+)/)?.[1]
        ? `ws://${target.devtoolsFrontendUrl.match(/ws=([^&]+)/)[1]}`
        : null);
    if (!wsUrl) throw new Error(`[${this.label}] 调试目标缺少 WebSocket 地址：${JSON.stringify(target)}`);

    this.socket = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      this.socket.addEventListener('open', resolve, { once: true });
      this.socket.addEventListener('error', reject, { once: true });
    });
    this.socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      }
      if (message.method === 'Page.javascriptDialogOpening') {
        void this.send('Page.handleJavaScriptDialog', { accept: true });
      }
      if (message.method === 'Runtime.exceptionThrown') {
        this.errors.push(
          message.params.exceptionDetails?.exception?.description
            || message.params.exceptionDetails?.text
            || '脚本异常'
        );
      }
    });
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    if (process.env.MOBILE_UI === '1') {
      await this.send('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 3, mobile: true,
      });
      await this.send('Emulation.setTouchEmulationEnabled', { enabled: true });
      await this.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `window.WebSocket = class extends WebSocket {
          constructor(...args) {
            super(...args);
            if (this.url.includes('/socket.io/')) window.__gameSocket = this;
          }
        }`,
      });
    }
    await this.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `window.__uiErrors = [];
        window.addEventListener('error', event => window.__uiErrors.push(String(event.message)));
        window.addEventListener('unhandledrejection', event => window.__uiErrors.push(String(event.reason)));`,
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`[${this.label}] CDP 超时：${method}`));
        }
      }, 20_000);
    });
  }

  async evaluate(expression) {
    const response = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (response.exceptionDetails) {
      throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
    }
    return response.result?.value;
  }

  async navigate(url) {
    await this.send('Page.navigate', { url });
    await sleep(1200);
  }

  async clickText(text) {
    return this.evaluate(
      `(() => {
        const norm = value => (value || '').replace(/\\s+/g, '');
        const target = norm(${JSON.stringify(text)});
        const button = [...document.querySelectorAll('button')]
          .find(el => !el.disabled && norm(el.getAttribute('aria-label') || el.textContent).includes(target));
        if (!button) return false;
        button.click();
        return true;
      })()`
    );
  }

  async text(selector) {
    return this.evaluate(
      `document.querySelector(${JSON.stringify(selector)})?.innerText?.trim() || ''`
    );
  }

  async fill(selector, value) {
    return this.evaluate(
      `(() => {
        const input = document.querySelector(${JSON.stringify(selector)});
        if (!input) return false;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, ${JSON.stringify(value)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`
    );
  }

  async waitFor(check, timeoutMs, label) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const value = await check();
      if (value) return value;
      await sleep(250);
    }
    throw new Error(`[${this.label}] 等待超时：${label}`);
  }

  async close() {
    try {
      this.socket?.close();
    } catch {
      // 忽略关闭异常。
    }
    this.child?.kill('SIGKILL');
    if (this.profile) await rm(this.profile, { recursive: true, force: true }).catch(() => undefined);
  }
}

const host = new CdpClient(9441, 'host');
const guest = new CdpClient(9442, 'guest');
let exitCode = 1;

try {
  await host.launch();
  await guest.launch();
  await host.navigate(APP_URL);
  await guest.navigate(APP_URL);

  log('进入多人联机入口');
  if (!(await host.clickText('多人联机'))) throw new Error('未找到多人联机入口');
  await host.waitFor(async () => (await host.text('.topbar h2')).includes('创建或加入房间'), 8_000, '联机大厅');

  log('创建 2 人房间');
  await host.clickText('2 人');
  if (!(await host.clickText('创建房间'))) throw new Error('创建房间按钮不可用');
  await host.waitFor(async () => (await host.text('.topbar__eyebrow')).includes('房间号'), 10_000, '房间创建');
  const eyebrow = await host.text('.topbar__eyebrow');
  const codeMatch = eyebrow.match(/[A-HJ-NP-Z2-9]{6}/);
  if (!codeMatch) throw new Error(`未从页面读取到房间号：${eyebrow}`);
  const roomCode = codeMatch[0];
  log('房间号', roomCode);

  if (process.env.MOBILE_UI !== '1') {
    // 桌面窄侧栏与超宽显示器必须保留和手机横屏相同的座位、邀请、操作分区。
    for (const [width, height] of [[546,793], [1280,720], [1440,900], [1920,1080], [2560,1080]]) {
      await host.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await host.waitFor(() => host.evaluate(`(() => {
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        const stage = rect('.mp-waiting');
        const seats = rect('.mp-waiting__seats');
        const info = rect('.mp-waiting__info');
        const actions = rect('.mp-waiting__actions');
        return innerWidth === ${width} && innerHeight === ${height}
          && stage.width / stage.height >= 1.77 && stage.width / stage.height <= 2.23
          && Math.abs(stage.left * 2 + stage.width - innerWidth) < 1
          && Math.abs(stage.top * 2 + stage.height - innerHeight) < 1
          && seats.right <= info.left && info.bottom <= actions.top
          && [...document.querySelectorAll('.mp-waiting button')].every(button => {
            const r = button.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= innerWidth &&
              r.top >= 0 && r.bottom <= innerHeight;
          });
      })()`), 4000, '桌面横屏等待房间 ' + width + '×' + height);
      log('桌面横屏房间通过', width, height);
    }
    await host.send('Emulation.clearDeviceMetricsOverride');
  }

  if (process.env.MOBILE_UI === '1') {
    await guest.clickText('多人联机');
    const input = '.bc-lobby__card--join input';
    await guest.waitFor(() => guest.evaluate(`!!document.querySelector('${input}:enabled')`), 8000, '房间号输入');
    await guest.evaluate(`document.querySelector('${input}').focus()`);
    await guest.fill(input, roomCode);
    for (const height of [420, 844]) {
      await guest.send('Emulation.setDeviceMetricsOverride', { width: 390, height, deviceScaleFactor: 3, mobile: true });
      await sleep(200);
      if (await guest.evaluate(`document.querySelector('${input}').value`) !== roomCode) throw new Error('视口变化丢失输入');
    }
    if (!await guest.clickText('加入房间')) throw new Error('房间号加入失败');
  } else {
    log('第二名游客通过邀请链接进入昵称确认页');
    await guest.navigate(`${APP_URL}?room=${roomCode}`);
    await guest.waitFor(async () => (await guest.text('.bc-title')).includes(roomCode), 12_000, '邀请昵称确认页');
    if (!(await guest.fill('.panel input', '小炸弹'))) throw new Error('邀请昵称输入框不可用');
    if (!(await guest.clickText('加入房间'))) throw new Error('昵称确认后加入房间按钮不可用');
  }
  await guest.waitFor(async () => (await guest.text('.topbar__eyebrow')).includes(roomCode), 12_000, '邀请链接加入房间');
  await host.waitFor(async () => (await host.evaluate('document.querySelectorAll(".bc-seat-card:not(.bc-seat-card--empty)").length')) === 2, 8_000, '房主看到两人');

  log('第二名游客准备');
  if (!(await guest.clickText('准备'))) throw new Error('准备按钮不可用');
  // 客人点击准备后，房主应看到两名在线成员（在线圆点不含离线态）。
  await host.waitFor(
    async () => (await host.evaluate('document.querySelectorAll(".bc-seat-card .bc-online-dot:not(.bc-online-dot--off)").length')) >= 2,
    8_000,
    '房主看到两名在线成员'
  );

  log('房主准备并开始游戏');
  if (!(await host.clickText('准备'))) throw new Error('房主准备按钮不可用');
  await host.waitFor(
    async () => (await host.evaluate('document.querySelectorAll(".bc-seat-card .bc-pill--ready").length')) >= 2,
    8_000,
    '房主自己准备完成'
  );
  // P-22（2026-12-14）：等待期房主可移除任意其他玩家，在线且已准备也不受限。
  const hostRemove = await host.evaluate(
    `[...document.querySelectorAll('button')].filter(el => el.textContent.includes('移出')).length`,
  );
  if (hostRemove !== 1) throw new Error(`房主对其他成员未显示移出入口：${hostRemove}`);
  const guestRemove = await guest.evaluate(
    `[...document.querySelectorAll('button')].filter(el => el.textContent.includes('移出')).length`,
  );
  if (guestRemove !== 0) throw new Error('非房主看到移出入口');
  if (!(await host.clickText('移出'))) throw new Error('移出入口不可点击');
  await sleep(300);
  if (!(await host.evaluate(`Boolean(document.querySelector('.modal'))`))) {
    throw new Error('移除确认浮层未出现');
  }
  const cancelRemove = await host.evaluate(
    `(() => {
      const btn = [...document.querySelectorAll('.modal button')].find(el => el.textContent.trim() === '取消');
      if (!btn) return false;
      btn.click();
      return true;
    })()`
  );
  if (!cancelRemove) throw new Error('移除确认浮层缺少取消按钮');
  await sleep(300);
  if (!(await host.clickText('开始游戏'))) throw new Error('开始游戏按钮不可用');
  await host.waitFor(async () => (await host.evaluate('Boolean(document.querySelector(".hand-zone"))')), 12_000, '房主进入牌桌');
  await guest.waitFor(async () => (await guest.evaluate('Boolean(document.querySelector(".hand-zone"))')), 12_000, '客人进入牌桌');

  // V8 由画布绘制，逐张手牌保留在可访问的 React 镜像列表。
  const handCount = `(() => {
    const canvas = document.querySelector('.bc-table-stage canvas');
    if (!canvas?.width || !canvas.height || !canvas.getContext('2d')) return 0;
    return document.querySelectorAll('[aria-label="我的手牌列表"] button').length;
  })()`;
  const hostHand = await host.evaluate(handCount);
  const guestHand = await guest.evaluate(handCount);
  if (hostHand !== 5 || guestHand !== 5) throw new Error(`手牌渲染异常：host=${hostHand} guest=${guestHand}`);
  log('双方手牌数量', hostHand, guestHand);

  if (process.env.MOBILE_UI === '1') {
    for (const [width, height] of [[390,844], [844,390], [768,1024], [1024,768], [360,740]]) {
      await host.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 3, mobile: true });
      await sleep(350);
      const ok = await host.evaluate(`(() => {
        const canvas = document.querySelector('.bc-table-stage canvas');
        const rect = canvas.getBoundingClientRect();
        return rect.width > 0 && Math.abs(canvas.width - rect.width * 2) <= 1 &&
          Math.abs(canvas.height - rect.height * 2) <= 1 && document.documentElement.scrollWidth <= innerWidth;
      })()`);
      if (!ok || await host.evaluate(handCount) !== 5) throw new Error('尺寸或手牌异常 ' + width);
      for (const label of ['游戏规则', '房间信息']) {
        await host.clickText('游戏菜单');
        await host.waitFor(() => host.evaluate(`(() => {
          const button = [...document.querySelectorAll('.modal .bc-menu button')]
            .find(el => el.innerText.includes('${label}') && el.getClientRects().length);
          if (!button) return false;
          button.click();
          return true;
        })()`), 3000, '游戏菜单入口 ' + label);
        await host.waitFor(() => host.evaluate(`(() => {
          const modal = document.querySelector('.modal');
          if (!modal || modal.getAnimations().length) return false;
          const rect = modal.getBoundingClientRect();
          return modal.querySelector('h3').innerText.includes('${label}') && rect.top >= -1 &&
            rect.bottom <= innerHeight + 1 && modal.contains(document.activeElement);
        })()`), 3000, label + ' 布局或焦点异常 ' + width);
        await host.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
        await sleep(200);
      }
      log('牌桌、规则与房间信息检查通过', width, height);
    }
    await guest.evaluate('window.__gameSocket.close(); window.__gameSocket = null');
    await guest.waitFor(() => guest.evaluate('window.__gameSocket?.readyState === 1'), 15000, '断线后重新连接');
    await guest.waitFor(async () => await guest.evaluate(handCount) === 5 &&
      !await guest.evaluate("document.body.innerText.includes('正在自动重连')"), 8000, '恢复牌桌');
    await host.evaluate(`window.Audio = class extends Audio {
      constructor(src) {
        super(src);
        this.addEventListener('playing', () => { if (this.loop) window.__music = this; });
      }
    }; true`);
    await host.clickText('游戏菜单');
    await sleep(350);
    const point = await host.evaluate(`(() => {
      const button = [...document.querySelectorAll('.bc-menu button')].find(b => b.textContent.includes('背景音乐'));
      button.scrollIntoView({block:'center'});
      const r = button.getBoundingClientRect();
      return {x: r.left + r.width / 2, y: r.top + r.height / 2};
    })()`);
    await host.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await host.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(500);
    if (!await host.evaluate("document.querySelector('[role=switch][aria-label=背景音乐]')?.getAttribute('aria-checked') === 'true'")) throw new Error('触摸未开启音乐');
    await host.waitFor(() => host.evaluate('window.__music?.paused === false'), 5000, '首次触摸播放');
    await host.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide'))");
    if (!await host.evaluate('window.__music.paused')) throw new Error('隐藏后仍播放');
    await host.evaluate("window.dispatchEvent(new PageTransitionEvent('pageshow'))");
    await host.waitFor(() => host.evaluate('!window.__music.paused'), 5000, '恢复播放');
    await host.clickText('全部静音');
    await sleep(200);
    if (!await host.evaluate('window.__music.paused')) throw new Error('静音未生效');
    await host.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await sleep(300);
  }

  log('房主离开触发解散投票');
  await host.clickText('游戏菜单');
  await sleep(300);
  if (!(await host.clickText('离开房间'))) throw new Error('离开房间按钮不可用');
  await sleep(500);
  // PD-11：离开房间会先展示站内确认浮层，与「申请解散房间」区分；确认后才发起服务端请求。
  if (!(await host.clickText('确认离开'))) throw new Error('离开确认浮层未出现');
  await guest.waitFor(async () => (await guest.text('.modal h3')).includes('解散投票'), 10_000, '客人收到投票浮层');
  // 规则 12.5.3：对局中退出转为投票后，申请者必须留在房间并看到投票，而不是离开页面。
  const hostVoteVisible = await host.evaluate(`Boolean(document.querySelector('.bc-vote'))`);
  if (!hostVoteVisible) throw new Error('对局中离开后发起人未留在牌桌投票浮层');
  if (!(await guest.clickText('继续对局'))) throw new Error('拒绝投票按钮不可用');

  log('客人拒绝后回到对局');
  await guest.waitFor(async () => !(await guest.evaluate('Boolean(document.querySelector(".modal"))')), 10_000, '投票浮层关闭');
  const tableBack = await guest.evaluate('Boolean(document.querySelector(".hand-zone"))');
  if (!tableBack) throw new Error('拒绝解散后未回到牌桌');

  log('PD-11：游戏菜单申请解散（取消不发起，确认真实调用 vote.start）');
  if (!(await host.clickText('游戏菜单'))) throw new Error('游戏菜单按钮不可用');
  await sleep(400);
  if (!(await host.clickText('申请解散房间'))) throw new Error('菜单中未找到申请解散房间');
  await sleep(400);
  const confirmText = await host.evaluate(`document.querySelector('.modal')?.innerText || ''`);
  if (!confirmText.includes('一票否决') || !confirmText.includes('2 分钟')) {
    throw new Error('申请解散确认弹窗缺少一票否决或时限说明');
  }
  if (!(await host.clickText('取消'))) throw new Error('申请解散确认弹窗缺少取消按钮');
  await sleep(600);
  if (await host.evaluate(`Boolean(document.querySelector('.bc-vote'))`)) {
    throw new Error('取消申请解散后仍出现了投票浮层');
  }
  if (await guest.evaluate(`Boolean(document.querySelector('.bc-vote'))`)) {
    throw new Error('取消申请解散后客人仍收到投票');
  }

  await host.clickText('游戏菜单');
  await sleep(300);
  await host.clickText('申请解散房间');
  await sleep(300);
  if (!(await host.clickText('确认发起投票'))) throw new Error('无法确认发起投票');
  await guest.waitFor(async () => (await guest.text('.modal h3')).includes('解散投票'), 8_000, '菜单发起后客人收到投票');
  const hostInVote = await host.evaluate(`Boolean(document.querySelector('.bc-vote'))`);
  if (!hostInVote) throw new Error('菜单发起投票后发起人未看到投票浮层');

  log('PD-11：全员同意后按规则解散房间');
  if (!(await guest.clickText('同意解散'))) throw new Error('同意解散按钮不可用');
  await guest.waitFor(
    async () => (await guest.evaluate(`document.body.innerText.includes('房间已解散')`)),
    10_000,
    '客人看到房间已解散'
  );
  await host.waitFor(
    async () => (await host.evaluate(`document.body.innerText.includes('房间已解散')`)),
    10_000,
    '房主看到房间已解散'
  );

  const hostErrors = await host.evaluate('window.__uiErrors || []');
  const guestErrors = await guest.evaluate('window.__uiErrors || []');
  const allErrors = [...hostErrors, ...guestErrors, ...host.errors, ...guest.errors];
  if (allErrors.length) throw new Error(`页面出现异常：${allErrors.join(' | ')}`);

  log('通过：创建、加入、准备、开局、手牌渲染、离开触发投票、拒绝后继续、菜单申请解散与全员同意解散');
  exitCode = 0;
} catch (error) {
  log('失败：', error instanceof Error ? `${error.message}\n${error.stack}` : String(error));
} finally {
  await host.close();
  await guest.close();
  process.exit(exitCode);
}
