import { fail, succeed, unchanged, type RoomTransitionResult } from './errors';
import {
  cloneRoomState,
  findPlayer,
  getPlayersByJoinSequence,
  getSeatedPlayers,
  isFiniteTime,
  isNonEmptyString,
} from './internal';
import type {
  GameEndReason,
  GameStartPlan,
  PlayerCount,
  RoomEvent,
  RoomState,
} from './types';
import { MAX_PLAYERS, MIN_PLAYERS } from './types';

export interface CreateGameStartPlanInput {
  actorPlayerId: string;
  now: number;
}

export interface ConfirmGameStartedInput {
  plan: GameStartPlan;
  gameId: string;
  now: number;
}

export interface FinishGameInput {
  gameId: string;
  winnerPlayerId: string;
  now: number;
}

export interface MarkPlayerEliminatedInput {
  playerId: string;
  gameId: string;
  now: number;
}

export interface GamePlanSuccess {
  ok: true;
  plan: GameStartPlan;
}

export type GamePlanResult = GamePlanSuccess | Extract<RoomTransitionResult, { ok: false }>;

/** 下一局的游戏编号：首局为 1，之后在上一局编号上递增。 */
export function getNextGameNo(state: RoomState): number {
  return (state.lastGame?.gameNo ?? 0) + 1;
}

/**
 * 下一局起始玩家候选（D-01、P-15、P-17、3.4 第 9 条）。
 * - 首局：房主。
 * - 后续局：上一局胜者未失去资格、仍在座且在线时由胜者先手；
 *   否则从当前在座且在线的玩家中取 joinSequence 最小者。
 * 返回 null 表示没有符合条件的候选。
 */
export function selectStartPlayer(state: RoomState): string | null {
  if (getNextGameNo(state) === 1) {
    const owner = state.ownerPlayerId ? findPlayer(state, state.ownerPlayerId) : undefined;
    if (!owner || owner.connection !== 'online') return null;
    return owner.playerId;
  }
  const lastGame = state.lastGame;
  if (lastGame?.winnerPlayerId && !lastGame.winnerDisqualified) {
    const winner = findPlayer(state, lastGame.winnerPlayerId);
    if (winner && winner.connection === 'online') return winner.playerId;
  }
  const candidates = getPlayersByJoinSequence(state).filter(
    (player) => player.connection === 'online',
  );
  return candidates[0]?.playerId ?? null;
}

function validatePlanShape(plan: GameStartPlan): string | null {
  if (!plan || typeof plan !== 'object') return 'plan 必须是对象';
  if (!isNonEmptyString(plan.roomId)) return 'plan.roomId 必须是非空字符串';
  if (!Number.isInteger(plan.roomVersion) || plan.roomVersion < 0) return 'plan.roomVersion 非法';
  if (!Number.isInteger(plan.gameNo) || plan.gameNo < 1) return 'plan.gameNo 非法';
  if (
    typeof plan.targetPlayerCount !== 'number'
    || !Number.isInteger(plan.targetPlayerCount)
    || plan.targetPlayerCount < MIN_PLAYERS
    || plan.targetPlayerCount > MAX_PLAYERS
  ) {
    return 'plan.targetPlayerCount 非法';
  }
  if (!isNonEmptyString(plan.startPlayerId)) return 'plan.startPlayerId 必须是非空字符串';
  if (!Array.isArray(plan.playerOrder) || plan.playerOrder.length === 0) {
    return 'plan.playerOrder 必须是非空数组';
  }
  const seen = new Set<string>();
  for (const playerId of plan.playerOrder) {
    if (!isNonEmptyString(playerId)) return 'plan.playerOrder 含非法玩家 ID';
    if (seen.has(playerId)) return 'plan.playerOrder 含重复玩家 ID';
    seen.add(playerId);
  }
  return null;
}

/**
 * 生成开局计划（T-04 前半段）。
 * 只做纯领域校验与计划生成，不生成随机种子、不创建对局、不写数据库。
 * 服务端拿到计划后用密码学随机源生成 seed，调用 game-core 建房并落库，再调用 confirmGameStarted。
 */
export function createGameStartPlan(
  state: RoomState,
  input: CreateGameStartPlanInput,
): GamePlanResult {
  if (!isNonEmptyString(input.actorPlayerId)) {
    return fail('INVALID_INPUT', 'actorPlayerId 必须是非空字符串');
  }
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  if (state.status === 'dissolved' || state.status === 'closed') {
    return fail('ROOM_CLOSED', '房间已解散或已关闭');
  }
  if (state.status !== 'waiting') return fail('ROOM_LOCKED', '只有等待中的房间可以开局');
  const actor = findPlayer(state, input.actorPlayerId);
  if (!actor) return fail('NOT_IN_ROOM', '玩家不在房间内');
  if (actor.connection !== 'online') return fail('PLAYER_OFFLINE', '玩家当前不在线');
  if (state.ownerPlayerId !== input.actorPlayerId) return fail('NOT_HOST', '只有房主可以开局');
  if (state.currentGame) return fail('GAME_IN_PROGRESS', '已有进行中的对局');
  if (state.vote) return fail('VOTE_ACTIVE', '解散投票进行中不允许开局');
  if (state.players.length !== state.targetPlayerCount) {
    return fail('COUNT_MISMATCH', '在座人数与目标人数不一致');
  }
  if (state.players.some((player) => !player.isReady)) {
    return fail('NOT_READY', '仍有玩家未准备');
  }
  const startPlayerId = selectStartPlayer(state);
  if (!startPlayerId) return fail('PLAYER_COUNT_TOO_LOW', '没有符合条件的起始玩家');

  const plan: GameStartPlan = {
    roomId: state.roomId,
    roomVersion: state.roomVersion,
    gameNo: getNextGameNo(state),
    targetPlayerCount: state.targetPlayerCount as PlayerCount,
    startPlayerId,
    playerOrder: getSeatedPlayers(state).map((player) => player.playerId),
  };
  return { ok: true, plan };
}

/**
 * 服务端完成对局创建与持久化后确认开局（T-04 后半段）。
 * 计划中的房间版本必须与当前一致，避免使用过期计划覆盖房间状态。
 */
export function confirmGameStarted(
  state: RoomState,
  input: ConfirmGameStartedInput,
): RoomTransitionResult {
  const planError = validatePlanShape(input.plan);
  if (planError) return fail('INVALID_INPUT', planError);
  if (!isNonEmptyString(input.gameId)) return fail('INVALID_INPUT', 'gameId 必须是非空字符串');
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  if (state.status === 'dissolved' || state.status === 'closed') {
    return fail('ROOM_CLOSED', '房间已解散或已关闭');
  }
  if (state.status !== 'waiting') return fail('ROOM_LOCKED', '只有等待中的房间可以确认开局');
  if (input.plan.roomId !== state.roomId) return fail('STALE_PLAN', '计划与当前房间不匹配');
  if (input.plan.roomVersion !== state.roomVersion) {
    return fail('STALE_PLAN', '房间状态已变化，需要重新生成开局计划');
  }
  if (input.plan.gameNo !== getNextGameNo(state)) {
    return fail('STALE_PLAN', '对局编号已变化，需要重新生成开局计划');
  }
  if (input.plan.targetPlayerCount !== state.targetPlayerCount) {
    return fail('STALE_PLAN', '目标人数与当前房间不一致');
  }
  const seated = getSeatedPlayers(state).map((player) => player.playerId);
  if (
    seated.length !== input.plan.playerOrder.length
    || seated.some((playerId, index) => playerId !== input.plan.playerOrder[index])
  ) {
    return fail('STALE_PLAN', '玩家席位已变化，需要重新生成开局计划');
  }
  if (!input.plan.playerOrder.includes(input.plan.startPlayerId)) {
    return fail('STALE_PLAN', '起始玩家不在本局席位中');
  }

  const draft = cloneRoomState(state);
  draft.status = 'playing';
  draft.currentGame = {
    gameId: input.gameId,
    gameNo: input.plan.gameNo,
    startPlayerId: input.plan.startPlayerId,
    startedAt: input.now,
  };
  draft.waitingEmptySince = null;
  const events: RoomEvent[] = [
    {
      type: 'game_started',
      gameId: input.gameId,
      gameNo: input.plan.gameNo,
      startPlayerId: input.plan.startPlayerId,
    },
  ];
  return succeed(draft, events);
}

/** 标记玩家被淘汰（T-16）：保留座位并成为观战者，房间层不重复判定规则。 */
export function markPlayerEliminated(
  state: RoomState,
  input: MarkPlayerEliminatedInput,
): RoomTransitionResult {
  if (!isNonEmptyString(input.playerId)) return fail('INVALID_INPUT', 'playerId 必须是非空字符串');
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  if (state.status !== 'playing') return fail('ROOM_LOCKED', '只有对局中可以标记淘汰');
  if (!state.currentGame || state.currentGame.gameId !== input.gameId) {
    return fail('GAME_MISMATCH', '对局编号不匹配');
  }
  const player = findPlayer(state, input.playerId);
  if (!player) return fail('NOT_IN_ROOM', '玩家不在房间内');
  if (player.eliminated) return unchanged(state);

  const draft = cloneRoomState(state);
  const target = findPlayer(draft, input.playerId);
  if (!target) return fail('NOT_IN_ROOM', '玩家不在房间内');
  target.eliminated = true;
  target.isSpectator = true;
  return succeed(draft, [{ type: 'player_eliminated', playerId: input.playerId }]);
}

/**
 * 正常结束一局（T-06）。
 * 只记录胜利者与结果摘要、清理当前对局关联并声明需要清空快照；
 * 若胜利者当前断线，标记其失去下一局先手候选资格。
 * 房间回到 finished，等待房主发起再来一局或由服务端按保留期关闭。
 */
export function finishGame(state: RoomState, input: FinishGameInput): RoomTransitionResult {
  if (!isNonEmptyString(input.gameId)) return fail('INVALID_INPUT', 'gameId 必须是非空字符串');
  if (!isNonEmptyString(input.winnerPlayerId)) {
    return fail('INVALID_INPUT', 'winnerPlayerId 必须是非空字符串');
  }
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  if (state.status !== 'playing' || !state.currentGame) {
    return fail('ROOM_LOCKED', '当前没有进行中的对局');
  }
  if (state.currentGame.gameId !== input.gameId) return fail('GAME_MISMATCH', '对局编号不匹配');
  const winner = findPlayer(state, input.winnerPlayerId);
  if (!winner) return fail('INVALID_WINNER', '胜利者不在房间内');
  if (winner.eliminated) return fail('INVALID_WINNER', '已被淘汰的玩家不能成为胜利者');
  if (input.now < state.currentGame.startedAt) {
    return fail('INVALID_INPUT', '结束时间不能早于开局时间');
  }

  const draft = cloneRoomState(state);
  const game = state.currentGame;
  const winnerDisqualified = winner.connection !== 'online';
  draft.lastGame = {
    gameId: game.gameId,
    gameNo: game.gameNo,
    outcome: 'finished',
    reason: 'normal_win',
    winnerPlayerId: winner.playerId,
    winnerDisqualified,
    endedAt: input.now,
  };
  draft.currentGame = null;
  draft.status = 'finished';
  draft.finishedAt = input.now;
  draft.waitingEmptySince = null;
  const events: RoomEvent[] = [
    {
      type: 'game_finished',
      gameId: game.gameId,
      gameNo: game.gameNo,
      winnerPlayerId: winner.playerId,
      winnerDisqualified,
    },
  ];
  return succeed(draft, events, [
    { type: 'clear_game_snapshot', gameId: game.gameId, gameNo: game.gameNo },
  ]);
}

/** 供服务端与文档使用的结束原因常量，避免在服务端硬编码字符串。 */
export const NORMAL_GAME_END_REASONS: readonly GameEndReason[] = ['normal_win'];
