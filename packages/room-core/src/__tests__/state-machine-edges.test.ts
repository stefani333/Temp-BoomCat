import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  castVote,
  createGameStartPlan,
  disconnectPlayer,
  finishGame,
  joinRoom,
  leaveRoom,
  setReady,
  startDissolutionVote,
  startRematch,
  selectStartPlayer,
  type RoomState,
} from '../index';
import {
  BASE_TIME,
  STEP,
  createReadyRoom,
  createWaitingRoom,
  expectFail,
  expectOk,
  startPlaying,
  startVote,
} from './fixtures';

const T = BASE_TIME + STEP * 20;

describe('人数与准备边界', () => {
  it('五人房满员后拒绝第六人加入', () => {
    const room = createWaitingRoom(5);
    expect(room.players).toHaveLength(5);
    expectFail(
      joinRoom(room, {
        playerId: 'p6',
        nickname: '第六人',
        connectionId: 'conn-p6',
        now: BASE_TIME + STEP * 9,
      }),
      'ROOM_FULL',
    );
  });

  it('新玩家默认未准备且不改变已有玩家的准备状态', () => {
    const room = createReadyRoom(2);
    const joined = expectOk(
      joinRoom(
        { ...room, targetPlayerCount: 3 },
        {
          playerId: 'p3',
          nickname: '玩家3',
          connectionId: 'conn-p3',
          now: BASE_TIME + STEP * 20,
        },
      ),
    );
    expect(joined.players.find((player) => player.playerId === 'p3')?.isReady).toBe(false);
    expect(joined.players.find((player) => player.playerId === 'p1')?.isReady).toBe(true);
    expect(joined.players.find((player) => player.playerId === 'p2')?.isReady).toBe(true);
  });

  it('在座人数超过目标人数时不能开局', () => {
    const room = createReadyRoom(2);
    const extra: RoomState = {
      ...room,
      players: [
        ...room.players,
        {
          playerId: 'p3',
          nickname: '玩家3',
          seat: 3,
          joinSequence: 3,
          isReady: true,
          connection: 'online',
          connectionId: 'conn-p3',
          eliminated: false,
          isSpectator: false,
          joinedAt: BASE_TIME,
        },
      ],
      nextJoinSequence: 4,
    };
    expectFail(
      createGameStartPlan(extra, { actorPlayerId: 'p1', now: T }),
      'COUNT_MISMATCH',
    );
  });
});

describe('断线与对局状态', () => {
  it('对局中断线不等于主动退出，不发起投票也不释放座位', () => {
    const playing = startPlaying(createReadyRoom(3), { now: T });
    const state = expectOk(disconnectPlayer(playing, { playerId: 'p2', now: T + STEP }));
    expect(state.status).toBe('playing');
    expect(state.vote).toBeNull();
    expect(state.players).toHaveLength(3);
    expect(state.players.find((player) => player.playerId === 'p2')?.connection).toBe('offline');
  });

  it('一名玩家断线不影响其他玩家连接状态', () => {
    const room = createWaitingRoom(3);
    const state = expectOk(disconnectPlayer(room, { playerId: 'p2', now: BASE_TIME }));
    expect(state.players.find((player) => player.playerId === 'p1')?.connection).toBe('online');
    expect(state.players.find((player) => player.playerId === 'p3')?.connection).toBe('online');
  });

  it('所有玩家断线时进行中的房间保持对局中', () => {
    let state = startPlaying(createReadyRoom(2), { now: T });
    state = expectOk(disconnectPlayer(state, { playerId: 'p1', now: T + STEP }));
    state = expectOk(disconnectPlayer(state, { playerId: 'p2', now: T + STEP * 2 }));
    expect(state.status).toBe('playing');
    expect(state.players.every((player) => player.connection === 'offline')).toBe(true);
  });
});

describe('投票边界', () => {
  it('发起人断线不取消投票，房主断线在投票期间不提前转移', () => {
    const playing = startPlaying(createReadyRoom(3), { now: T });
    const voting = startVote(playing, 'p1', T + STEP);
    const state = expectOk(disconnectPlayer(voting, { playerId: 'p1', now: T + STEP * 2 }));
    expect(state.status).toBe('voting');
    expect(state.vote?.voteId).toBe(voting.vote?.voteId);
    expect(state.ownerPlayerId).toBe('p1');
  });

  it('投票被拒后不执行被阻止的离开操作', () => {
    const playing = startPlaying(createReadyRoom(3), { now: T });
    const voting = expectOk(
      leaveRoom(playing, { playerId: 'p2', now: T + STEP, voteId: 'vote-1' }),
    );
    const rejected = expectOk(
      castVote(voting, { playerId: 'p1', choice: 'reject', now: T + STEP * 2 }),
    );
    expect(rejected.status).toBe('playing');
    expect(rejected.players.map((player) => player.playerId)).toEqual(['p1', 'p2', 'p3']);
    expect(rejected.players.find((player) => player.playerId === 'p2')?.connection).toBe('online');
  });

  it('投票结束后不能继续投票', () => {
    const voting = startVote(startPlaying(createReadyRoom(3), { now: T }), 'p1', T + STEP);
    const rejected = expectOk(
      castVote(voting, { playerId: 'p2', choice: 'reject', now: T + STEP * 2 }),
    );
    expectFail(
      castVote(rejected, { playerId: 'p3', choice: 'approve', now: T + STEP * 3 }),
      'NO_ACTIVE_VOTE',
    );
  });

  it('非法时间输入被拒绝且不改变状态', () => {
    const room = createWaitingRoom(3);
    expectFail(
      startDissolutionVote(room, { actorPlayerId: 'p1', voteId: 'v', now: Number.NaN }),
      'INVALID_INPUT',
    );
    const voting = startVote(startPlaying(createReadyRoom(2), { now: T }), 'p1', T + STEP);
    expectFail(
      castVote(voting, { playerId: 'p2', choice: 'approve', now: Number.POSITIVE_INFINITY }),
      'INVALID_INPUT',
    );
  });
});

describe('结束后重赛与新玩家', () => {
  it('已结束房间不新增玩家，回到等待后可加入且不影响原玩家', () => {
    const playing = startPlaying(createReadyRoom(2), { now: T });
    const finished = expectOk(
      finishGame(playing, { gameId: 'game-1', winnerPlayerId: 'p1', now: T + STEP }),
    );
    expectFail(
      joinRoom(
        { ...finished, targetPlayerCount: 3 },
        {
          playerId: 'p3',
          nickname: '玩家3',
          connectionId: 'conn-p3',
          now: T + STEP * 2,
        },
      ),
      'ROOM_LOCKED',
    );
    const waiting = expectOk(
      startRematch(finished, { actorPlayerId: 'p1', now: T + STEP * 3 }),
    );
    const joined = expectOk(
      joinRoom(
        { ...waiting, targetPlayerCount: 3 },
        {
          playerId: 'p3',
          nickname: '玩家3',
          connectionId: 'conn-p3',
          now: T + STEP * 4,
        },
      ),
    );
    expect(joined.players.find((player) => player.playerId === 'p3')?.isReady).toBe(false);
    expect(joined.players.find((player) => player.playerId === 'p1')?.isReady).toBe(false);
    expect(joined.players.find((player) => player.playerId === 'p2')?.isReady).toBe(false);
    const ready = expectOk(
      setReady(joined, { playerId: 'p1', ready: true, now: T + STEP * 5 }),
    );
    expect(ready.players.find((player) => player.playerId === 'p3')?.isReady).toBe(false);
  });

  it('上一局胜者主动离开后由 joinSequence 最小的在线玩家先手', () => {
    const playing = startPlaying(createReadyRoom(3), { now: T });
    const finished = expectOk(
      finishGame(playing, { gameId: 'game-1', winnerPlayerId: 'p2', now: T + STEP }),
    );
    const left = expectOk(leaveRoom(finished, { playerId: 'p2', now: T + STEP * 2 }));
    expect(left.lastGame?.winnerDisqualified).toBe(true);
    const waiting = expectOk(startRematch(left, { actorPlayerId: 'p1', now: T + STEP * 3 }));
    expect(waiting.players.map((player) => player.playerId)).toEqual(['p1', 'p3']);
    expect(selectStartPlayer(waiting)).toBe('p1');
    const third = expectOk(
      joinRoom(
        { ...waiting, targetPlayerCount: 3 },
        {
          playerId: 'p4',
          nickname: '玩家4',
          connectionId: 'conn-p4',
          now: T + STEP * 4,
        },
      ),
    );
    expect(selectStartPlayer(third)).toBe('p1');
  });
});

describe('返回值的隔离性', () => {
  it('调用者修改返回状态不会影响输入状态', () => {
    const room = createReadyRoom(3);
    const result = setReady(room, { playerId: 'p1', ready: false, now: BASE_TIME + STEP });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    result.state.players[0]!.nickname = '被修改';
    result.state.players.pop();
    expect(room.players).toHaveLength(3);
    expect(room.players[0]?.nickname).toBe('房主');
    expect(room.players[0]?.isReady).toBe(true);
  });
});

describe('包边界', () => {
  it('room-core 不依赖 game-core，也不暴露游戏私有状态', () => {
    const packageDir = fileURLToPath(new URL('../..', import.meta.url));
    const manifest = JSON.parse(readFileSync(path.join(packageDir, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
    expect(manifest.dependencies ?? {}).toEqual({});
    expect(manifest.peerDependencies ?? {}).toEqual({});

    const sourceRoot = path.join(packageDir, 'src');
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
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      expect(/from\s+['"]@bombcat\/game-core/.test(source)).toBe(false);
      expect(/import\(['"]@bombcat\/game-core/.test(source)).toBe(false);
      expect(source.includes('GameState')).toBe(false);
      expect(source.includes('socket.io')).toBe(false);
      expect(source.includes('localStorage')).toBe(false);
      expect(source.includes('document.')).toBe(false);
    }
  });
});
