import { describe, expect, it } from 'vitest';
import {
  disconnectPlayer,
  finishGame,
  joinRoom,
  leaveRoom,
  removePlayer,
  setReady,
  type RoomState,
} from '../index';
import {
  BASE_TIME,
  STEP,
  createReadyRoom,
  createWaitingRoom,
  expectFail,
  expectOk,
  snapshot,
  startPlaying,
  startVote,
} from './fixtures';

const T = BASE_TIME + STEP * 20;

describe('等待与已结束房间的离开', () => {
  it('离开立即释放座位并递增版本', () => {
    const room = createWaitingRoom(4);
    const result = leaveRoom(room, { playerId: 'p2', now: BASE_TIME + STEP * 10 });
    const state = expectOk(result);
    expect(state.players.map((player) => player.playerId)).toEqual(['p1', 'p3', 'p4']);
    expect(state.players.map((player) => player.seat)).toEqual([1, 3, 4]);
    expect(state.roomVersion).toBe(room.roomVersion + 1);
    expect(result.ok && result.events).toContainEqual({ type: 'player_left', playerId: 'p2', seat: 2 });
  });

  it('房主离开后由 joinSequence 最小的在座玩家接任', () => {
    const room = createWaitingRoom(4);
    const state = expectOk(leaveRoom(room, { playerId: 'p1', now: BASE_TIME + STEP * 10 }));
    expect(state.ownerPlayerId).toBe('p2');
    expect(state.players).toHaveLength(3);
  });

  it('最后一名玩家离开后房间解散且不再有房主', () => {
    const room = createWaitingRoom(2);
    const left = expectOk(leaveRoom(room, { playerId: 'p2', now: BASE_TIME + STEP * 5 }));
    expect(left.ownerPlayerId).toBe('p1');
    const result = leaveRoom(left, { playerId: 'p1', now: BASE_TIME + STEP * 6 });
    const state = expectOk(result);
    expect(state.status).toBe('dissolved');
    expect(state.players).toEqual([]);
    expect(state.ownerPlayerId).toBeNull();
    expect(state.dissolvedAt).toBe(BASE_TIME + STEP * 6);
    expect(result.ok && result.events.some((event) => event.type === 'room_dissolved')).toBe(true);
  });

  it('已结束房间离开也释放座位，胜者离开会失去先手候选资格', () => {
    const playing = startPlaying(createReadyRoom(3), { now: T });
    const finished = expectOk(
      finishGame(playing, { gameId: 'game-1', winnerPlayerId: 'p2', now: T + STEP }),
    );
    const result = leaveRoom(finished, { playerId: 'p2', now: T + STEP * 2 });
    const state = expectOk(result);
    expect(state.players.map((player) => player.playerId)).toEqual(['p1', 'p3']);
    expect(state.lastGame?.winnerDisqualified).toBe(true);
    expect(
      result.ok && result.events.some((event) => event.type === 'winner_disqualified'),
    ).toBe(true);
    const hostLeft = expectOk(leaveRoom(state, { playerId: 'p1', now: T + STEP * 3 }));
    expect(hostLeft.ownerPlayerId).toBe('p3');
  });

  it('断线玩家与非成员无法离开，已解散房间返回 ROOM_CLOSED', () => {
    const room = createWaitingRoom(3);
    const offline = expectOk(disconnectPlayer(room, { playerId: 'p2', now: BASE_TIME }));
    expectFail(leaveRoom(offline, { playerId: 'p2', now: BASE_TIME }), 'PLAYER_OFFLINE');
    expectFail(leaveRoom(room, { playerId: 'p9', now: BASE_TIME }), 'NOT_IN_ROOM');
    for (const status of ['dissolved', 'closed'] as const) {
      expectFail(leaveRoom({ ...room, status }, { playerId: 'p1', now: BASE_TIME }), 'ROOM_CLOSED');
    }
  });

  it('重新加入获得新座位与新的 joinSequence', () => {
    const room = createWaitingRoom(3);
    const left = expectOk(leaveRoom(room, { playerId: 'p2', now: BASE_TIME + STEP * 10 }));
    const joined = expectOk(
      joinRoom(left, {
        playerId: 'p2',
        nickname: '玩家2',
        connectionId: 'conn-p2',
        now: BASE_TIME + STEP * 11,
      }),
    );
    const player = joined.players.find((item) => item.playerId === 'p2');
    expect(player?.seat).toBe(2);
    expect(player?.joinSequence).toBe(4);
    expect(joined.nextJoinSequence).toBe(5);
  });
});

describe('对局中离开与解散投票', () => {
  it('多人对局中离开转为解散投票，座位保留且本人默认赞成', () => {
    const playing = startPlaying(createReadyRoom(3), { now: T });
    const result = leaveRoom(playing, { playerId: 'p2', now: T + STEP, voteId: 'vote-1' });
    const state = expectOk(result);
    expect(state.status).toBe('voting');
    expect(state.players).toHaveLength(3);
    expect(state.players.find((player) => player.playerId === 'p2')?.seat).toBe(2);
    expect(state.vote?.resumeStatus).toBe('playing');
    expect(state.vote?.eligiblePlayerIds).toEqual(['p1', 'p2', 'p3']);
    expect(state.vote?.ballots).toEqual([
      { playerId: 'p2', choice: 'approve', votedAt: T + STEP, implicit: false },
    ]);
    expect(result.ok && result.effects).toContainEqual({
      type: 'schedule_vote_deadline',
      voteId: 'vote-1',
      deadlineAt: T + STEP + 2 * 60 * 1000,
    });
  });

  it('对局中离开缺少 voteId 时拒绝且不改变状态', () => {
    const playing = startPlaying(createReadyRoom(2), { now: T });
    const before = snapshot(playing);
    expectFail(leaveRoom(playing, { playerId: 'p1', now: T + STEP }), 'INVALID_INPUT');
    expect(playing).toEqual(before);
  });

  it('独自在局时离开直接解散并记废弃对局', () => {
    const playing = startPlaying(createReadyRoom(2), { now: T });
    const solo: RoomState = { ...playing, players: playing.players.slice(0, 1) };
    const result = leaveRoom(solo, { playerId: 'p1', now: T + STEP });
    const state = expectOk(result);
    expect(state.status).toBe('dissolved');
    expect(state.lastGame).toMatchObject({
      outcome: 'abandoned',
      reason: 'last_player_left',
      winnerPlayerId: null,
      endedAt: T + STEP,
    });
    expect(state.currentGame).toBeNull();
    expect(result.ok && result.effects).toContainEqual({
      type: 'clear_game_snapshot',
      gameId: 'game-1',
      gameNo: 1,
    });
  });

  it('投票进行中离开请求被拒绝且不记录待执行意图', () => {
    const voting = startVote(startPlaying(createReadyRoom(3), { now: T }), 'p2');
    const before = snapshot(voting);
    expectFail(leaveRoom(voting, { playerId: 'p1', now: T + STEP }), 'VOTE_ACTIVE');
    expect(voting).toEqual(before);
  });
});

describe('移除玩家', () => {
  function roomWithOfflineNewPlayer(): RoomState {
    const room = createWaitingRoom(4);
    return expectOk(disconnectPlayer(room, { playerId: 'p4', now: BASE_TIME + STEP * 10 }));
  }

  it('房主可移除本轮加入、断线且未准备的玩家', () => {
    const room = roomWithOfflineNewPlayer();
    const result = removePlayer(room, {
      actorPlayerId: 'p1',
      targetPlayerId: 'p4',
      now: BASE_TIME + STEP * 11,
    });
    const state = expectOk(result);
    expect(state.players.map((player) => player.playerId)).toEqual(['p1', 'p2', 'p3']);
    expect(result.ok && result.effects).toContainEqual({
      type: 'notify_player_removed',
      playerId: 'p4',
    });
  });

  it('房主可移除在线玩家、已准备玩家与跨局保留玩家', () => {
    const online = createWaitingRoom(4);
    const removedOnline = expectOk(
      removePlayer(online, { actorPlayerId: 'p1', targetPlayerId: 'p4', now: BASE_TIME }),
    );
    expect(removedOnline.players.map((player) => player.playerId)).toEqual(['p1', 'p2', 'p3']);

    const ready = expectOk(setReady(online, { playerId: 'p4', ready: true, now: BASE_TIME + STEP }));
    const removedReady = expectOk(
      removePlayer(ready, { actorPlayerId: 'p1', targetPlayerId: 'p4', now: BASE_TIME + STEP * 2 }),
    );
    expect(removedReady.players.map((player) => player.playerId)).toEqual(['p1', 'p2', 'p3']);

    const offlineOld = expectOk(disconnectPlayer(online, { playerId: 'p2', now: BASE_TIME + STEP }));
    const carriedOver: RoomState = { ...offlineOld, waitingStartedAt: BASE_TIME + STEP * 5 };
    const removedCarried = expectOk(
      removePlayer(carriedOver, { actorPlayerId: 'p1', targetPlayerId: 'p2', now: BASE_TIME + STEP * 6 }),
    );
    expect(removedCarried.players.map((player) => player.playerId)).toEqual(['p1', 'p3', 'p4']);

    expectFail(
      removePlayer(online, { actorPlayerId: 'p1', targetPlayerId: 'p1', now: BASE_TIME }),
      'TARGET_NOT_REMOVABLE',
    );
  });

  it('非房主、非成员与非等待状态不能移除玩家', () => {
    const room = createWaitingRoom(4);
    expectFail(
      removePlayer(room, { actorPlayerId: 'p2', targetPlayerId: 'p4', now: BASE_TIME }),
      'NOT_HOST',
    );
    expectFail(
      removePlayer(room, { actorPlayerId: 'p9', targetPlayerId: 'p4', now: BASE_TIME }),
      'NOT_IN_ROOM',
    );
    expectFail(
      removePlayer({ ...room, status: 'playing' }, {
        actorPlayerId: 'p1',
        targetPlayerId: 'p4',
        now: BASE_TIME,
      }),
      'ROOM_LOCKED',
    );
  });

  it('移除断线的在线玩家不存在，目标已离线后才可移除', () => {
    const room = createWaitingRoom(4);
    const disconnected = expectOk(disconnectPlayer(room, { playerId: 'p4', now: BASE_TIME + STEP }));
    expect(disconnected.players.find((player) => player.playerId === 'p4')?.connection).toBe('offline');
    const removed = expectOk(
      removePlayer(disconnected, {
        actorPlayerId: 'p1',
        targetPlayerId: 'p4',
        now: BASE_TIME + STEP * 2,
      }),
    );
    expect(removed.players).toHaveLength(3);
  });
});
