import type { RoomPlayer, RoomState } from './types';
import { NICKNAME_MAX_LENGTH, NICKNAME_MIN_LENGTH, ROOM_CODE_LENGTH } from './types';

/**
 * 深拷贝房间状态。
 * 房间状态只包含纯数据（字符串、数字、布尔、数组与普通对象），逐层复制即可与输入完全解耦，
 * 不使用 structuredClone 或 JSON，避免引入宿主 API 与序列化差异。
 */
export function cloneRoomState(state: RoomState): RoomState {
  return {
    roomId: state.roomId,
    roomCode: state.roomCode,
    status: state.status,
    ownerPlayerId: state.ownerPlayerId,
    targetPlayerCount: state.targetPlayerCount,
    players: state.players.map(clonePlayer),
    nextJoinSequence: state.nextJoinSequence,
    roomVersion: state.roomVersion,
    createdAt: state.createdAt,
    waitingStartedAt: state.waitingStartedAt,
    waitingEmptySince: state.waitingEmptySince,
    currentGame: state.currentGame ? { ...state.currentGame } : null,
    lastGame: state.lastGame ? { ...state.lastGame } : null,
    vote: state.vote
      ? {
          ...state.vote,
          eligiblePlayerIds: [...state.vote.eligiblePlayerIds],
          ballots: state.vote.ballots.map((ballot) => ({ ...ballot })),
        }
      : null,
    lastVote: state.lastVote
      ? {
          ...state.lastVote,
          ballots: state.lastVote.ballots.map((ballot) => ({ ...ballot })),
        }
      : null,
    finishedAt: state.finishedAt,
    dissolvedAt: state.dissolvedAt,
    closedAt: state.closedAt,
  };
}

function clonePlayer(player: RoomPlayer): RoomPlayer {
  return { ...player };
}

export function isFiniteTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 0;
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** 按字符数（码点）计算昵称长度，避免多字节字符被重复计数。 */
export function nicknameLength(nickname: string): number {
  return Array.from(nickname).length;
}

export function isNicknameLengthValid(nickname: string): boolean {
  const length = nicknameLength(nickname);
  return length >= NICKNAME_MIN_LENGTH && length <= NICKNAME_MAX_LENGTH;
}

/**
 * 房间号格式校验：六位大写字母与数字，排除 I、O、0、1（D-14、P-06）。
 * 只校验格式，不负责生成与唯一性检查。
 */
export function isRoomCodeValid(code: unknown): code is string {
  if (typeof code !== 'string') return false;
  if (code.length !== ROOM_CODE_LENGTH) return false;
  return /^[A-HJ-NP-Z2-9]{6}$/.test(code);
}

export function findPlayer(state: RoomState, playerId: string): RoomPlayer | undefined {
  return state.players.find((player) => player.playerId === playerId);
}

/** 在座玩家按座位升序返回。 */
export function getSeatedPlayers(state: RoomState): RoomPlayer[] {
  return [...state.players].sort((left, right) => left.seat - right.seat);
}

export function getOnlinePlayers(state: RoomState): RoomPlayer[] {
  return getSeatedPlayers(state).filter((player) => player.connection === 'online');
}

/** 按 joinSequence 升序返回在座玩家，用于房主转移与先手候选。 */
export function getPlayersByJoinSequence(state: RoomState): RoomPlayer[] {
  return [...state.players].sort((left, right) => left.joinSequence - right.joinSequence);
}

export function pickNextOwner(state: RoomState, excludePlayerId: string): RoomPlayer | null {
  const candidates = getPlayersByJoinSequence(state).filter(
    (player) => player.playerId !== excludePlayerId,
  );
  return candidates[0] ?? null;
}

/** 座位取最小空位（1 至 5）。 */
export function pickFreeSeat(state: RoomState): number | null {
  const used = new Set(state.players.map((player) => player.seat));
  for (let seat = 1; seat <= 5; seat += 1) {
    if (!used.has(seat)) return seat;
  }
  return null;
}

/**
 * 同步等待房间的「无在线连接起点」。
 * 仅在 waiting 状态维护；其余状态一律置空，避免把等待房间回收条件带到进行中的房间。
 */
export function syncWaitingEmptySince(state: RoomState, now: number): void {
  if (state.status !== 'waiting') {
    state.waitingEmptySince = null;
    return;
  }
  const onlineCount = state.players.filter((player) => player.connection === 'online').length;
  if (onlineCount > 0) {
    state.waitingEmptySince = null;
    return;
  }
  if (state.waitingEmptySince === null) {
    state.waitingEmptySince = now;
  }
}

/**
 * 分发列表中的玩家是否已失去下一局先手候选资格。
 * 只在房间处于 finished，或回到 waiting 且存在上一局结果时更新，遵循 T-07 的边界。
 */
export function shouldDisqualifyWinner(state: RoomState): boolean {
  if (!state.lastGame || state.lastGame.winnerDisqualified) return false;
  return state.status === 'finished' || state.status === 'waiting';
}
