import {
  confirmGameStarted,
  createGameStartPlan,
  createRoom,
  joinRoom,
  setReady,
  startDissolutionVote,
  type GameStartPlan,
  type PlayerCount,
  type RoomState,
  type RoomTransitionResult,
} from '../index';

export const BASE_TIME = 1_800_000_000_000;
export const STEP = 1_000;
export const ROOM_CODE = 'ABC234';

let idSeq = 0;

export function nextId(prefix: string): string {
  idSeq += 1;
  return `${prefix}-${idSeq}`;
}

export function createWaitingRoom(
  count: PlayerCount = 2,
  options: { now?: number; connectionId?: string } = {},
): RoomState {
  const now = options.now ?? BASE_TIME;
  const created = createRoom({
    roomId: 'room-1',
    roomCode: ROOM_CODE,
    hostPlayerId: 'p1',
    hostNickname: '房主',
    targetPlayerCount: count,
    now,
    connectionId: options.connectionId ?? 'conn-p1',
  });
  let state = expectOk(created);
  for (let index = 2; index <= count; index += 1) {
    state = expectOk(
      joinRoom(state, {
        playerId: `p${index}`,
        nickname: `玩家${index}`,
        connectionId: `conn-p${index}`,
        now: now + STEP * (index - 1),
      }),
    );
  }
  return state;
}

export function readyAll(state: RoomState, now = BASE_TIME + STEP * 10): RoomState {
  let current = state;
  for (const player of state.players) {
    current = expectOk(setReady(current, { playerId: player.playerId, ready: true, now }));
  }
  return current;
}

export function createReadyRoom(
  count: PlayerCount = 2,
  options: { now?: number; connectionId?: string } = {},
): RoomState {
  return readyAll(createWaitingRoom(count, options), (options.now ?? BASE_TIME) + STEP * 10);
}

export function planFor(state: RoomState, now = BASE_TIME + STEP * 20): GameStartPlan {
  const result = createGameStartPlan(state, { actorPlayerId: 'p1', now });
  if (!result.ok) throw new Error(`生成开局计划失败：${result.error.code}`);
  return result.plan;
}

export function startPlaying(
  state: RoomState,
  options: { gameId?: string; now?: number } = {},
): RoomState {
  const now = options.now ?? BASE_TIME + STEP * 20;
  const plan = planFor(state, now);
  return expectOk(
    confirmGameStarted(state, {
      plan,
      gameId: options.gameId ?? 'game-1',
      now: now + STEP,
    }),
  );
}

export function expectOk(result: RoomTransitionResult): RoomState {
  if (!result.ok) throw new Error(`预期成功，实际失败：${result.error.code} ${result.error.detail}`);
  return result.state;
}

export function expectFail(
  result: { ok: true } | { ok: false; error: { code: string; detail: string } },
  code: string,
): void {
  if (result.ok) throw new Error(`预期失败 ${code}，实际成功`);
  if (result.error.code !== code) {
    throw new Error(`预期错误 ${code}，实际 ${result.error.code}（${result.error.detail}）`);
  }
}

export function startVote(state: RoomState, actorPlayerId = 'p1', now = BASE_TIME + STEP * 40): RoomState {
  return expectOk(
    startDissolutionVote(state, { actorPlayerId, voteId: nextId('vote'), now }),
  );
}

/** 通过序列化得到独立副本，用于断言输入未被修改。 */
export function snapshot(state: RoomState): RoomState {
  return JSON.parse(JSON.stringify(state)) as RoomState;
}
