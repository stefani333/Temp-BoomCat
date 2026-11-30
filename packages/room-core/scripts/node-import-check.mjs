/**
 * Node 产物导入检查：不依赖任何 TS 运行时，直接按包名加载构建产物。
 * 验证：包名解析到 dist、核心流程可用、快照版本正确、恢复后连接一律离线。
 * 用法：pnpm --filter @bombcat/room-core test:node
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const resolved = require.resolve('@bombcat/room-core');
assert(resolved.includes(`${path.sep}dist${path.sep}`), `包名未解析到 dist：${resolved}`);

const mod = await import('@bombcat/room-core');
for (const name of [
  'createRoom',
  'joinRoom',
  'setReady',
  'createGameStartPlan',
  'confirmGameStarted',
  'finishGame',
  'startRematch',
  'startDissolutionVote',
  'castVote',
  'resolveVoteTimeout',
  'createRoomSnapshot',
  'parseRoomSnapshot',
  'restoreRoom',
  'ROOM_SNAPSHOT_SCHEMA_VERSION',
]) {
  assert(typeof mod[name] !== 'undefined', `缺少导出：${name}`);
}
assert(mod.ROOM_SNAPSHOT_SCHEMA_VERSION === 1, '房间快照版本必须为 1');

const now = 1_800_000_000_000;
let state = mod.createRoom({
  roomId: 'node-room',
  roomCode: 'NDE234',
  hostPlayerId: 'p1',
  hostNickname: '房主',
  targetPlayerCount: 2,
  now,
  connectionId: 'conn-1',
});
assert(state.ok, `创建房间失败：${state.error?.code}`);
state = state.state;
const joined = mod.joinRoom(state, {
  playerId: 'p2',
  nickname: '玩家2',
  connectionId: 'conn-2',
  now: now + 1,
});
assert(joined.ok, `加入房间失败：${joined.error?.code}`);
state = joined.state;
for (const player of state.players) {
  const ready = mod.setReady(state, { playerId: player.playerId, ready: true, now: now + 2 });
  assert(ready.ok, `准备失败：${ready.error?.code}`);
  state = ready.state;
}
const plan = mod.createGameStartPlan(state, { actorPlayerId: 'p1', now: now + 3 });
assert(plan.ok, `生成开局计划失败：${plan.error?.code}`);
assert(!('seed' in plan.plan), '开局计划不得包含 seed');
const started = mod.confirmGameStarted(state, {
  plan: plan.plan,
  gameId: 'node-game',
  now: now + 4,
});
assert(started.ok, `确认开局失败：${started.error?.code}`);
state = started.state;
assert(state.status === 'playing', '确认开局后房间应处于对局中');

const snapshot = mod.createRoomSnapshot(state);
assert(snapshot.schemaVersion === 1, '快照版本应为 1');
const serialized = JSON.stringify(snapshot);
for (const forbidden of ['"seed"', '"rngState"', '"drawPile"']) {
  assert(!serialized.includes(forbidden), `快照不得包含 ${forbidden}`);
}
const restored = mod.restoreRoom(snapshot, { now: now + 10 });
assert(restored.ok, `恢复房间失败：${restored.error?.code}`);
assert(
  restored.state.players.every((player) => player.connection === 'offline'),
  '恢复后不得认为旧连接仍然在线',
);

const finished = mod.finishGame(state, { gameId: 'node-game', winnerPlayerId: 'p1', now: now + 20 });
assert(finished.ok, `结束对局失败：${finished.error?.code}`);
assert(finished.state.status === 'finished', '正常结束后房间应处于已结束状态');

const consumer = execFileSync(
  process.execPath,
  [
    '--input-type=module',
    '-e',
    `import('@bombcat/room-core').then((mod) => {
      const created = mod.createRoom({
        roomId: 'consumer-room',
        roomCode: 'CNS234',
        hostPlayerId: 'p1',
        hostNickname: 'consumer',
        targetPlayerCount: 2,
        now: 1,
      });
      if (!created.ok) throw new Error(created.error.code);
      process.stdout.write(JSON.stringify({ ok: true, version: mod.ROOM_SNAPSHOT_SCHEMA_VERSION }));
    }).catch((error) => { console.error(error); process.exit(1); });`,
  ],
  { cwd: packageDir, encoding: 'utf8' },
);
const consumerResult = JSON.parse(consumer);
assert(consumerResult.ok === true, '消费方子进程未成功创建房间');
assert(consumerResult.version === 1, '消费方子进程读到的快照版本不一致');

console.log(
  JSON.stringify(
    {
      ok: true,
      resolved,
      snapshotSchemaVersion: mod.ROOM_SNAPSHOT_SCHEMA_VERSION,
      restoredConnectionsOffline: true,
      consumerSubprocess: 'packages/room-core',
    },
    null,
    2,
  ),
);
