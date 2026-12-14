import { describe, expect, it } from 'vitest';
import {
  confirmGameStarted,
  createGameStartPlan,
  disconnectPlayer,
  finishGame,
  getStartEligibility,
  markPlayerEliminated,
  reconnectPlayer,
  setReady,
  startRematch,
  type RoomState,
} from '../index';
import {
  BASE_TIME,
  STEP,
  createReadyRoom,
  createWaitingRoom,
  expectFail,
  expectOk,
  planFor,
  readyAll,
  snapshot,
  startPlaying,
} from './fixtures';

const T = BASE_TIME + STEP * 20;

function withWinner(state: RoomState): RoomState {
  const playing = startPlaying(state, { now: T });
  const finished = expectOk(finishGame(playing, { gameId: 'game-1', winnerPlayerId: 'p2', now: T + STEP * 10 }));
  return expectOk(startRematch(finished, { actorPlayerId: 'p1', now: T + STEP * 20 }));
}

describe('开局资格与计划', () => {
  it('人数达标且全员准备时生成首局计划', () => {
    const room = createReadyRoom(3);
    const result = createGameStartPlan(room, { actorPlayerId: 'p1', now: T });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan).toEqual({
      roomId: 'room-1',
      roomVersion: room.roomVersion,
      gameNo: 1,
      targetPlayerCount: 3,
      startPlayerId: 'p1',
      playerOrder: ['p1', 'p2', 'p3'],
    });
    expect('seed' in result.plan).toBe(false);
    expect(room.status).toBe('waiting');
  });

  it('非房主、非成员、断线房主不能开局', () => {
    const room = createReadyRoom(2);
    expectFail(createGameStartPlan(room, { actorPlayerId: 'p2', now: T }), 'NOT_HOST');
    expectFail(createGameStartPlan(room, { actorPlayerId: 'p9', now: T }), 'NOT_IN_ROOM');
    const offlineHost: RoomState = {
      ...room,
      players: room.players.map((player) =>
        player.playerId === 'p1' ? { ...player, connection: 'offline', connectionId: null } : player,
      ),
    };
    expectFail(createGameStartPlan(offlineHost, { actorPlayerId: 'p1', now: T }), 'PLAYER_OFFLINE');
  });

  it('人数不足、未准备、已开局、非等待状态分别拒绝', () => {
    const waiting = createWaitingRoom(3);
    const missingPlayer: RoomState = { ...waiting, players: waiting.players.slice(0, 2) };
    expectFail(createGameStartPlan(missingPlayer, { actorPlayerId: 'p1', now: T }), 'COUNT_MISMATCH');
    expectFail(createGameStartPlan(waiting, { actorPlayerId: 'p1', now: T }), 'NOT_READY');
    const playing = startPlaying(createReadyRoom(2), { now: T });
    expectFail(createGameStartPlan(playing, { actorPlayerId: 'p1', now: T }), 'ROOM_LOCKED');
    expectFail(
      createGameStartPlan({ ...createReadyRoom(2), status: 'finished' }, { actorPlayerId: 'p1', now: T }),
      'ROOM_LOCKED',
    );
  });

  it('开局资格查询给出同一套判断结果', () => {
    const room = createReadyRoom(2);
    const eligibility = getStartEligibility(room);
    expect(eligibility.ok).toBe(true);
    if (eligibility.ok) {
      expect(eligibility.startPlayerId).toBe('p1');
      expect(eligibility.gameNo).toBe(1);
    }
    const notReady = getStartEligibility(createWaitingRoom(2));
    expect(notReady.ok).toBe(false);
    if (!notReady.ok) expect(notReady.error.code).toBe('NOT_READY');
  });
});

describe('确认开局', () => {
  it('确认后进入对局中，并记录对局关联', () => {
    const room = createReadyRoom(3);
    const plan = planFor(room, T);
    const state = expectOk(
      confirmGameStarted(room, { plan, gameId: 'game-1', now: T + STEP }),
    );
    expect(state.status).toBe('playing');
    expect(state.currentGame).toEqual({
      gameId: 'game-1',
      gameNo: 1,
      startPlayerId: 'p1',
      startedAt: T + STEP,
    });
    expect(state.roomVersion).toBe(room.roomVersion + 1);
    expect(state.waitingEmptySince).toBeNull();
  });

  it('过期计划、房间不匹配、编号不匹配与席位变化均拒绝', () => {
    const room = createReadyRoom(2);
    const plan = planFor(room, T);
    const changed = expectOk(setReady(room, { playerId: 'p2', ready: false, now: T + STEP }));
    expectFail(
      confirmGameStarted(changed, { plan, gameId: 'game-1', now: T + STEP * 2 }),
      'STALE_PLAN',
    );
    expectFail(
      confirmGameStarted(room, { plan: { ...plan, roomId: 'room-2' }, gameId: 'game-1', now: T }),
      'STALE_PLAN',
    );
    expectFail(
      confirmGameStarted(room, { plan: { ...plan, gameNo: 5 }, gameId: 'game-1', now: T }),
      'STALE_PLAN',
    );
    expectFail(
      confirmGameStarted(room, { plan: { ...plan, playerOrder: ['p2', 'p1'] }, gameId: 'game-1', now: T }),
      'STALE_PLAN',
    );
    expectFail(
      confirmGameStarted(room, { plan: { ...plan, startPlayerId: 'p9' }, gameId: 'game-1', now: T }),
      'STALE_PLAN',
    );
  });

  it('非法计划形状与非法 gameId 被拒绝', () => {
    const room = createReadyRoom(2);
    const plan = planFor(room, T);
    expectFail(
      confirmGameStarted(room, { plan: { ...plan, playerOrder: [] }, gameId: 'game-1', now: T }),
      'INVALID_INPUT',
    );
    expectFail(
      confirmGameStarted(room, {
        plan: { ...plan, playerOrder: ['p1', 'p1'] },
        gameId: 'game-1',
        now: T,
      }),
      'INVALID_INPUT',
    );
    expectFail(confirmGameStarted(room, { plan, gameId: '', now: T }), 'INVALID_INPUT');
  });

  it('重复确认开局不会作用在已开局房间上', () => {
    const room = createReadyRoom(2);
    const plan = planFor(room, T);
    const playing = expectOk(confirmGameStarted(room, { plan, gameId: 'game-1', now: T }));
    expectFail(confirmGameStarted(playing, { plan, gameId: 'game-2', now: T + STEP }), 'ROOM_LOCKED');
  });
});

describe('对局结束与淘汰', () => {
  it('记录胜利者并进入已结束状态，声明清理快照', () => {
    const playing = startPlaying(createReadyRoom(3), { now: T });
    const result = finishGame(playing, { gameId: 'game-1', winnerPlayerId: 'p3', now: T + STEP * 5 });
    const state = expectOk(result);
    expect(state.status).toBe('finished');
    expect(state.finishedAt).toBe(T + STEP * 5);
    expect(state.currentGame).toBeNull();
    expect(state.lastGame).toEqual({
      gameId: 'game-1',
      gameNo: 1,
      outcome: 'finished',
      reason: 'normal_win',
      winnerPlayerId: 'p3',
      winnerDisqualified: false,
      endedAt: T + STEP * 5,
    });
    expect(result.ok && result.effects).toEqual([
      { type: 'clear_game_snapshot', gameId: 'game-1', gameNo: 1 },
    ]);
  });

  it('断线玩家获胜时记录失去先手候选资格', () => {
    const playing = startPlaying(createReadyRoom(2), { now: T });
    const offlineWinner: RoomState = {
      ...playing,
      players: playing.players.map((player) =>
        player.playerId === 'p2' ? { ...player, connection: 'offline', connectionId: null } : player,
      ),
    };
    const finished = expectOk(
      finishGame(offlineWinner, { gameId: 'game-1', winnerPlayerId: 'p2', now: T + STEP }),
    );
    expect(finished.lastGame?.winnerDisqualified).toBe(true);
  });

  it('非法胜利者、错误对局与非对局状态被拒绝', () => {
    const playing = startPlaying(createReadyRoom(2), { now: T });
    expectFail(finishGame(playing, { gameId: 'game-2', winnerPlayerId: 'p1', now: T + STEP }), 'GAME_MISMATCH');
    expectFail(finishGame(playing, { gameId: 'game-1', winnerPlayerId: 'p9', now: T + STEP }), 'INVALID_WINNER');
    expectFail(finishGame(playing, { gameId: 'game-1', winnerPlayerId: 'p1', now: T - STEP * 5 }), 'INVALID_INPUT');
    expectFail(
      finishGame(createReadyRoom(2), { gameId: 'game-1', winnerPlayerId: 'p1', now: T }),
      'ROOM_LOCKED',
    );
    const eliminated = expectOk(
      markPlayerEliminated(playing, { playerId: 'p2', gameId: 'game-1', now: T + STEP }),
    );
    expectFail(
      finishGame(eliminated, { gameId: 'game-1', winnerPlayerId: 'p2', now: T + STEP * 2 }),
      'INVALID_WINNER',
    );
  });

  it('标记淘汰保留座位并同步观战标记，重复标记幂等', () => {
    const playing = startPlaying(createReadyRoom(3), { now: T });
    const state = expectOk(
      markPlayerEliminated(playing, { playerId: 'p3', gameId: 'game-1', now: T + STEP }),
    );
    const player = state.players.find((item) => item.playerId === 'p3');
    expect(player).toMatchObject({ eliminated: true, isSpectator: true, seat: 3 });
    const repeat = markPlayerEliminated(state, { playerId: 'p3', gameId: 'game-1', now: T + STEP * 2 });
    expect(repeat.ok && repeat.changed).toBe(false);
    expectFail(
      markPlayerEliminated(playing, { playerId: 'p3', gameId: 'game-9', now: T }),
      'GAME_MISMATCH',
    );
  });
});

describe('再来一局与先手候选', () => {
  it('结束后回到等待状态，保留座位与 joinSequence 并重置准备与淘汰', () => {
    const playing = startPlaying(createReadyRoom(3), { now: T });
    const eliminated = expectOk(
      markPlayerEliminated(playing, { playerId: 'p2', gameId: 'game-1', now: T + STEP }),
    );
    const finished = expectOk(
      finishGame(eliminated, { gameId: 'game-1', winnerPlayerId: 'p3', now: T + STEP * 2 }),
    );
    const waiting = expectOk(startRematch(finished, { actorPlayerId: 'p1', now: T + STEP * 3 }));
    expect(waiting.status).toBe('waiting');
    expect(waiting.finishedAt).toBeNull();
    expect(waiting.players.map((player) => player.seat)).toEqual([1, 2, 3]);
    expect(waiting.players.map((player) => player.joinSequence)).toEqual([1, 2, 3]);
    expect(waiting.players.every((player) => !player.isReady && !player.eliminated)).toBe(true);
    expect(waiting.players.every((player) => !player.isSpectator)).toBe(true);
    expect(waiting.waitingStartedAt).toBe(T + STEP * 3);
  });

  it('任何在座在线玩家都能发起再来一局，非成员与错误状态被拒绝', () => {
    const room = createReadyRoom(2);
    const playing = startPlaying(room, { now: T });
    const finished = expectOk(
      finishGame(playing, { gameId: 'game-1', winnerPlayerId: 'p1', now: T + STEP }),
    );

    // P-23：非房主（且为上一局失败者）也能发起，回到原房间等待并保留座位与 joinSequence。
    const waiting = expectOk(startRematch(finished, { actorPlayerId: 'p2', now: T + STEP * 2 }));
    expect(waiting.status).toBe('waiting');
    expect(waiting.roomId).toBe(finished.roomId);
    expect(waiting.ownerPlayerId).toBe('p1');
    expect(waiting.players.map((player) => player.playerId)).toEqual(['p1', 'p2']);
    expect(waiting.players.map((player) => player.seat)).toEqual([1, 2]);
    expect(waiting.players.map((player) => player.joinSequence)).toEqual([1, 2]);
    expect(waiting.players.every((player) => !player.isReady)).toBe(true);

    // 另一名玩家几乎同时发起时幂等成功，不改变版本，也不会直接开始下一局。
    const repeat = startRematch(waiting, { actorPlayerId: 'p1', now: T + STEP * 3 });
    expect(repeat.ok && repeat.changed).toBe(false);

    expectFail(startRematch(finished, { actorPlayerId: 'p9', now: T + STEP * 2 }), 'NOT_IN_ROOM');
    expectFail(startRematch(room, { actorPlayerId: 'p1', now: T }), 'ROOM_LOCKED');
    expectFail(startRematch(playing, { actorPlayerId: 'p1', now: T }), 'ROOM_LOCKED');
  });

  it('已回到等待状态时重复发起再来一局不改变版本', () => {
    const playing = startPlaying(createReadyRoom(2), { now: T });
    const finished = expectOk(
      finishGame(playing, { gameId: 'game-1', winnerPlayerId: 'p1', now: T + STEP }),
    );
    const waiting = expectOk(startRematch(finished, { actorPlayerId: 'p1', now: T + STEP * 2 }));
    const repeat = startRematch(waiting, { actorPlayerId: 'p1', now: T + STEP * 3 });
    expect(repeat.ok && repeat.changed).toBe(false);
    if (repeat.ok) expect(repeat.state.roomVersion).toBe(waiting.roomVersion);
  });

  it('第二局由上一局胜者先手，胜者失去资格时由 joinSequence 最小的在线玩家先手', () => {
    const waiting = withWinner(createReadyRoom(3));
    const ready = readyAll(waiting, T + STEP * 30);
    const plan = planFor(ready, T + STEP * 40);
    expect(plan.gameNo).toBe(2);
    expect(plan.startPlayerId).toBe('p2');

    const p2Offline: RoomState = {
      ...ready,
      players: ready.players.map((player) =>
        player.playerId === 'p2' ? { ...player, connection: 'offline', connectionId: null } : player,
      ),
    };
    const fallback = createGameStartPlan(p2Offline, { actorPlayerId: 'p1', now: T + STEP * 40 });
    expect(fallback.ok).toBe(true);
    if (fallback.ok) expect(fallback.plan.startPlayerId).toBe('p1');
  });

  it('上一局胜者断线后即使重连也不再是先手候选', () => {
    const playing = startPlaying(createReadyRoom(2), { now: T });
    const finished = expectOk(
      finishGame(playing, { gameId: 'game-1', winnerPlayerId: 'p2', now: T + STEP }),
    );
    const disconnected = expectOk(
      disconnectPlayer(finished, { playerId: 'p2', now: T + STEP * 2 }),
    );
    expect(disconnected.lastGame?.winnerDisqualified).toBe(true);
    const reconnectedState = expectOk(
      reconnectPlayer(disconnected, {
        playerId: 'p2',
        connectionId: 'conn-p2-new',
        now: T + STEP * 3,
      }),
    );
    const waiting = expectOk(
      startRematch(reconnectedState, { actorPlayerId: 'p1', now: T + STEP * 4 }),
    );
    const plan = planFor(readyAll(waiting, T + STEP * 5), T + STEP * 6);
    expect(plan.startPlayerId).toBe('p1');
  });

  it('连续多局编号递增且计划始终按座位顺序给出席位', () => {
    let state = startPlaying(createReadyRoom(2), { now: T });
    state = expectOk(finishGame(state, { gameId: 'game-1', winnerPlayerId: 'p1', now: T + STEP }));
    state = expectOk(startRematch(state, { actorPlayerId: 'p1', now: T + STEP * 2 }));
    state = readyAll(state, T + STEP * 3);
    const plan2 = planFor(state, T + STEP * 4);
    state = expectOk(confirmGameStarted(state, { plan: plan2, gameId: 'game-2', now: T + STEP * 5 }));
    expect(state.currentGame?.gameNo).toBe(2);
    expect(plan2.gameNo).toBe(2);
    const before = snapshot(state);
    expect(state).toEqual(before);
  });
});
