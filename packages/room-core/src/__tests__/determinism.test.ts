import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  castVote,
  confirmGameStarted,
  createGameStartPlan,
  createRoom,
  createRoomSnapshot,
  disconnectPlayer,
  finishGame,
  joinRoom,
  leaveRoom,
  reconnectPlayer,
  resolveVoteTimeout,
  restoreRoom,
  setReady,
  startDissolutionVote,
  startRematch,
  VOTE_DURATION_MS,
  type RoomState,
} from '../index';
import {
  BASE_TIME,
  ROOM_CODE,
  STEP,
  createReadyRoom,
  createWaitingRoom,
  expectOk,
  snapshot,
  startPlaying,
} from './fixtures';

const T = BASE_TIME + STEP * 20;

function replay(): RoomState {
  let state = createReadyRoom(3);
  state = startPlaying(state, { now: T });
  state = expectOk(
    startDissolutionVote(state, { actorPlayerId: 'p2', voteId: 'vote-1', now: T + STEP }),
  );
  state = expectOk(
    castVote(state, { playerId: 'p1', choice: 'approve', now: T + STEP * 2 }),
  );
  return state;
}

describe('确定性', () => {
  it('同一初始状态与同一组输入产生完全相同的状态序列', () => {
    const first = replay();
    const second = replay();
    expect(first).toEqual(second);
    expect(createRoomSnapshot(first)).toEqual(createRoomSnapshot(second));
  });

  it('成功的转换不修改输入状态', () => {
    const room = createWaitingRoom(3);
    const roomWithSpace: RoomState = { ...room, targetPlayerCount: 4 };
    const before = JSON.parse(JSON.stringify(room)) as RoomState;
    expectOk(joinRoom(roomWithSpace, {
      playerId: 'p4',
      nickname: '玩家4',
      connectionId: 'conn-p4',
      now: BASE_TIME + STEP * 5,
    }));
    expectOk(setReady(room, { playerId: 'p2', ready: true, now: BASE_TIME + STEP }));
    expectOk(disconnectPlayer(room, { playerId: 'p3', now: BASE_TIME + STEP }));
    expectOk(reconnectPlayer(room, {
      playerId: 'p3',
      connectionId: 'conn-new',
      now: BASE_TIME + STEP * 2,
    }));
    expect(room).toEqual(before);
  });

  it('失败的转换不增加版本，也不产生部分修改', () => {
    const playing = startPlaying(createReadyRoom(3), { now: T });
    const before = JSON.parse(JSON.stringify(playing)) as RoomState;
    const failures = [
      createGameStartPlan(playing, { actorPlayerId: 'p1', now: T }),
      confirmGameStarted(playing, {
        plan: {
          roomId: playing.roomId,
          roomVersion: playing.roomVersion,
          gameNo: 1,
          targetPlayerCount: 3,
          startPlayerId: 'p1',
          playerOrder: ['p1', 'p2', 'p3'],
        },
        gameId: 'game-2',
        now: T,
      }),
      finishGame(playing, { gameId: 'game-9', winnerPlayerId: 'p1', now: T + STEP }),
      leaveRoom(playing, { playerId: 'p1', now: T + STEP }),
      setReady(playing, { playerId: 'p1', ready: true, now: T }),
      disconnectPlayer(playing, { playerId: 'p9', now: T }),
      castVote(playing, { playerId: 'p1', choice: 'approve', now: T }),
      resolveVoteTimeout(playing, { now: T + VOTE_DURATION_MS }),
      startRematch(playing, { actorPlayerId: 'p1', now: T }),
    ];
    for (const result of failures) {
      expect(result.ok).toBe(false);
    }
    expect(playing).toEqual(before);
    expect(playing.roomVersion).toBe(before.roomVersion);
  });

  it('幂等重复操作不增加版本', () => {
    const ready = createReadyRoom(2);
    const readyRepeat = expectOk(setReady(ready, { playerId: 'p2', ready: true, now: BASE_TIME }));
    expect(readyRepeat.roomVersion).toBe(ready.roomVersion);

    const offline = expectOk(disconnectPlayer(ready, { playerId: 'p2', now: BASE_TIME }));
    const offlineRepeat = expectOk(disconnectPlayer(offline, { playerId: 'p2', now: BASE_TIME + STEP }));
    expect(offlineRepeat.roomVersion).toBe(offline.roomVersion);

    const online = expectOk(
      reconnectPlayer(offline, { playerId: 'p2', connectionId: 'conn-p2', now: BASE_TIME + STEP * 2 }),
    );
    const onlineRepeat = expectOk(
      reconnectPlayer(online, { playerId: 'p2', connectionId: 'conn-p2', now: BASE_TIME + STEP * 3 }),
    );
    expect(onlineRepeat.roomVersion).toBe(online.roomVersion);
  });

  it('每次产生变化的转换只增加一次版本', () => {
    const room = createWaitingRoom(3);
    const versions: number[] = [room.roomVersion];
    let state = room;
    state = expectOk(setReady(state, { playerId: 'p1', ready: true, now: BASE_TIME + STEP }));
    versions.push(state.roomVersion);
    state = expectOk(disconnectPlayer(state, { playerId: 'p3', now: BASE_TIME + STEP * 2 }));
    versions.push(state.roomVersion);
    state = expectOk(
      reconnectPlayer(state, { playerId: 'p3', connectionId: 'conn-p3', now: BASE_TIME + STEP * 3 }),
    );
    versions.push(state.roomVersion);
    expect(versions).toEqual([
      room.roomVersion,
      room.roomVersion + 1,
      room.roomVersion + 2,
      room.roomVersion + 3,
    ]);
  });

  it('生成开局计划不改变房间状态与版本', () => {
    const ready = createReadyRoom(2);
    const before = snapshot(ready);
    createGameStartPlan(ready, { actorPlayerId: 'p1', now: T });
    expect(ready).toEqual(before);
    expect(ready.roomVersion).toBe(before.roomVersion);
  });

  it('房间版本与游戏状态版本相互独立', () => {
    const playing = startPlaying(createReadyRoom(2), { now: T });
    const snapshotKeys = Object.keys(createRoomSnapshot(playing).state);
    expect(snapshotKeys).not.toContain('stateVersion');
    expect(snapshotKeys).toContain('roomVersion');
    const finished = expectOk(
      finishGame(playing, { gameId: 'game-1', winnerPlayerId: 'p1', now: T + STEP }),
    );
    expect(finished.roomVersion).toBe(playing.roomVersion + 1);
  });

  it('领域事件与副作用意图不携带种子、随机状态或牌堆信息', () => {
    const playing = startPlaying(createReadyRoom(2), { now: T });
    const outputs = [
      startDissolutionVote(playing, { actorPlayerId: 'p2', voteId: 'v', now: T + STEP }),
      leaveRoom(createWaitingRoom(2), { playerId: 'p1', now: BASE_TIME }),
      disconnectPlayer(createWaitingRoom(2), { playerId: 'p1', now: BASE_TIME }),
    ];
    for (const result of outputs) {
      if (!result.ok) continue;
      const text = JSON.stringify({ events: result.events, effects: result.effects });
      for (const forbidden of ['seed', 'rngState', 'drawPile', 'hand', 'bomb']) {
        expect(text.includes(forbidden)).toBe(false);
      }
    }
  });

  it('时间全部来自显式输入，不依赖宿主时钟或随机源', () => {
    const sourceRoot = fileURLToPath(new URL('..', import.meta.url));
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '__tests__') continue;
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(fullPath);
        else if (entry.name.endsWith('.ts')) files.push(fullPath);
      }
    };
    walk(sourceRoot);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      expect(source.includes('Math.random')).toBe(false);
      expect(source.includes('Date.now')).toBe(false);
      expect(source.includes('new Date(')).toBe(false);
      expect(source.includes('node:crypto')).toBe(false);
      expect(source.includes('globalThis')).toBe(false);
      expect(source.includes('process.env')).toBe(false);
    }
  });

  it('相同房间状态与相同时间输入的恢复结果一致', () => {
    const playing = startPlaying(createReadyRoom(3), { now: T });
    const rawState = JSON.parse(JSON.stringify(createRoomSnapshot(playing)));
    const first = restoreRoom(rawState, { now: T + STEP * 5 });
    const second = restoreRoom(rawState, { now: T + STEP * 5 });
    expect(first).toEqual(second);
    expect(first.ok).toBe(true);
  });

  it('未使用房间号构造之外的隐式输入：相同参数创建完全相同房间', () => {
    const input = {
      roomId: 'room-1',
      roomCode: ROOM_CODE,
      hostPlayerId: 'p1',
      hostNickname: '房主',
      targetPlayerCount: 4,
      now: BASE_TIME,
      connectionId: 'conn-p1',
    };
    expect(createRoom(input)).toEqual(createRoom(input));
  });
});
