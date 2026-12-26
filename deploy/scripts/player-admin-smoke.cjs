// 保存源码后串行重建，运行期间的修改合并为下一轮。
const { readdirSync, statSync } = require('node:fs');
const { spawn } = require('node:child_process');
const { resolve } = require('node:path');
const root = resolve(__dirname, '../..');
const server = 'apps/game-server';
let running = false;
let dirty = false;
let timer;

function command(dir, bin, args) {
  return new Promise((accept, reject) => {
    const child = spawn('./node_modules/.bin/' + bin, args, {
      cwd: resolve(root, dir), stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? accept() : reject(new Error(dir + ' ' + bin + ' failed')));
  });
}

async function run() {
  if (running) {
    dirty = true;
    return;
  }
  running = true;
  try {
    for (const dir of ['packages/game-core', 'packages/room-core']) {
      await command(dir, 'tsup', []);
    }
    await command(server, 'tsc', ['-p', 'tsconfig.json']);
    await command(server, 'vitest', ['run', 'test/player-admin-smoke.test.ts']);
  } catch (error) {
    console.error(error.message);
  } finally {
    running = false;
    if (dirty) {
      dirty = false;
      schedule();
    }
  }
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(run, 600);
}

const roots = [];
for (const dir of ['apps/game-web', 'apps/admin-web', server, 'packages/game-core', 'packages/room-core']) {
  for (const part of dir === server ? ['src', 'test'] : ['src']) {
    roots.push(resolve(root, dir, part));
  }
}
run();

function snapshot() {
  return roots.flatMap(dir => readdirSync(dir, { recursive: true }).sort().map(name => {
    const file = resolve(dir, name);
    return file + ':' + statSync(file, { throwIfNoEntry: false })?.mtimeMs;
  })).join('\n');
}
let previous = snapshot();
setInterval(() => {
  const next = snapshot();
  if (previous !== next) {
    previous = next;
    schedule();
  }
}, 2000);
