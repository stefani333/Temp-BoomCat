import { fail, succeed, unchanged, type RoomError, type RoomTransitionResult } from './errors';
import {
  cloneRoomState,
  findPlayer,
  isFiniteTime,
  isNicknameLengthValid,
  isNonEmptyString,
  isRoomCodeValid,
  pickFreeSeat,
  shouldDisqualifyWinner,
  syncWaitingEmptySince,
} from './internal';
import { abandonGame, dissolveRoom, transferHost } from './state-ops';
import type { PlayerCount, RoomEvent, RoomState } from './types';
import { MAX_PLAYERS, MIN_PLAYERS } from './types';
import { startDissolutionVote } from './vote';

export interface CreateRoomInput {
  roomId: string;
  roomCode: string;
  hostPlayerId: string;
  hostNickname: string;
  /** 允许传入非法值，由领域层拒绝并返回结构化错误。 */
  targetPlayerCount: number;
  now: number;
  /** 房主当前连接引用，由服务端提供；缺省表示创建时房主不在线。 */
  connectionId?: string;
  nicknameFilter?: import('./types').NicknameFilter;
}

export interface JoinRoomInput {
  playerId: string;
  nickname: string;
  connectionId: string;
  now: number;
  nicknameFilter?: import('./types').NicknameFilter;
}

export interface SetReadyInput {
  playerId: string;
  ready: boolean;
  now: number;
}

export interface LeaveRoomInput {
  playerId: string;
  now: number;
  /** 对局中主动退出会创建解散投票，需要服务端提供投票 ID。 */
  voteId?: string;
}

export interface RemovePlayerInput {
  actorPlayerId: string;
  targetPlayerId: string;
  now: number;
}

export interface ChangeTargetPlayerCountInput {
  actorPlayerId: string;
  targetPlayerCount: number;
  now: number;
}

export interface StartRematchInput {
  actorPlayerId: string;
  now: number;
}

/** 昵称校验：长度 + 可选敏感词过滤接口。领域包不内置词库，由服务端注入实现。 */
export function validateNickname(
  nickname: unknown,
  filter?: import('./types').NicknameFilter,
): RoomError | null {
  if (!isNonEmptyString(nickname)) {
    return { code: 'INVALID_NICKNAME', detail: '昵称不能为空' };
  }
  if (!isNicknameLengthValid(nickname)) {
    return { code: 'INVALID_NICKNAME', detail: '昵称长度必须为 1 至 24 个字符' };
  }
  if (filter && !filter.isAllowed(nickname)) {
    return { code: 'NICKNAME_REJECTED', detail: '昵称未通过敏感词校验' };
  }
  return null;
}

function validateTargetCount(value: unknown): value is PlayerCount {
  return (
    typeof value === 'number'
    && Number.isInteger(value)
    && value >= MIN_PLAYERS
    && value <= MAX_PLAYERS
  );
}

/** 创建房间：状态为 waiting，房主占用座位 1，joinSequence 为 1，房间版本为 0。 */
export function createRoom(input: CreateRoomInput): RoomTransitionResult {
  if (!isNonEmptyString(input.roomId)) return fail('INVALID_INPUT', 'roomId 必须是非空字符串');
  if (!isRoomCodeValid(input.roomCode)) {
    return fail('INVALID_ROOM_CODE', '房间号必须是六位大写字母与数字，且不含 I、O、0、1');
  }
  if (!isNonEmptyString(input.hostPlayerId)) {
    return fail('INVALID_INPUT', 'hostPlayerId 必须是非空字符串');
  }
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  if (!validateTargetCount(input.targetPlayerCount)) {
    return fail('INVALID_TARGET_COUNT', '目标人数必须是 2 至 5 的整数');
  }
  const nicknameError = validateNickname(input.hostNickname, input.nicknameFilter);
  if (nicknameError) return { ok: false, error: nicknameError };
  if (input.connectionId !== undefined && !isNonEmptyString(input.connectionId)) {
    return fail('INVALID_INPUT', 'connectionId 必须是非空字符串');
  }

  const online = input.connectionId !== undefined;
  const state: RoomState = {
    roomId: input.roomId,
    roomCode: input.roomCode,
    status: 'waiting',
    ownerPlayerId: input.hostPlayerId,
    targetPlayerCount: input.targetPlayerCount,
    players: [
      {
        playerId: input.hostPlayerId,
        nickname: input.hostNickname,
        seat: 1,
        joinSequence: 1,
        isReady: false,
        connection: online ? 'online' : 'offline',
        connectionId: online ? (input.connectionId as string) : null,
        eliminated: false,
        isSpectator: false,
        joinedAt: input.now,
      },
    ],
    nextJoinSequence: 2,
    roomVersion: 0,
    createdAt: input.now,
    waitingStartedAt: input.now,
    waitingEmptySince: online ? null : input.now,
    currentGame: null,
    lastGame: null,
    vote: null,
    lastVote: null,
    finishedAt: null,
    dissolvedAt: null,
    closedAt: null,
  };
  return {
    ok: true,
    state,
    changed: true,
    events: [
      {
        type: 'room_created',
        roomId: state.roomId,
        ownerPlayerId: input.hostPlayerId,
        targetPlayerCount: input.targetPlayerCount,
      },
    ],
    effects: [],
  };
}

/** 加入房间：仅 waiting 且有空位；新玩家默认未准备，不改变已有玩家任何状态（P-18、P-19）。 */
export function joinRoom(state: RoomState, input: JoinRoomInput): RoomTransitionResult {
  if (!isNonEmptyString(input.playerId)) return fail('INVALID_INPUT', 'playerId 必须是非空字符串');
  if (!isNonEmptyString(input.connectionId)) {
    return fail('INVALID_INPUT', 'connectionId 必须是非空字符串');
  }
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  if (state.status === 'dissolved' || state.status === 'closed') {
    return fail('ROOM_CLOSED', '房间已解散或已关闭');
  }
  if (state.status !== 'waiting') return fail('ROOM_LOCKED', '当前房间状态不允许加入');
  if (findPlayer(state, input.playerId)) return fail('ALREADY_IN_ROOM', '玩家已在房间内');
  const nicknameError = validateNickname(input.nickname, input.nicknameFilter);
  if (nicknameError) return { ok: false, error: nicknameError };
  if (state.players.length >= MAX_PLAYERS || state.players.length >= state.targetPlayerCount) {
    return fail('ROOM_FULL', '房间人数已满');
  }
  const seat = pickFreeSeat(state);
  if (seat === null) return fail('ROOM_FULL', '没有可用座位');

  const draft = cloneRoomState(state);
  const joinSequence = draft.nextJoinSequence;
  draft.players.push({
    playerId: input.playerId,
    nickname: input.nickname,
    seat,
    joinSequence,
    isReady: false,
    connection: 'online',
    connectionId: input.connectionId,
    eliminated: false,
    isSpectator: false,
    joinedAt: input.now,
  });
  draft.nextJoinSequence = joinSequence + 1;
  syncWaitingEmptySince(draft, input.now);
  return succeed(draft, [
    {
      type: 'player_joined',
      playerId: input.playerId,
      seat,
      joinSequence,
      nickname: input.nickname,
    },
  ]);
}

/** 准备与取消准备：仅 waiting 状态，仅本人，且需要有效连接。 */
export function setReady(state: RoomState, input: SetReadyInput): RoomTransitionResult {
  if (typeof input.ready !== 'boolean') return fail('INVALID_INPUT', 'ready 必须是布尔值');
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  if (state.status !== 'waiting') return fail('ROOM_LOCKED', '当前房间状态不允许修改准备状态');
  const player = findPlayer(state, input.playerId);
  if (!player) return fail('NOT_IN_ROOM', '玩家不在房间内');
  if (player.connection !== 'online') return fail('PLAYER_OFFLINE', '玩家当前不在线');
  if (player.isReady === input.ready) return unchanged(state);

  const draft = cloneRoomState(state);
  const target = findPlayer(draft, input.playerId);
  if (!target) return fail('NOT_IN_ROOM', '玩家不在房间内');
  target.isReady = input.ready;
  return succeed(draft, [{ type: 'ready_changed', playerId: input.playerId, ready: input.ready }]);
}

/** 目标人数在创建后不可修改（3.4 第 1 条、T-04），该命令只用于明确拒绝客户端的改人数请求。 */
export function changeTargetPlayerCount(
  state: RoomState,
  input: ChangeTargetPlayerCountInput,
): RoomTransitionResult {
  if (!validateTargetCount(input.targetPlayerCount)) {
    return fail('INVALID_TARGET_COUNT', '目标人数必须是 2 至 5 的整数');
  }
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  const actor = findPlayer(state, input.actorPlayerId);
  if (!actor) return fail('NOT_IN_ROOM', '玩家不在房间内');
  if (state.ownerPlayerId !== input.actorPlayerId) return fail('NOT_HOST', '只有房主可以修改目标人数');
  return fail('TARGET_LOCKED', '目标人数在房间创建后不可修改');
}

/**
 * 主动离开。
 * - waiting / finished：立即释放座位；最后一人离开则房间解散；房主离开按 joinSequence 转移（P-01、P-15）。
 * - playing：仅自己一人时直接解散并记 abandoned；否则转为解散投票，座位保留到投票结束（T-09b）。
 * - voting：一律返回 VOTE_ACTIVE，不记录任何待执行离开意图（P-20）。
 */
export function leaveRoom(state: RoomState, input: LeaveRoomInput): RoomTransitionResult {
  if (!isNonEmptyString(input.playerId)) return fail('INVALID_INPUT', 'playerId 必须是非空字符串');
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  if (state.status === 'closed' || state.status === 'dissolved') {
    return fail('ROOM_CLOSED', '房间已解散或已关闭');
  }
  if (state.status === 'voting') return fail('VOTE_ACTIVE', '解散投票进行中，退出请求暂不执行');
  const player = findPlayer(state, input.playerId);
  if (!player) return fail('NOT_IN_ROOM', '玩家不在房间内');
  if (player.connection !== 'online') return fail('PLAYER_OFFLINE', '玩家当前不在线');

  if (state.status === 'playing') {
    if (state.players.length > 1) {
      if (!isNonEmptyString(input.voteId)) {
        return fail('INVALID_INPUT', '对局中退出需要提供 voteId');
      }
      // 对局中退出的领域表现就是发起解散投票：座位保留、本人默认赞成。
      return startDissolutionVote(state, {
        actorPlayerId: input.playerId,
        voteId: input.voteId,
        now: input.now,
      });
    }
    const draft = cloneRoomState(state);
    draft.players = draft.players.filter((item) => item.playerId !== input.playerId);
    const events: RoomEvent[] = [
      { type: 'player_left', playerId: player.playerId, seat: player.seat },
    ];
    const effects: import('./types').RoomEffect[] = [];
    disqualifyWinnerOnLeave(draft, player.playerId, events);
    abandonGame(draft, events, effects, 'last_player_left', input.now);
    draft.ownerPlayerId = draft.players.length > 0 ? draft.ownerPlayerId : null;
    dissolveRoom(draft, events, 'last_player_left', input.now);
    return succeed(draft, events, effects);
  }

  const draft = cloneRoomState(state);
  draft.players = draft.players.filter((item) => item.playerId !== input.playerId);
  const events: RoomEvent[] = [
    { type: 'player_left', playerId: player.playerId, seat: player.seat },
  ];
  disqualifyWinnerOnLeave(draft, player.playerId, events);
  if (state.ownerPlayerId === player.playerId) {
    if (draft.players.length > 0) {
      transferHost(draft, events, 'host_left', player.playerId);
    } else {
      draft.ownerPlayerId = null;
    }
  }
  if (draft.players.length === 0) {
    dissolveRoom(draft, events, 'last_player_left', input.now);
  } else {
    syncWaitingEmptySince(draft, input.now);
  }
  return succeed(draft, events);
}

function disqualifyWinnerOnLeave(
  state: RoomState,
  playerId: string,
  events: RoomEvent[],
): void {
  if (!shouldDisqualifyWinner(state)) return;
  if (state.lastGame?.winnerPlayerId !== playerId) return;
  state.lastGame.winnerDisqualified = true;
  events.push({
    type: 'winner_disqualified',
    gameId: state.lastGame.gameId,
    winnerPlayerId: playerId,
    reason: 'left',
  });
}

/**
 * 房主移除「本轮 waiting 开始后加入、断线且未准备」的新玩家（P-19、T-22）。
 * 在线未准备、已准备、跨局保留玩家与房主本人均不可移除。
 */
export function removePlayer(state: RoomState, input: RemovePlayerInput): RoomTransitionResult {
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  if (state.status !== 'waiting') return fail('ROOM_LOCKED', '只有等待中的房间允许移除玩家');
  const actor = findPlayer(state, input.actorPlayerId);
  if (!actor) return fail('NOT_IN_ROOM', '玩家不在房间内');
  if (actor.connection !== 'online') return fail('PLAYER_OFFLINE', '玩家当前不在线');
  if (state.ownerPlayerId !== input.actorPlayerId) return fail('NOT_HOST', '只有房主可以移除玩家');
  const target = findPlayer(state, input.targetPlayerId);
  if (!target) return fail('NOT_IN_ROOM', '目标玩家不在房间内');
  if (target.playerId === input.actorPlayerId) {
    return fail('TARGET_NOT_REMOVABLE', '房主不能移除自己');
  }
  if (target.connection !== 'offline') {
    return fail('TARGET_NOT_REMOVABLE', '不能移除在线玩家');
  }
  if (target.isReady) return fail('TARGET_NOT_REMOVABLE', '不能移除已准备玩家');
  if (state.waitingStartedAt === null || target.joinedAt < state.waitingStartedAt) {
    return fail('TARGET_NOT_REMOVABLE', '只能移除本轮等待开始后加入的新玩家');
  }

  const draft = cloneRoomState(state);
  draft.players = draft.players.filter((item) => item.playerId !== target.playerId);
  syncWaitingEmptySince(draft, input.now);
  return succeed(
    draft,
    [
      {
        type: 'player_removed',
        playerId: target.playerId,
        seat: target.seat,
        removedByPlayerId: input.actorPlayerId,
      },
    ],
    [{ type: 'notify_player_removed', playerId: target.playerId }],
  );
}

/**
 * 正常结束一局后回到 waiting（T-21）。
 * 保留座位与 joinSequence，重置准备与淘汰/观战标记，不改变已有玩家顺序。
 */
export function startRematch(state: RoomState, input: StartRematchInput): RoomTransitionResult {
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  if (state.status === 'waiting' && state.lastGame) return unchanged(state);
  if (state.status === 'dissolved' || state.status === 'closed') {
    return fail('ROOM_CLOSED', '房间已解散或已关闭');
  }
  if (state.status !== 'finished') return fail('ROOM_LOCKED', '当前房间状态不允许再来一局');
  const actor = findPlayer(state, input.actorPlayerId);
  if (!actor) return fail('NOT_IN_ROOM', '玩家不在房间内');
  if (actor.connection !== 'online') return fail('PLAYER_OFFLINE', '玩家当前不在线');
  if (state.ownerPlayerId !== input.actorPlayerId) return fail('NOT_HOST', '只有房主可以发起再来一局');
  if (state.players.length < MIN_PLAYERS) return fail('PLAYER_COUNT_TOO_LOW', '至少需要 2 名在座玩家');

  const draft = cloneRoomState(state);
  draft.status = 'waiting';
  draft.finishedAt = null;
  draft.waitingStartedAt = input.now;
  for (const player of draft.players) {
    player.isReady = false;
    player.eliminated = false;
    player.isSpectator = false;
  }
  syncWaitingEmptySince(draft, input.now);
  return succeed(draft, [{ type: 'room_waiting', waitingStartedAt: input.now }]);
}
