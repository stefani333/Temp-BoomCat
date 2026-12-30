/**
 * 对局结束返回大厅 UI 冒烟：两个独立 Chrome 实例真实联机完成一局，再分别返回大厅。
 * 覆盖：邀请昵称加入、房主移出在线且已准备的客人、被移出者回大厅、换昵称重新加入、
 * 准备、开局、打完整局、结束页返回大厅、非房主发起再来一局回到原房间、
 * 第二局重新准备并开局、另一方仍可查看结果、
 * 双方返回大厅后可重新创建房间，且不出现「当前连接不在任何房间内」错误。
 * 用法：
 *   1. game-server 以 BOMBCAT_STORE=memory 启动（端口 7001）
 *   2. game-web dev server 启动（端口 5200）
 *   3. pnpm --filter @bombcat/game-web ui:smoke:finish
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const APP_URL = process.env.APP_URL || 'http://localhost:5200/';
const landscape = process.env.LANDSCAPE_UI === '1';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function log(...args) {
  console.log('[ui-smoke:finish]', ...args);
}

class CdpClient {
  views = 0;
  finals = [];

  inspectFrame(frame) {
    if (!frame.startsWith('42[')) return;
    const [event, packet] = JSON.parse(frame.slice(2));
    if (event !== 'game.view' && event !== 'game.final_view') return;
    const view = packet.data;
    this.views++;
    if ('drawPile' in view || view.players.some(player => 'hand' in player)
      || (view.pending?.seenCards && view.pending.sourcePlayerId !== view.myPlayerId)) {
      this.errors.push('个人视图含未授权字段');
    }
    if (event === 'game.final_view') {
      this.finals.push({ game: view.gameId, version: view.stateVersion,
        winner: view.winnerPlayerId, viewer: view.myPlayerId,
        seats: view.players.map(p => [p.id, p.seat, p.alive, p.name]) });
    }
  }

  constructor(port, label) {
    this.port = port;
    this.label = label;
    this.nextId = 1;
    this.pending = new Map();
    this.errors = [];
    this.child = null;
  }

  async launch() {
    this.profile = await mkdtemp(path.join(tmpdir(), `boomcat-fin-${this.label}-`));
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
    const wsUrl = target.webSocketDebuggerUrl;
    if (!wsUrl) throw new Error(`[${this.label}] 调试目标缺少 WebSocket 地址`);

    this.socket = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      this.socket.addEventListener('open', resolve, { once: true });
      this.socket.addEventListener('error', reject, { once: true });
    });
    this.socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.method === 'Network.webSocketFrameReceived') {
        try { this.inspectFrame(message.params.response.payloadData); }
        catch { this.errors.push('无法检查联机视图'); }
      }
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
    await this.send('Network.enable');
    if (landscape) {
      await this.send('Emulation.setDeviceMetricsOverride', {
        width: this.label === 'host' ? 640 : 800, height: 360, deviceScaleFactor: 1, mobile: true,
      });
      await this.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 48, bottom: 34, left: 48 } });
      await this.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    } else if (process.env.MOBILE_UI === '1') {
      await this.send('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 3, mobile: true,
      });
      await this.send('Emulation.setTouchEmulationEnabled', { enabled: true });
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
          .find(el => !el.disabled && norm(el.textContent).includes(target));
        if (!button) return false;
        button.click();
        return true;
      })()`
    );
  }

  /** 按精确文案点击按钮，避免「准备」误命中「取消准备」。 */
  async clickExact(text) {
    return this.evaluate(
      `(() => {
        const button = [...document.querySelectorAll('button')]
          .find(el => !el.disabled && el.textContent.trim() === ${JSON.stringify(text)});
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

  /** 等待指定文案的按钮变为可点击；返回大厅后大厅会重新连接联机服务，需要等待按钮恢复。 */
  async waitEnabled(text, timeoutMs, label) {
    return this.waitFor(
      () => this.evaluate(
        `(() => {
          const norm = value => (value || '').replace(/\\s+/g, '');
          const target = norm(${JSON.stringify(text)});
          return [...document.querySelectorAll('button')]
            .some(el => !el.disabled && norm(el.textContent).includes(target));
        })()`
      ),
      timeoutMs,
      label,
    );
  }

  async buttons() {
    return this.evaluate(
      `[...document.querySelectorAll('button')].map(el => (el.disabled ? '[disabled] ' : '') + el.textContent.trim())`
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

const host = new CdpClient(9451, 'host');
const guest = new CdpClient(9452, 'guest');

async function compareResults(round) {
  const results = await Promise.all([host, guest].map(async client => {
    if (client.finals.length !== round || client.views <= round) throw new Error('个人视图或终局次数异常');
    const { viewer, ...summary } = client.finals[round - 1];
    // “我”徽标随视角变化，只比较名次和姓名文本，并单独核对个人座位。
    const names = await client.evaluate(`[...document.querySelectorAll('.bc-results .seat__name')].map(el =>
      [...el.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join(''))`);
    if (landscape) {
      for (const label of ['关键回合', '对局回顾', '玩家结果']) {
        if (!await client.clickExact(label)) throw new Error('缺少结算详情入口：' + label);
        await client.waitFor(() => client.evaluate(`(() => {
          const current = document.querySelector('.bc-result-page [data-selected=true]');
          const buttons = [...document.querySelectorAll('.result-actions button')];
          return document.documentElement.scrollHeight <= innerHeight && current?.clientHeight > 0 &&
            current.querySelector('h3')?.textContent === ${JSON.stringify(label)} &&
            buttons.length === 4 && buttons.every(button => {
              const r = button.getBoundingClientRect();
              return r.height >= 48 && r.bottom <= innerHeight - 34 && r.left >= 48 && r.right <= innerWidth - 48;
            });
        })()`), 3000, `横屏结算内容和操作按钮可见：${label}`);
      }
    }
    const mine = await client.text('.bc-results .seat:has(.bc-pill--me) .seat__index');
    const winnerName = await client.text('.result-hero h1');
    if (mine !== '座位 ' + summary.seats.find(p => p[0] === viewer)?.[1] ||
      winnerName !== summary.seats.find(p => p[0] === summary.winner)?.[3] ||
      names[0] !== '第 1 名 · ' + winnerName) throw new Error('显示座位或胜者与终局视图不符');
    if (!summary.winner || !viewer || names.length !== 2 ||
      !names.every((name, i) => name.includes('第 ' + (i + 1) + ' 名'))) throw new Error('终局身份或名次缺失');
    return JSON.stringify([summary, names, winnerName]);
  }));
  if (results[0] !== results[1] || host.finals.at(-1).viewer === guest.finals.at(-1).viewer) {
    throw new Error('双方身份或结算不一致');
  }
}

// 重赛多出上一局结果，检查两个客户端的操作区仍在安全区内且未被父面板裁剪。
async function checkWaitingLayout() {
  if (!landscape) return;
  for (const client of [host, guest]) {
    const problem = await client.evaluate(`(() => {
      const panel = document.querySelector('.mp-waiting__actions');
      if (!panel || document.documentElement.scrollHeight > innerHeight) return '等待页溢出或未加载';
      const bounds = panel.getBoundingClientRect();
      const actions = panel.querySelectorAll('button');
      if (!actions.length) return '缺少操作按钮';
      for (const button of actions) {
        const r = button.getBoundingClientRect();
        if (r.width < 44 || r.height < 48 || r.left < 48 || r.right > innerWidth - 48 ||
            r.top < bounds.top || r.bottom > Math.min(bounds.bottom, innerHeight - 34)) return button.innerText;
      }
      return '';
    })()`);
    if (problem) throw new Error(`[${client.label}] 横屏等待页布局异常：${problem}`);
  }
}

async function drive(page) {
  if (await page.evaluate(`Boolean(document.querySelector('.result-hero'))`)) return 'done';
  const snapshot = await page.evaluate(
    `(() => ({
      buttons: [...document.querySelectorAll('button')].filter(el => !el.disabled).map(el => el.textContent.trim()),
      hasTable: Boolean(document.querySelector('.hand-zone')),
    }))()`
  );
  const has = text => snapshot.buttons.some(label => label === text);
  const hasLoose = text => snapshot.buttons.some(label => label.includes(text));

  if (has('放弃') || has('取消')) {
    if (has('放弃')) return (await page.clickText('放弃')) ? 'acted' : 'idle';
  }
  if (hasLoose('使用拆除')) return (await page.clickText('使用拆除')) ? 'acted' : 'idle';
  if (hasLoose('放弃并淘汰')) return (await page.clickText('放弃并淘汰')) ? 'acted' : 'idle';
  if (hasLoose('确认放入第 1 张')) return (await page.clickText('确认放入第 1 张')) ? 'acted' : 'idle';
  if (hasLoose('牌堆顶部')) return (await page.clickText('牌堆顶部')) ? 'acted' : 'idle';
  if (hasLoose('知道了')) return (await page.clickText('知道了')) ? 'acted' : 'idle';
  if (snapshot.hasTable && hasLoose('抽牌并结束回合')) {
    return (await page.clickText('抽牌并结束回合')) ? 'acted' : 'idle';
  }
  return 'idle';
}

let exitCode = 1;

try {
  await host.launch();
  await guest.launch();
  await host.navigate(APP_URL);
  await guest.navigate(APP_URL);

  log('房主创建 2 人房间');
  if (!(await host.clickText('多人联机'))) throw new Error('未找到多人联机入口');
  await host.waitFor(async () => (await host.text('.topbar h2')).includes('创建或加入房间'), 8_000, '联机大厅');
  await host.clickText('2 人');
  if (!(await host.clickText('创建房间'))) throw new Error('创建房间按钮不可用');
  await host.waitFor(async () => (await host.text('.topbar__eyebrow')).includes('房间号'), 10_000, '房间创建');
  const codeMatch = (await host.text('.topbar__eyebrow')).match(/[A-HJ-NP-Z2-9]{6}/);
  if (!codeMatch) throw new Error('未读取到房间号');
  const roomCode = codeMatch[0];
  await host.evaluate(`Object.defineProperty(navigator, 'clipboard', {
    configurable: true, value: { writeText: async value => { window.__copied = value; } }
  }); true`);
  await host.clickText('复制房间号');
  await host.waitFor(async () => await host.evaluate('window.__copied') === roomCode, 3000, '房间号复制参数');

  log('客人通过邀请链接输入昵称加入');
  await guest.navigate(`${APP_URL}?room=${roomCode}`);
  await guest.waitFor(async () => (await guest.text('.bc-title')).includes(roomCode), 12_000, '昵称确认页');
  if (!(await guest.fill('.panel input', '小炸弹'))) throw new Error('昵称输入框不可用');
  if (!(await guest.clickText('加入房间'))) throw new Error('加入房间按钮不可用');
  await guest.waitFor(async () => (await guest.text('.topbar__eyebrow')).includes(roomCode), 12_000, '加入房间');

  log('客人在线并已准备后由房主移出');
  await guest.waitEnabled('准备', 10_000, '客人准备按钮可用');
  if (!(await guest.clickExact('准备'))) throw new Error('客人准备按钮不可用');
  await host.waitFor(
    async () => (await host.evaluate('document.querySelectorAll(".bc-seat-card .bc-pill--ready").length')) >= 1,
    8_000,
    '房主看到客人已准备',
  );
  const guestRemoveEntry = await guest.evaluate(
    `[...document.querySelectorAll('button')].filter(el => el.textContent.includes('移出')).length`,
  );
  if (guestRemoveEntry !== 0) throw new Error('非房主看到了移出按钮');
  if (!(await host.clickText('移出'))) throw new Error('房主移出按钮不可用');
  await host.waitFor(
    async () => await host.evaluate(`Boolean(document.querySelector('.modal'))`),
    5_000,
    '移出确认浮层',
  );
  const confirmRemove = await host.evaluate(
    `(() => {
      const btn = [...document.querySelectorAll('.modal button')].find(el => el.textContent.trim() === '确认移出');
      if (!btn) return false;
      btn.click();
      return true;
    })()`
  );
  if (!confirmRemove) throw new Error('移出确认浮层缺少确认移出按钮');
  await guest.waitFor(
    async () => (await guest.text('.topbar h2')).includes('创建或加入房间'),
    10_000,
    '被移出者回到大厅',
  );
  const guestRemovedToast = await guest.evaluate(`document.body.innerText.includes('你已被移出房间')`);
  if (!guestRemovedToast) throw new Error('被移出的玩家没有收到移出提示');
  await host.waitFor(
    async () => (await host.evaluate('document.querySelectorAll(".bc-seat-card:not(.bc-seat-card--empty)").length')) === 1,
    8_000,
    '房主座位随移除释放',
  );
  log('被移出后座位已释放，客人重新以新昵称加入');
  await guest.navigate(`${APP_URL}?room=${roomCode}`);
  await guest.waitFor(async () => (await guest.text('.bc-title')).includes(roomCode), 12_000, '重新加入的昵称确认页');
  if (!(await guest.fill('.panel input', '炸弹二号'))) throw new Error('重新加入的昵称输入框不可用');
  if (!(await guest.clickText('加入房间'))) throw new Error('重新加入按钮不可用');
  await guest.waitFor(async () => (await guest.text('.topbar__eyebrow')).includes(roomCode), 12_000, '重新加入房间');
  await host.waitFor(
    async () => (await host.evaluate('document.body.innerText.includes("炸弹二号")')),
    8_000,
    '房主看到新昵称',
  );

  await checkWaitingLayout();
  log('双方准备并开始');
  await guest.waitEnabled('准备', 10_000, '客人准备按钮可用');
  if (!(await guest.clickExact('准备'))) throw new Error('客人准备按钮不可用');
  await host.waitEnabled('准备', 10_000, '房主准备按钮可用');
  if (!(await host.clickExact('准备'))) throw new Error('房主准备按钮不可用');
  await host.waitFor(async () => (await host.evaluate('document.querySelectorAll(".bc-seat-card .bc-pill--ready").length')) >= 2, 8_000, '双方准备');
  await host.waitEnabled('开始游戏', 10_000, '开始游戏按钮可用');
  if (!(await host.clickText('开始游戏'))) throw new Error('开始游戏按钮不可用');
  await host.waitFor(async () => await host.evaluate('Boolean(document.querySelector(".hand-zone"))'), 12_000, '房主进入牌桌');
  await guest.waitFor(async () => await guest.evaluate('Boolean(document.querySelector(".hand-zone"))'), 12_000, '客人进入牌桌');

  log('开始完整对局，直到结束');
  const deadline = Date.now() + 180_000;
  let idleRounds = 0;
  while (Date.now() < deadline) {
    const [hostStep, guestStep] = [await drive(host), await drive(guest)];
    const hostDone = await host.evaluate(`Boolean(document.querySelector('.result-hero'))`);
    const guestDone = await guest.evaluate(`Boolean(document.querySelector('.result-hero'))`);
    if (hostDone && guestDone) break;
    if (hostStep === 'idle' && guestStep === 'idle') {
      idleRounds += 1;
      if (idleRounds > 200) throw new Error('对局长时间无可用操作');
      await sleep(150);
    } else {
      idleRounds = 0;
      await sleep(80);
    }
  }
  await host.waitFor(async () => await host.evaluate(`Boolean(document.querySelector('.result-hero'))`), 8_000, '房主看到结束页');
  await guest.waitFor(async () => await guest.evaluate(`Boolean(document.querySelector('.result-hero'))`), 8_000, '客人看到结束页');
  await compareResults(1);
  log('双方均看到本局结果');

  log('非房主客人点击再来一局，双方回到原房间等待');
  await guest.waitFor(
    async () => await guest.evaluate(
      `Boolean([...document.querySelectorAll('button')].find(el => el.textContent.trim() === '再来一局' && !el.disabled))`
    ),
    8_000,
    '非房主可见可用的再来一局'
  );
  if (!(await guest.clickExact('再来一局'))) throw new Error('客人无法点击再来一局');
  await guest.waitFor(async () => (await guest.text('.topbar__eyebrow')).includes(roomCode), 10_000, '客人回到原房间');
  await host.waitFor(async () => (await host.text('.topbar__eyebrow')).includes(roomCode), 10_000, '房主同步回到原房间');
  await checkWaitingLayout();
  const rematchTitle = await host.text('.mp-waiting__heading .bc-title');
  if (!/第\s*2\s*局/.test(rematchTitle)) throw new Error(`重赛后局数不正确：${rematchTitle}`);
  if (await host.evaluate(`Boolean(document.querySelector('.hand-zone'))`)) {
    throw new Error('再来一局直接开始了下一局');
  }
  if ((await host.evaluate('document.querySelectorAll(".bc-pill--ready").length')) !== 0) {
    throw new Error('重赛后准备状态未重置');
  }

  log('第二局：双方重新准备，房主开局');
  await guest.waitEnabled('准备', 10_000, '客人重新准备按钮可用');
  if (!(await guest.clickExact('准备'))) throw new Error('客人重新准备失败');
  await host.waitEnabled('准备', 10_000, '房主重新准备按钮可用');
  if (!(await host.clickExact('准备'))) throw new Error('房主重新准备失败');
  await host.waitFor(async () => (await host.evaluate('document.querySelectorAll(".bc-seat-card .bc-pill--ready").length')) >= 2, 8_000, '第二局双方准备');
  await host.waitEnabled('开始游戏', 10_000, '第二局开始游戏按钮可用');
  if (!(await host.clickText('开始游戏'))) throw new Error('第二局开始游戏按钮不可用');
  await host.waitFor(async () => await host.evaluate('Boolean(document.querySelector(".hand-zone"))'), 12_000, '第二局房主进入牌桌');
  await guest.waitFor(async () => await guest.evaluate('Boolean(document.querySelector(".hand-zone"))'), 12_000, '第二局客人进入牌桌');

  const rematchDeadline = Date.now() + 180_000;
  let rematchIdle = 0;
  while (Date.now() < rematchDeadline) {
    const [hostStep, guestStep] = [await drive(host), await drive(guest)];
    const hostDone = await host.evaluate(`Boolean(document.querySelector('.result-hero'))`);
    const guestDone = await guest.evaluate(`Boolean(document.querySelector('.result-hero'))`);
    if (hostDone && guestDone) break;
    if (hostStep === 'idle' && guestStep === 'idle') {
      rematchIdle += 1;
      if (rematchIdle > 200) throw new Error('第二局长时间无可用操作');
      await sleep(150);
    } else {
      rematchIdle = 0;
      await sleep(80);
    }
  }
  await host.waitFor(async () => await host.evaluate(`Boolean(document.querySelector('.result-hero'))`), 8_000, '第二局房主看到结束页');
  await guest.waitFor(async () => await guest.evaluate(`Boolean(document.querySelector('.result-hero'))`), 8_000, '第二局客人看到结束页');
  await compareResults(2);
  log('第二局完成，双方均看到结果');

  log('房主点击返回大厅');
  if (!(await host.clickText('返回大厅'))) throw new Error('结束页缺少返回大厅按钮');
  await host.waitFor(async () => (await host.text('.topbar h2')).includes('创建或加入房间'), 10_000, '房主返回大厅');
  const hostError = await host.evaluate(`document.body.innerText.includes('当前连接不在任何房间内')`);
  if (hostError) throw new Error('房主返回大厅出现 NOT_IN_ROOM 提示');
  const guestStillResult = await guest.evaluate(`Boolean(document.querySelector('.result-hero'))`);
  if (!guestStillResult) throw new Error('房主返回大厅影响了客人查看结果');

  log('客人点击返回大厅');
  if (!(await guest.clickText('返回大厅'))) throw new Error('客人结束页缺少返回大厅按钮');
  await guest.waitFor(async () => (await guest.text('.topbar h2')).includes('创建或加入房间'), 10_000, '客人返回大厅');
  const guestError = await guest.evaluate(`document.body.innerText.includes('当前连接不在任何房间内')`);
  if (guestError) throw new Error('客人返回大厅出现 NOT_IN_ROOM 提示');

  log('双方返回大厅后重新创建房间');
  await host.waitEnabled('创建房间', 10_000, '大厅创建房间按钮恢复可点击');
  await host.clickText('2 人');
  if (!(await host.clickText('创建房间'))) throw new Error('返回大厅后无法重新创建房间');
  await host.waitFor(async () => (await host.text('.topbar__eyebrow')).includes('房间号'), 10_000, '重新创建房间');

  const pageErrors = [...host.errors, ...guest.errors];
  if (pageErrors.length > 0) throw new Error(`页面异常：${pageErrors.join(' | ')}`);

  log('检查个人视图数', host.views, guest.views);
  log('通过：昵称加入、移出与重新加入、两局对局、非房主发起再来一局、双方返回大厅、重新创建房间');
  exitCode = 0;
} catch (error) {
  log('失败：', error.message);
  try {
    log('房主页面按钮：', JSON.stringify(await host.buttons()));
    log('房主页面标题：', await host.text('.topbar h2'));
    log('客人页面按钮：', JSON.stringify(await guest.buttons()));
  } catch {
    // 诊断失败时忽略，保留原始错误。
  }
  console.error(error);
} finally {
  await host.close();
  await guest.close();
  process.exit(exitCode);
}
