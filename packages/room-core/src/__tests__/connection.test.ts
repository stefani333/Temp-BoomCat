import { describe, expect, it } from 'vitest';
import {
  confirmGameStarted,
  disconnectPlayer,
  finishGame,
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
  readyAll,
  snapshot,
  startPlaying,
} from './fixtures';

const T = BASE_TIME + STEP * 20;

describe('断线', () => {
  it('断线只改变连接状态，保留座位、准备状态与 joinSequence', () => {
    const room = createReadyRoom(3);
    const result = disconnectPlayer(room, { playerId: 'p2', connectionId: 'conn-p2', now: BASE_TIME });
    const state = expectOk(result);
    const player = state.players.find((item) => item.playerId === 'p2');
    expect(player).toMatchObject({
      connection: 'offline',
      connectionId: null,
      seat: 2,
      joinSequence: 2,
      isReady: true,
    });
    expect(state.roomVersion).toBe(room.roomVersion + 1);
    expect(result.ok && result.events).toEqual([{ type: 'player_disconnected', playerId: 'p2' }]);
  });

  it('重复断线是幂等操作，不增加版本', () => {
    const offline = expectOk(
      disconnectPlayer(createWaitingRoom(2), { playerId: 'p2', now: BASE_TIME }),
    );
    const result = disconnectPlayer(offline, { playerId: 'p2', now: BASE_TIME + STEP });
    expect(result.ok && result.changed).toBe(false);
    if (result.ok) expect(result.state.roomVersion).toBe(offline.roomVersion);
  });

  it('过期连接引用的断开事件被忽略', () => {
    const room = createWaitingRoom(2);
    const result = disconnectPlayer(room, { playerId: 'p2', connectionId: 'conn-stale', now: BASE_TIME });
    expect(result.ok && result.changed).toBe(false);
    if (result.ok) expect(result.state).toEqual(room);
  });

  it('等待房间房主断线后转移房主，对局中不转移', () => {
    const waiting = createWaitingRoom(3);
    const result = disconnectPlayer(waiting, { playerId: 'p1', now: BASE_TIME + STEP });
    const state = expectOk(result);
    expect(state.ownerPlayerId).toBe('p2');
    expect(result.ok && result.events.some((event) => event.type === 'host_transferred')).toBe(true);

    const playing = startPlaying(createReadyRoom(3), { now: T });
    const played = expectOk(disconnectPlayer(playing, { playerId: 'p1', now: T + STEP }));
    expect(played.ownerPlayerId).toBe('p1');
  });

  it('已结束房间的胜者断线会失去先手候选资格，只记录一次', () => {
    const playing = startPlaying(createReadyRoom(2), { now: T });
    const finished = expectOk(
      finishGame(playing, { gameId: 'game-1', winnerPlayerId: 'p2', now: T + STEP }),
    );
    const result = disconnectPlayer(finished, { playerId: 'p2', now: T + STEP * 2 });
    const state = expectOk(result);
    expect(state.lastGame?.winnerDisqualified).toBe(true);
    expect(result.ok && result.events.some((event) => event.type === 'winner_disqualified')).toBe(true);

    const reconnected = expectOk(
      reconnectPlayer(state, { playerId: 'p2', connectionId: 'conn-p2', now: T + STEP * 3 }),
    );
    expect(reconnected.lastGame?.winnerDisqualified).toBe(true);
  });

  it('后续对局进行中，上一局胜者断线不影响其记录', () => {
    let state = startPlaying(createReadyRoom(2), { now: T });
    state = expectOk(finishGame(state, { gameId: 'game-1', winnerPlayerId: 'p2', now: T + STEP }));
    state = expectOk(startRematch(state, { actorPlayerId: 'p1', now: T + STEP * 2 }));
    state = readyAll(state, T + STEP * 3);
    const planState = state;
    state = expectOk(
      confirmGameStarted(planState, {
        plan: {
          roomId: planState.roomId,
          roomVersion: planState.roomVersion,
          gameNo: 2,
          targetPlayerCount: 2,
          startPlayerId: 'p2',
          playerOrder: ['p1', 'p2'],
        },
        gameId: 'game-2',
        now: T + STEP * 4,
      }),
    );
    const disconnected = expectOk(disconnectPlayer(state, { playerId: 'p2', now: T + STEP * 5 }));
    expect(disconnected.lastGame?.winnerDisqualified).toBe(false);
  });

  it('非成员断线被拒绝', () => {
    expectFail(disconnectPlayer(createWaitingRoom(2), { playerId: 'p9', now: BASE_TIME }), 'NOT_IN_ROOM');
  });
});

describe('重连', () => {
  it('重连恢复在线并保留座位，重复相同连接是幂等操作', () => {
    const room = createWaitingRoom(3);
    const offline = expectOk(disconnectPlayer(room, { playerId: 'p2', now: BASE_TIME }));
    const result = reconnectPlayer(offline, {
      playerId: 'p2',
      connectionId: 'conn-p2',
      now: BASE_TIME + STEP,
    });
    const state = expectOk(result);
    expect(state.players.find((player) => player.playerId === 'p2')).toMatchObject({
      connection: 'online',
      connectionId: 'conn-p2',
      seat: 2,
    });
    const repeat = reconnectPlayer(state, {
      playerId: 'p2',
      connectionId: 'conn-p2',
      now: BASE_TIME + STEP * 2,
    });
    expect(repeat.ok && repeat.changed).toBe(false);
  });

  it('同一玩家新连接替换旧连接并给出断开旧连接的副作用意图', () => {
    const room = createWaitingRoom(2);
    const result = reconnectPlayer(room, {
      playerId: 'p2',
      connectionId: 'conn-new',
      now: BASE_TIME + STEP,
    });
    const state = expectOk(result);
    expect(state.players.find((player) => player.playerId === 'p2')?.connectionId).toBe('conn-new');
    expect(result.ok && result.effects).toEqual([
      { type: 'disconnect_replaced_connection', playerId: 'p2', connectionId: 'conn-p2' },
    ]);
    expect(result.ok && result.events).toEqual([
      { type: 'player_reconnected', playerId: 'p2', replacedConnectionId: 'conn-p2' },
    ]);
  });

  it('非成员重连与缺少连接引用被拒绝', () => {
    const room = createWaitingRoom(2);
    expectFail(
      reconnectPlayer(room, { playerId: 'p9', connectionId: 'conn-x', now: BASE_TIME }),
      'NOT_IN_ROOM',
    );
    expectFail(
      reconnectPlayer(room, { playerId: 'p2', connectionId: '', now: BASE_TIME }),
      'INVALID_INPUT',
    );
  });
});

describe('等待房间回收计时', () => {
  it('全部断线时记录起点，有人重连后清空', () => {
    const room = createWaitingRoom(2);
    const first = expectOk(disconnectPlayer(room, { playerId: 'p2', now: BASE_TIME + STEP }));
    expect(first.waitingEmptySince).toBeNull();
    const second = expectOk(disconnectPlayer(first, { playerId: 'p1', now: BASE_TIME + STEP * 2 }));
    expect(second.waitingEmptySince).toBe(BASE_TIME + STEP * 2);
    const reconnected = expectOk(
      reconnectPlayer(second, { playerId: 'p2', connectionId: 'conn-p2', now: BASE_TIME + STEP * 3 }),
    );
    expect(reconnected.waitingEmptySince).toBeNull();
  });

  it('已准备玩家断线后仍视为已准备，重连后可继续开始流程', () => {
    const room = createReadyRoom(2);
    const offline = expectOk(disconnectPlayer(room, { playerId: 'p2', now: BASE_TIME + STEP }));
    expect(offline.players.find((player) => player.playerId === 'p2')?.isReady).toBe(true);
    const reconnected = expectOk(
      reconnectPlayer(offline, {
        playerId: 'p2',
        connectionId: 'conn-p2',
        now: BASE_TIME + STEP * 2,
      }),
    );
    const before = snapshot(reconnected);
    expect(reconnected).toEqual(before);
  });

  it('断线玩家不能修改准备状态', () => {
    const room = createReadyRoom(3);
    const offline: RoomState = {
      ...room,
      players: room.players.map((player) =>
        player.playerId === 'p3' ? { ...player, connection: 'offline', connectionId: null } : player,
      ),
    };
    expectFail(setReady(offline, { playerId: 'p3', ready: true, now: BASE_TIME }), 'PLAYER_OFFLINE');
  });
});
