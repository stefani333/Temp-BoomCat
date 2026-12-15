/*
 * 测试夹具：游客会话、房间视图与对局视图。
 * 对局视图由真实的 @bombcat/game-core 引擎生成，避免手写结构与服务端不一致。
 */
import { GameEngine, getGameView } from '@bombcat/game-core';
import type { MultiplayerGameView, RoomMemberView, RoomView } from '../types';

const SESSION_KEY = 'bombcat.mp.session.v1';

export const HOST_ID = 'player-a';
export const GUEST_ID = 'player-b';
export const ROOM_ID = 'room-1';
export const ROOM_CODE = 'ABC234';

/** 写入一份有效游客会话，避免测试触发 /api/v1/guests 网络请求。 */
export function seedSession(guestId: string = HOST_ID): void {
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      guestId,
      displayName: '甲',
      sessionToken: `token-${guestId}`,
      expiresAt: Date.now() + 3_600_000,
    }),
  );
}

export function makeMembers(
  options: { hostReady?: boolean; guestReady?: boolean } = {},
): RoomMemberView[] {
  const { hostReady = true, guestReady = true } = options;
  return [
    {
      playerId: HOST_ID,
      nickname: '甲',
      seat: 1,
      joinSequence: 1,
      isReady: hostReady,
      online: true,
      isHost: true,
      eliminated: false,
      isSpectator: false,
    },
    {
      playerId: GUEST_ID,
      nickname: '乙',
      seat: 2,
      joinSequence: 2,
      isReady: guestReady,
      online: true,
      isHost: false,
      eliminated: false,
      isSpectator: false,
    },
  ];
}

export function makeRoom(overrides: Partial<RoomView> = {}): RoomView {
  return {
    roomId: ROOM_ID,
    roomCode: ROOM_CODE,
    status: 'waiting',
    ownerPlayerId: HOST_ID,
    targetPlayerCount: 2,
    roomVersion: 5,
    members: makeMembers(),
    createdAt: 1_700_000_000_000,
    waitingStartedAt: 1_700_000_000_000,
    finishedAt: null,
    dissolvedAt: null,
    lastGame: null,
    vote: null,
    lastVote: null,
    ...overrides,
  };
}

/**
 * 生成权威对局视图：
 * - 默认状态为开局初始状态（手牌 5 张、第 1 回合）；
 * - progressed 为 true 时先让当前玩家抽一张牌，得到可区分的手牌 6 张、第 2 回合。
 * 用真实引擎生成，测试断言的是「客户端是否采用了服务端权威视图」，而不是夹具本身。
 */
export function makeGameView(
  options: {
    gameId?: string;
    progressed?: boolean;
    myPlayerId?: string;
    roomVersion?: number;
  } = {},
): MultiplayerGameView {
  const { gameId = 'game-1', progressed = false, myPlayerId = HOST_ID, roomVersion = 6 } = options;
  const engine = GameEngine.createRoom({
    targetPlayerCount: 2,
    seed: 20260101,
    roomId: ROOM_ID,
    hostPlayerId: HOST_ID,
    hostName: '甲',
    gameId,
  });
  engine.apply({ type: 'JOIN_ROOM', name: '乙', isBot: false, playerId: GUEST_ID });
  engine.apply({ type: 'SET_READY', playerId: HOST_ID, ready: true });
  engine.apply({ type: 'SET_READY', playerId: GUEST_ID, ready: true });
  engine.apply({ type: 'START_GAME', playerId: HOST_ID });
  if (progressed) engine.apply({ type: 'DRAW_CARD', playerId: HOST_ID });

  return {
    ...getGameView(engine, myPlayerId),
    roomVersion,
    isSpectator: false,
    eliminated: false,
  };
}
