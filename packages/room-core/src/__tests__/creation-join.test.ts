import { describe, expect, it } from 'vitest';
import {
  changeTargetPlayerCount,
  createRoom,
  isRoomCodeValid,
  joinRoom,
  setReady,
  type RoomState,
} from '../index';
import {
  BASE_TIME,
  ROOM_CODE,
  createReadyRoom,
  createWaitingRoom,
  expectFail,
  expectOk,
  snapshot,
  STEP,
} from './fixtures';

function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    roomId: 'room-1',
    roomCode: ROOM_CODE,
    hostPlayerId: 'p1',
    hostNickname: '房主',
    targetPlayerCount: 3,
    now: BASE_TIME,
    connectionId: 'conn-p1',
    ...overrides,
  };
}

describe('创建房间', () => {
  it('创建成功后房间处于等待状态且房主占座 1', () => {
    const result = createRoom(baseInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const state = result.state;
    expect(state.status).toBe('waiting');
    expect(state.roomVersion).toBe(0);
    expect(state.ownerPlayerId).toBe('p1');
    expect(state.targetPlayerCount).toBe(3);
    expect(state.players).toHaveLength(1);
    expect(state.players[0]).toMatchObject({
      playerId: 'p1',
      seat: 1,
      joinSequence: 1,
      isReady: false,
      connection: 'online',
      connectionId: 'conn-p1',
      eliminated: false,
      isSpectator: false,
    });
    expect(state.nextJoinSequence).toBe(2);
    expect(state.waitingStartedAt).toBe(BASE_TIME);
    expect(state.waitingEmptySince).toBeNull();
    expect(result.events.map((event) => event.type)).toEqual(['room_created']);
  });

  it('创建时没有连接引用则房主为离线并开始回收计时', () => {
    const result = createRoom(baseInput({ connectionId: undefined }));
    const state = expectOk(result);
    expect(state.players[0]?.connection).toBe('offline');
    expect(state.players[0]?.connectionId).toBeNull();
    expect(state.waitingEmptySince).toBe(BASE_TIME);
  });

  it.each([1, 6, 0, -1, 2.5, Number.NaN])('目标人数 %s 被拒绝', (count) => {
    expectFail(createRoom(baseInput({ targetPlayerCount: count })), 'INVALID_TARGET_COUNT');
  });

  it.each(['abc234', 'ABC23', 'ABCDEI', 'ABC012', 'ABCDE'])('房间号 %s 被拒绝', (code) => {
    expectFail(createRoom(baseInput({ roomCode: code })), 'INVALID_ROOM_CODE');
  });

  it('房间号只接受六位且排除 I、O、0、1 的大写字母数字', () => {
    expect(isRoomCodeValid('ABC234')).toBe(true);
    expect(isRoomCodeValid('ZZZZZZ')).toBe(true);
    expect(isRoomCodeValid('ABCI23')).toBe(false);
    expect(isRoomCodeValid('ABCO23')).toBe(false);
    expect(isRoomCodeValid('ABC023')).toBe(false);
    expect(isRoomCodeValid('ABC123')).toBe(false);
    expect(isRoomCodeValid(123456)).toBe(false);
  });

  it('房间号、房间 ID 与时间非法时分别拒绝', () => {
    expectFail(createRoom(baseInput({ roomId: '' })), 'INVALID_INPUT');
    expectFail(createRoom(baseInput({ hostPlayerId: '' })), 'INVALID_INPUT');
    expectFail(createRoom(baseInput({ now: Number.NaN })), 'INVALID_INPUT');
  });

  it('昵称长度边界与敏感词过滤接口生效', () => {
    for (const hostNickname of ['猫咪', '猫' .repeat(8), 'abcd', 'a'.repeat(16), '猫_ab', '猫'.repeat(7) + 'a_']) {
      expect(createRoom(baseInput({ hostNickname })).ok).toBe(true);
    }
    for (const hostNickname of ['猫', 'abc', '猫'.repeat(9), 'a'.repeat(17), '猫'.repeat(8) + 'a', '猫 咪', '猫咪!', '猫咪😀']) {
      expectFail(createRoom(baseInput({ hostNickname })), 'INVALID_NICKNAME');
    }
    expectFail(createRoom(baseInput({ hostNickname: '' })), 'INVALID_NICKNAME');
    expectFail(createRoom(baseInput({ hostNickname: 'x'.repeat(25) })), 'INVALID_NICKNAME');
    expect(createRoom(baseInput({ hostNickname: 'x'.repeat(16) })).ok).toBe(true);
    expectFail(
      createRoom(baseInput({ nicknameFilter: { isAllowed: () => false } })),
      'NICKNAME_REJECTED',
    );
    expect(
      createRoom(baseInput({ nicknameFilter: { isAllowed: (name: string) => name !== '房主' } })).ok,
    ).toBe(false);
  });
});

describe('加入房间', () => {
  it('新玩家占最小空位并获得递增 joinSequence', () => {
    const room = createWaitingRoom(4);
    expect(room.players.map((player) => player.seat)).toEqual([1, 2, 3, 4]);
    expect(room.players.map((player) => player.joinSequence)).toEqual([1, 2, 3, 4]);
    expect(room.players.every((player) => !player.isReady)).toBe(true);
    expect(room.nextJoinSequence).toBe(5);
  });

  it('房间满员后拒绝加入', () => {
    const room = createWaitingRoom(3);
    expectFail(
      joinRoom(room, {
        playerId: 'p9',
        nickname: '第九人',
        connectionId: 'conn-p9',
        now: BASE_TIME + STEP * 9,
      }),
      'ROOM_FULL',
    );
  });

  it('已在房间内的玩家重复加入被拒绝', () => {
    const room = createWaitingRoom(3);
    expectFail(
      joinRoom(room, {
        playerId: 'p1',
        nickname: '房主',
        connectionId: 'conn-x',
        now: BASE_TIME + STEP,
      }),
      'ALREADY_IN_ROOM',
    );
  });

  it('对局中禁止加入，已解散或关闭的房间返回 ROOM_CLOSED', () => {
    const playing = { ...createWaitingRoom(3), status: 'playing' as const };
    expectFail(
      joinRoom(playing, {
        playerId: 'p9',
        nickname: '第九人',
        connectionId: 'conn-p9',
        now: BASE_TIME,
      }),
      'ROOM_LOCKED',
    );
    for (const status of ['dissolved', 'closed'] as const) {
      const closed = { ...createWaitingRoom(2), status };
      expectFail(
        joinRoom(closed, {
          playerId: 'p9',
          nickname: '第九人',
          connectionId: 'conn-p9',
          now: BASE_TIME,
        }),
        'ROOM_CLOSED',
      );
    }
  });

  it('加入缺少连接引用或昵称非法时拒绝', () => {
    const room = createWaitingRoom(3);
    expectFail(
      joinRoom(room, { playerId: 'p9', nickname: '第九人', connectionId: '', now: BASE_TIME }),
      'INVALID_INPUT',
    );
    expectFail(
      joinRoom(room, { playerId: 'p9', nickname: ' ', connectionId: 'conn-p9', now: BASE_TIME }),
      'INVALID_NICKNAME',
    );
  });

  it('失败的加入不会改变原状态与房间版本', () => {
    const room = createWaitingRoom(2);
    const before = snapshot(room);
    const result = joinRoom(room, {
      playerId: 'p1',
      nickname: '房主',
      connectionId: 'conn-p1',
      now: BASE_TIME,
    });
    expect(result.ok).toBe(false);
    expect(room).toEqual(before);
    expect(room.roomVersion).toBe(before.roomVersion);
  });
});

describe('准备状态', () => {
  it('准备与取消准备改变版本并产生事件', () => {
    const room = createWaitingRoom(2);
    const ready = expectOk(
      setReady(room, { playerId: 'p2', ready: true, now: BASE_TIME + STEP }),
    );
    expect(ready.players.find((player) => player.playerId === 'p2')?.isReady).toBe(true);
    expect(ready.roomVersion).toBe(room.roomVersion + 1);
    const cancelled = expectOk(
      setReady(ready, { playerId: 'p2', ready: false, now: BASE_TIME + STEP * 2 }),
    );
    expect(cancelled.players.find((player) => player.playerId === 'p2')?.isReady).toBe(false);
  });

  it('重复设置相同准备状态是幂等操作，不增加版本', () => {
    const room = createReadyRoom(2);
    const result = setReady(room, { playerId: 'p2', ready: true, now: BASE_TIME + STEP * 20 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.changed).toBe(false);
    expect(result.state.roomVersion).toBe(room.roomVersion);
    expect(result.events).toEqual([]);
  });

  it('断线玩家不能修改准备状态，非等待状态禁止修改准备', () => {
    const room = createWaitingRoom(2);
    const offline: RoomState = {
      ...room,
      players: room.players.map((player) =>
        player.playerId === 'p2'
          ? { ...player, connection: 'offline', connectionId: null }
          : player,
      ),
    };
    expectFail(setReady(offline, { playerId: 'p2', ready: true, now: BASE_TIME }), 'PLAYER_OFFLINE');
    expectFail(
      setReady({ ...room, status: 'playing' }, { playerId: 'p1', ready: true, now: BASE_TIME }),
      'ROOM_LOCKED',
    );
    expectFail(setReady(room, { playerId: 'p9', ready: true, now: BASE_TIME }), 'NOT_IN_ROOM');
  });
});

describe('目标人数不可修改', () => {
  it('房主修改目标人数被明确拒绝', () => {
    const room = createWaitingRoom(3);
    expectFail(
      changeTargetPlayerCount(room, {
        actorPlayerId: 'p1',
        targetPlayerCount: 4,
        now: BASE_TIME + STEP,
      }),
      'TARGET_LOCKED',
    );
  });

  it('非房主与非法目标人数在锁定判断前被拒绝', () => {
    const room = createWaitingRoom(3);
    expectFail(
      changeTargetPlayerCount(room, {
        actorPlayerId: 'p2',
        targetPlayerCount: 4,
        now: BASE_TIME,
      }),
      'NOT_HOST',
    );
    expectFail(
      changeTargetPlayerCount(room, {
        actorPlayerId: 'p1',
        targetPlayerCount: 6,
        now: BASE_TIME,
      }),
      'INVALID_TARGET_COUNT',
    );
    expectFail(
      changeTargetPlayerCount(room, {
        actorPlayerId: 'p9',
        targetPlayerCount: 4,
        now: BASE_TIME,
      }),
      'NOT_IN_ROOM',
    );
  });
});
