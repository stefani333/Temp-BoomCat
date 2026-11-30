#!/usr/bin/env node
/**
 * 真实 Node 加载检查。
 *
 * 目的：确认构建产物能被标准 Node（非 tsx / ts-node / vite-node / Vitest 运行时）按包名加载，
 * 且 exports 指向的是 dist 产物而不是 src 源码。
 *
 * 运行前提：先执行构建（package.json 的 test:node 脚本已包含 build）。
 * 检查内容：
 * 1. 在包内按包名自引用导入，断言解析到 dist/index.js。
 * 2. 在真实消费方 apps/game-web 目录下用 Node 子进程按包名导入，验证 workspace 依赖解析。
 * 3. 断言核心导出存在、包内私有模块与测试夹具未被导出。
 * 4. 创建新局、取快照、恢复、执行一次合法动作并核对结果。
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = join(here, '..');
const workspaceRoot = join(packageRoot, '..', '..');
const entry = join(packageRoot, 'dist', 'index.js');

assert.ok(existsSync(entry), `缺少构建产物 ${entry}，请先执行 build`);

const resolved = import.meta.resolve('@bombcat/game-core');
assert.ok(resolved.endsWith(`dist${sep}index.js`), `包名未解析到构建产物：${resolved}`);

const core = await import('@bombcat/game-core');

assert.equal(typeof core.createRoom === 'function' || typeof core.GameEngine?.createRoom === 'function', true);
assert.equal(typeof core.GameEngine, 'function');
assert.equal(typeof core.parseGameSnapshot, 'function');
assert.equal(typeof core.getGameView, 'function');
assert.equal(core.SNAPSHOT_SCHEMA_VERSION, 2);
assert.equal('internalStateOf' in core, false);
assert.equal('stateOf' in core, false);
assert.equal('registerInternalState' in core, false);

const engine = core.GameEngine.createRoom({
  targetPlayerCount: 2,
  seed: 9001,
  hostName: '甲',
  hostIsBot: false,
});
assert.equal(engine.snapshot().phase, 'lobby');
assert.equal(engine.snapshot().stateVersion, 0);

assert.equal(engine.apply({ type: 'JOIN_ROOM', isBot: true, name: '乙' }).ok, true);
assert.equal(engine.apply({ type: 'SET_READY', playerId: 'p1', ready: true }).ok, true);
assert.equal(engine.apply({ type: 'SET_READY', playerId: 'p2', ready: true }).ok, true);
assert.equal(engine.apply({ type: 'SET_START_PLAYER', playerId: 'p1', startPlayerId: 'p1' }).ok, true);
assert.equal(engine.apply({ type: 'START_GAME', playerId: 'p1' }).ok, true);

const snapshot = engine.snapshot();
assert.equal(snapshot.phase, 'playing');
assert.equal(snapshot.stateVersion, 5);

const payload = {
  schemaVersion: core.SNAPSHOT_SCHEMA_VERSION,
  gameId: snapshot.gameId,
  roomId: snapshot.roomId,
  state: snapshot,
};
const parsed = core.parseGameSnapshot(payload);
assert.equal(parsed.ok, true);

const restored = core.GameEngine.restore(JSON.parse(JSON.stringify(payload)));
assert.equal(restored.snapshot().stateVersion, 5);
assert.equal(restored.snapshot().currentPlayerId, snapshot.currentPlayerId);

const action = {
  type: 'DRAW_CARD',
  playerId: restored.snapshot().currentPlayerId,
};
const versionBefore = restored.snapshot().stateVersion;
const result = restored.apply(action, 'node-check-1');
assert.equal(result.ok, true);
assert.equal(restored.snapshot().stateVersion, versionBefore + 1);
assert.deepEqual(restored.apply(action, 'node-check-1'), result);
assert.equal(restored.snapshot().stateVersion, versionBefore + 1);

const view = core.getGameView(restored, 'p1');
assert.equal(view.stateVersion, restored.snapshot().stateVersion);
assert.equal(view.phase, 'playing');

const childCode = `
const core = await import('@bombcat/game-core');
const engine = core.GameEngine.createRoom({ targetPlayerCount: 2, seed: 1 });
if (engine.snapshot().phase !== 'lobby') throw new Error('创建房间失败');
if (typeof core.parseGameSnapshot !== 'function') throw new Error('缺少 parseGameSnapshot');
console.log(JSON.stringify({ ok: true, version: core.SNAPSHOT_SCHEMA_VERSION }));
`;
const childOutput = execFileSync(process.execPath, ['--input-type=module', '-e', childCode], {
  cwd: join(workspaceRoot, 'apps', 'game-web'),
  encoding: 'utf8',
});
const childResult = JSON.parse(childOutput.trim());
assert.deepEqual(childResult, { ok: true, version: 2 });

console.log(
  JSON.stringify(
    {
      ok: true,
      entry: resolved,
      exports: ['GameEngine', 'createRoom', 'parseGameSnapshot', 'getGameView', 'SNAPSHOT_SCHEMA_VERSION'],
      node: process.version,
      consumerSubprocess: 'apps/game-web',
    },
    null,
    2,
  ),
);
