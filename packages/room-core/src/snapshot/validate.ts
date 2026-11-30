import { isRoomCodeValid, nicknameLength } from '../internal';
import type {
  ConnectionState,
  DissolutionVote,
  GameReference,
  GameResultSummary,
  PlayerCount,
  RoomPlayer,
  RoomState,
  RoomStatus,
  VoteBallot,
  VoteChoice,
  VoteResult,
} from '../types';
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  NICKNAME_MAX_LENGTH,
  NICKNAME_MIN_LENGTH,
  VOTE_DURATION_MS,
} from '../types';
import type { RoomSnapshotError, RoomSnapshotErrorCode } from './types';

export type ValidateRoomSuccess = { ok: true; value: RoomState };
export type ValidateRoomFailure = { ok: false; error: RoomSnapshotError };
export type ValidateRoomResult = ValidateRoomSuccess | ValidateRoomFailure;

const ROOM_STATUSES: readonly RoomStatus[] = [
  'waiting',
  'playing',
  'voting',
  'finished',
  'dissolved',
  'closed',
];
const CONNECTION_STATES: readonly ConnectionState[] = ['online', 'offline'];
const VOTE_CHOICES: readonly VoteChoice[] = ['approve', 'reject'];
const VOTE_RESULT_STATUSES: readonly VoteResult['status'][] = ['approved', 'rejected', 'expired'];
const GAME_OUTCOMES: readonly GameResultSummary['outcome'][] = ['finished', 'abandoned'];
const GAME_REASONS: readonly GameResultSummary['reason'][] = [
  'normal_win',
  'last_player_left',
  'dissolution_vote_passed',
];

const STATE_KEYS = [
  'roomId',
  'roomCode',
  'status',
  'ownerPlayerId',
  'targetPlayerCount',
  'players',
  'nextJoinSequence',
  'roomVersion',
  'createdAt',
  'waitingStartedAt',
  'waitingEmptySince',
  'currentGame',
  'lastGame',
  'vote',
  'lastVote',
  'finishedAt',
  'dissolvedAt',
  'closedAt',
] as const;

const PLAYER_KEYS = [
  'playerId',
  'nickname',
  'seat',
  'joinSequence',
  'isReady',
  'connection',
  'connectionId',
  'eliminated',
  'isSpectator',
  'joinedAt',
] as const;

const GAME_REF_KEYS = ['gameId', 'gameNo', 'startPlayerId', 'startedAt'] as const;
const GAME_RESULT_KEYS = [
  'gameId',
  'gameNo',
  'outcome',
  'reason',
  'winnerPlayerId',
  'winnerDisqualified',
  'endedAt',
] as const;
const VOTE_KEYS = [
  'voteId',
  'initiatorPlayerId',
  'startedAt',
  'deadlineAt',
  'resumeStatus',
  'eligiblePlayerIds',
  'ballots',
] as const;
const VOTE_RESULT_KEYS = [
  'voteId',
  'status',
  'initiatorPlayerId',
  'startedAt',
  'deadlineAt',
  'endedAt',
  'resumeStatus',
  'ballots',
] as const;
const BALLOT_KEYS = ['playerId', 'choice', 'votedAt', 'implicit'] as const;

function bad(code: RoomSnapshotErrorCode, path: string, detail: string): ValidateRoomFailure {
  return { ok: false, error: { code, path, detail } };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function findUnknownKey(
  value: Record<string, unknown>,
  allowed: readonly string[],
): string | null {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) return key;
  }
  return null;
}

function isInteger(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isNullableInteger(value: unknown, min = 0): value is number | null {
  return value === null || isInteger(value, min);
}

function isNonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function validatePlayer(raw: unknown, path: string): { ok: true; value: RoomPlayer } | ValidateRoomFailure {
  if (!isPlainObject(raw)) return bad('invalid_type', path, '玩家必须是对象');
  const unknown = findUnknownKey(raw, PLAYER_KEYS);
  if (unknown) return bad('unknown_field', `${path}.${unknown}`, '未知字段');
  for (const key of PLAYER_KEYS) {
    if (!(key in raw)) return bad('missing_field', `${path}.${key}`, '缺少必填字段');
  }
  if (!isNonEmpty(raw.playerId)) return bad('invalid_type', `${path}.playerId`, '必须是非空字符串');
  if (typeof raw.nickname !== 'string') return bad('invalid_type', `${path}.nickname`, '必须是字符串');
  const nicknameLengthValue = nicknameLength(raw.nickname);
  if (nicknameLengthValue < NICKNAME_MIN_LENGTH || nicknameLengthValue > NICKNAME_MAX_LENGTH) {
    return bad('invalid_enum', `${path}.nickname`, '昵称长度必须为 1 至 24 个字符');
  }
  if (!isInteger(raw.seat, 1, MAX_PLAYERS)) {
    return bad('invalid_type', `${path}.seat`, '座位必须是 1 至 5 的整数');
  }
  if (!isInteger(raw.joinSequence, 1)) {
    return bad('invalid_type', `${path}.joinSequence`, 'joinSequence 必须是从 1 开始的整数');
  }
  if (typeof raw.isReady !== 'boolean') {
    return bad('invalid_type', `${path}.isReady`, '必须是布尔值');
  }
  if (!CONNECTION_STATES.includes(raw.connection as ConnectionState)) {
    return bad('invalid_enum', `${path}.connection`, '连接状态非法');
  }
  if (raw.connectionId !== null && !isNonEmpty(raw.connectionId)) {
    return bad('invalid_type', `${path}.connectionId`, '必须是非空字符串或 null');
  }
  if (raw.connection === 'online' && raw.connectionId === null) {
    return bad(
      'state_contradiction',
      `${path}.connectionId`,
      '在线玩家必须有连接引用',
    );
  }
  if (raw.connection === 'offline' && raw.connectionId !== null) {
    return bad(
      'state_contradiction',
      `${path}.connectionId`,
      '离线玩家不得保留连接引用',
    );
  }
  if (typeof raw.eliminated !== 'boolean') {
    return bad('invalid_type', `${path}.eliminated`, '必须是布尔值');
  }
  if (typeof raw.isSpectator !== 'boolean') {
    return bad('invalid_type', `${path}.isSpectator`, '必须是布尔值');
  }
  if (raw.eliminated !== raw.isSpectator) {
    return bad('state_contradiction', `${path}.isSpectator`, '观战标记必须与淘汰标记一致');
  }
  if (!isInteger(raw.joinedAt)) return bad('invalid_time', `${path}.joinedAt`, '必须是毫秒时间戳');

  return {
    ok: true,
    value: {
      playerId: raw.playerId,
      nickname: raw.nickname,
      seat: raw.seat,
      joinSequence: raw.joinSequence,
      isReady: raw.isReady,
      connection: raw.connection as ConnectionState,
      connectionId: raw.connectionId as string | null,
      eliminated: raw.eliminated,
      isSpectator: raw.isSpectator,
      joinedAt: raw.joinedAt,
    },
  };
}

function validateGameReference(
  raw: unknown,
  path: string,
): { ok: true; value: GameReference } | ValidateRoomFailure {
  if (!isPlainObject(raw)) return bad('invalid_type', path, '必须是对象');
  const unknown = findUnknownKey(raw, GAME_REF_KEYS);
  if (unknown) return bad('unknown_field', `${path}.${unknown}`, '未知字段');
  for (const key of GAME_REF_KEYS) {
    if (!(key in raw)) return bad('missing_field', `${path}.${key}`, '缺少必填字段');
  }
  if (!isNonEmpty(raw.gameId)) return bad('invalid_type', `${path}.gameId`, '必须是非空字符串');
  if (!isInteger(raw.gameNo, 1)) return bad('invalid_type', `${path}.gameNo`, '必须是从 1 开始的整数');
  if (!isNonEmpty(raw.startPlayerId)) {
    return bad('invalid_type', `${path}.startPlayerId`, '必须是非空字符串');
  }
  if (!isInteger(raw.startedAt)) return bad('invalid_time', `${path}.startedAt`, '必须是毫秒时间戳');
  return {
    ok: true,
    value: {
      gameId: raw.gameId,
      gameNo: raw.gameNo,
      startPlayerId: raw.startPlayerId,
      startedAt: raw.startedAt,
    },
  };
}

function validateGameResult(
  raw: unknown,
  path: string,
  createdAt: number,
): { ok: true; value: GameResultSummary } | ValidateRoomFailure {
  if (!isPlainObject(raw)) return bad('invalid_type', path, '必须是对象');
  const unknown = findUnknownKey(raw, GAME_RESULT_KEYS);
  if (unknown) return bad('unknown_field', `${path}.${unknown}`, '未知字段');
  for (const key of GAME_RESULT_KEYS) {
    if (!(key in raw)) return bad('missing_field', `${path}.${key}`, '缺少必填字段');
  }
  if (!isNonEmpty(raw.gameId)) return bad('invalid_type', `${path}.gameId`, '必须是非空字符串');
  if (!isInteger(raw.gameNo, 1)) return bad('invalid_type', `${path}.gameNo`, '必须是从 1 开始的整数');
  if (!GAME_OUTCOMES.includes(raw.outcome as GameResultSummary['outcome'])) {
    return bad('invalid_enum', `${path}.outcome`, '对局结束方式非法');
  }
  if (!GAME_REASONS.includes(raw.reason as GameResultSummary['reason'])) {
    return bad('invalid_enum', `${path}.reason`, '对局结束原因非法');
  }
  if (raw.winnerPlayerId !== null && !isNonEmpty(raw.winnerPlayerId)) {
    return bad('invalid_type', `${path}.winnerPlayerId`, '必须是非空字符串或 null');
  }
  if (typeof raw.winnerDisqualified !== 'boolean') {
    return bad('invalid_type', `${path}.winnerDisqualified`, '必须是布尔值');
  }
  if (!isInteger(raw.endedAt, createdAt)) {
    return bad('invalid_time', `${path}.endedAt`, '必须是毫秒时间戳');
  }
  if (raw.outcome === 'finished') {
    if (raw.reason !== 'normal_win') {
      return bad('invalid_enum', `${path}.reason`, '正常结束的原因必须是 normal_win');
    }
    if (raw.winnerPlayerId === null) {
      return bad('state_contradiction', `${path}.winnerPlayerId`, '正常结束必须有胜利者');
    }
  } else {
    if (raw.reason === 'normal_win') {
      return bad('invalid_enum', `${path}.reason`, '废弃对局不得记为正常胜利');
    }
    if (raw.winnerPlayerId !== null) {
      return bad('state_contradiction', `${path}.winnerPlayerId`, '废弃对局不得记录胜利者');
    }
    if (raw.winnerDisqualified) {
      return bad(
        'state_contradiction',
        `${path}.winnerDisqualified`,
        '废弃对局不存在失去资格的胜者',
      );
    }
  }
  return {
    ok: true,
    value: {
      gameId: raw.gameId,
      gameNo: raw.gameNo,
      outcome: raw.outcome as GameResultSummary['outcome'],
      reason: raw.reason as GameResultSummary['reason'],
      winnerPlayerId: raw.winnerPlayerId as string | null,
      winnerDisqualified: raw.winnerDisqualified,
      endedAt: raw.endedAt,
    },
  };
}

function validateBallot(raw: unknown, path: string): { ok: true; value: VoteBallot } | ValidateRoomFailure {
  if (!isPlainObject(raw)) return bad('invalid_type', path, '投票记录必须是对象');
  const unknown = findUnknownKey(raw, BALLOT_KEYS);
  if (unknown) return bad('unknown_field', `${path}.${unknown}`, '未知字段');
  for (const key of BALLOT_KEYS) {
    if (!(key in raw)) return bad('missing_field', `${path}.${key}`, '缺少必填字段');
  }
  if (!isNonEmpty(raw.playerId)) return bad('invalid_type', `${path}.playerId`, '必须是非空字符串');
  if (!VOTE_CHOICES.includes(raw.choice as VoteChoice)) {
    return bad('invalid_enum', `${path}.choice`, '票型必须是 approve 或 reject');
  }
  if (!isInteger(raw.votedAt)) return bad('invalid_time', `${path}.votedAt`, '必须是毫秒时间戳');
  if (typeof raw.implicit !== 'boolean') {
    return bad('invalid_type', `${path}.implicit`, '必须是布尔值');
  }
  return {
    ok: true,
    value: {
      playerId: raw.playerId,
      choice: raw.choice as VoteChoice,
      votedAt: raw.votedAt,
      implicit: raw.implicit,
    },
  };
}

function validateBallots(
  raw: unknown,
  path: string,
  startedAt: number,
  endedAt: number | null,
): { ok: true; value: VoteBallot[] } | ValidateRoomFailure {
  if (!Array.isArray(raw)) return bad('invalid_type', path, '必须是数组');
  const ballots: VoteBallot[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < raw.length; index += 1) {
    const result = validateBallot(raw[index], `${path}[${index}]`);
    if (!result.ok) return result;
    const ballot = result.value;
    if (seen.has(ballot.playerId)) {
      return bad('invalid_vote', `${path}[${index}].playerId`, '同一玩家不能重复投票');
    }
    if (ballot.votedAt < startedAt) {
      return bad('invalid_vote', `${path}[${index}].votedAt`, '投票时间不能早于投票开始时间');
    }
    if (endedAt !== null && ballot.votedAt > endedAt) {
      return bad('invalid_vote', `${path}[${index}].votedAt`, '投票时间不能晚于投票结束时间');
    }
    seen.add(ballot.playerId);
    ballots.push(ballot);
  }
  return { ok: true, value: ballots };
}

function validateVote(raw: unknown, path: string): { ok: true; value: DissolutionVote } | ValidateRoomFailure {
  if (!isPlainObject(raw)) return bad('invalid_type', path, '必须是对象');
  const unknown = findUnknownKey(raw, VOTE_KEYS);
  if (unknown) return bad('unknown_field', `${path}.${unknown}`, '未知字段');
  for (const key of VOTE_KEYS) {
    if (!(key in raw)) return bad('missing_field', `${path}.${key}`, '缺少必填字段');
  }
  if (!isNonEmpty(raw.voteId)) return bad('invalid_type', `${path}.voteId`, '必须是非空字符串');
  if (!isNonEmpty(raw.initiatorPlayerId)) {
    return bad('invalid_type', `${path}.initiatorPlayerId`, '必须是非空字符串');
  }
  if (!isInteger(raw.startedAt)) return bad('invalid_time', `${path}.startedAt`, '必须是毫秒时间戳');
  if (!isInteger(raw.deadlineAt)) return bad('invalid_time', `${path}.deadlineAt`, '必须是毫秒时间戳');
  if (raw.deadlineAt - raw.startedAt !== VOTE_DURATION_MS) {
    return bad('invalid_vote', `${path}.deadlineAt`, '投票截止时间必须与开始时间相差 2 分钟');
  }
  if (raw.resumeStatus !== 'waiting' && raw.resumeStatus !== 'playing') {
    return bad('invalid_enum', `${path}.resumeStatus`, '恢复状态非法');
  }
  if (!Array.isArray(raw.eligiblePlayerIds) || raw.eligiblePlayerIds.length < MIN_PLAYERS) {
    return bad('invalid_vote', `${path}.eligiblePlayerIds`, '投票名册至少包含 2 名玩家');
  }
  const eligible: string[] = [];
  const eligibleSeen = new Set<string>();
  for (let index = 0; index < raw.eligiblePlayerIds.length; index += 1) {
    const playerId = raw.eligiblePlayerIds[index];
    if (!isNonEmpty(playerId)) {
      return bad('invalid_vote', `${path}.eligiblePlayerIds[${index}]`, '必须是玩家 ID');
    }
    if (eligibleSeen.has(playerId)) {
      return bad('invalid_vote', `${path}.eligiblePlayerIds[${index}]`, '投票名册不能重复');
    }
    eligibleSeen.add(playerId);
    eligible.push(playerId);
  }
  if (!eligibleSeen.has(raw.initiatorPlayerId)) {
    return bad('invalid_vote', `${path}.initiatorPlayerId`, '发起人必须在投票名册内');
  }
  const ballotsResult = validateBallots(raw.ballots, `${path}.ballots`, raw.startedAt, null);
  if (!ballotsResult.ok) return ballotsResult;
  const ballots = ballotsResult.value;
  for (let index = 0; index < ballots.length; index += 1) {
    const ballot = ballots[index];
    if (ballot && !eligibleSeen.has(ballot.playerId)) {
      return bad('invalid_vote', `${path}.ballots[${index}].playerId`, '投票人不在投票名册内');
    }
  }
  const initiatorBallot = ballots.find((ballot) => ballot.playerId === raw.initiatorPlayerId);
  if (!initiatorBallot || initiatorBallot.choice !== 'approve') {
    return bad('invalid_vote', `${path}.ballots`, '发起人必须默认赞成');
  }
  return {
    ok: true,
    value: {
      voteId: raw.voteId,
      initiatorPlayerId: raw.initiatorPlayerId,
      startedAt: raw.startedAt,
      deadlineAt: raw.deadlineAt,
      resumeStatus: raw.resumeStatus,
      eligiblePlayerIds: eligible,
      ballots,
    },
  };
}

function validateVoteResult(raw: unknown, path: string): { ok: true; value: VoteResult } | ValidateRoomFailure {
  if (!isPlainObject(raw)) return bad('invalid_type', path, '必须是对象');
  const unknown = findUnknownKey(raw, VOTE_RESULT_KEYS);
  if (unknown) return bad('unknown_field', `${path}.${unknown}`, '未知字段');
  for (const key of VOTE_RESULT_KEYS) {
    if (!(key in raw)) return bad('missing_field', `${path}.${key}`, '缺少必填字段');
  }
  if (!isNonEmpty(raw.voteId)) return bad('invalid_type', `${path}.voteId`, '必须是非空字符串');
  if (!VOTE_RESULT_STATUSES.includes(raw.status as VoteResult['status'])) {
    return bad('invalid_enum', `${path}.status`, '投票结果状态非法');
  }
  if (!isNonEmpty(raw.initiatorPlayerId)) {
    return bad('invalid_type', `${path}.initiatorPlayerId`, '必须是非空字符串');
  }
  if (!isInteger(raw.startedAt)) return bad('invalid_time', `${path}.startedAt`, '必须是毫秒时间戳');
  if (!isInteger(raw.deadlineAt)) return bad('invalid_time', `${path}.deadlineAt`, '必须是毫秒时间戳');
  if (raw.deadlineAt - raw.startedAt !== VOTE_DURATION_MS) {
    return bad('invalid_vote', `${path}.deadlineAt`, '投票截止时间必须与开始时间相差 2 分钟');
  }
  if (!isInteger(raw.endedAt, raw.startedAt)) {
    return bad('invalid_time', `${path}.endedAt`, '必须是毫秒时间戳');
  }
  if (raw.resumeStatus !== 'waiting' && raw.resumeStatus !== 'playing') {
    return bad('invalid_enum', `${path}.resumeStatus`, '恢复状态非法');
  }
  const ballotsResult = validateBallots(raw.ballots, `${path}.ballots`, raw.startedAt, raw.endedAt);
  if (!ballotsResult.ok) return ballotsResult;
  return {
    ok: true,
    value: {
      voteId: raw.voteId,
      status: raw.status as VoteResult['status'],
      initiatorPlayerId: raw.initiatorPlayerId,
      startedAt: raw.startedAt,
      deadlineAt: raw.deadlineAt,
      endedAt: raw.endedAt,
      resumeStatus: raw.resumeStatus,
      ballots: ballotsResult.value,
    },
  };
}

/**
 * 校验未知输入并返回一份全新的 RoomState。
 * 只接受当前结构：未知字段、缺失字段、非法枚举与不一致状态一律拒绝。
 */
export function validateRoomState(raw: unknown, path = 'state'): ValidateRoomResult {
  if (!isPlainObject(raw)) return bad('invalid_type', path, '房间状态必须是对象');
  const unknown = findUnknownKey(raw, STATE_KEYS);
  if (unknown) return bad('unknown_field', `${path}.${unknown}`, '未知字段');
  for (const key of STATE_KEYS) {
    if (!(key in raw)) return bad('missing_field', `${path}.${key}`, '缺少必填字段');
  }

  if (!isNonEmpty(raw.roomId)) return bad('invalid_type', `${path}.roomId`, '必须是非空字符串');
  if (!isRoomCodeValid(raw.roomCode)) {
    return bad('invalid_enum', `${path}.roomCode`, '房间号格式非法');
  }
  if (!ROOM_STATUSES.includes(raw.status as RoomStatus)) {
    return bad('invalid_enum', `${path}.status`, '未知房间状态');
  }
  if (!isInteger(raw.targetPlayerCount, MIN_PLAYERS, MAX_PLAYERS)) {
    return bad('invalid_type', `${path}.targetPlayerCount`, '必须是 2 至 5 的整数');
  }
  if (raw.ownerPlayerId !== null && !isNonEmpty(raw.ownerPlayerId)) {
    return bad('invalid_type', `${path}.ownerPlayerId`, '必须是非空字符串或 null');
  }
  if (!isInteger(raw.roomVersion)) {
    return bad('invalid_type', `${path}.roomVersion`, '必须是非负整数');
  }
  if (!isInteger(raw.createdAt)) return bad('invalid_time', `${path}.createdAt`, '必须是毫秒时间戳');
  if (!isNullableInteger(raw.waitingStartedAt)) {
    return bad('invalid_time', `${path}.waitingStartedAt`, '必须是毫秒时间戳或 null');
  }
  if (!isNullableInteger(raw.waitingEmptySince)) {
    return bad('invalid_time', `${path}.waitingEmptySince`, '必须是毫秒时间戳或 null');
  }
  if (!isNullableInteger(raw.finishedAt)) {
    return bad('invalid_time', `${path}.finishedAt`, '必须是毫秒时间戳或 null');
  }
  if (!isNullableInteger(raw.dissolvedAt)) {
    return bad('invalid_time', `${path}.dissolvedAt`, '必须是毫秒时间戳或 null');
  }
  if (!isNullableInteger(raw.closedAt)) {
    return bad('invalid_time', `${path}.closedAt`, '必须是毫秒时间戳或 null');
  }
  if (!isInteger(raw.nextJoinSequence, 1)) {
    return bad('invalid_type', `${path}.nextJoinSequence`, '必须是从 1 开始的整数');
  }
  if (!Array.isArray(raw.players)) return bad('invalid_type', `${path}.players`, '必须是数组');
  if (raw.players.length > MAX_PLAYERS) {
    return bad('state_contradiction', `${path}.players`, '在座玩家不能超过 5 人');
  }

  const status = raw.status as RoomStatus;
  const players: RoomPlayer[] = [];
  const playerIds = new Set<string>();
  const seats = new Set<number>();
  const joinSequences = new Set<number>();
  for (let index = 0; index < raw.players.length; index += 1) {
    const result = validatePlayer(raw.players[index], `${path}.players[${index}]`);
    if (!result.ok) return result;
    const player = result.value;
    if (playerIds.has(player.playerId)) {
      return bad('duplicate_player', `${path}.players[${index}].playerId`, '玩家 ID 重复');
    }
    if (seats.has(player.seat)) {
      return bad('duplicate_seat', `${path}.players[${index}].seat`, '座位重复');
    }
    if (joinSequences.has(player.joinSequence)) {
      return bad(
        'duplicate_join_sequence',
        `${path}.players[${index}].joinSequence`,
        'joinSequence 重复',
      );
    }
    if (player.joinedAt < raw.createdAt) {
      return bad('invalid_time', `${path}.players[${index}].joinedAt`, '加入时间不能早于创建时间');
    }
    playerIds.add(player.playerId);
    seats.add(player.seat);
    joinSequences.add(player.joinSequence);
    players.push(player);
  }
  const maxJoinSequence = players.reduce((max, player) => Math.max(max, player.joinSequence), 0);
  if (maxJoinSequence > 0 && raw.nextJoinSequence <= maxJoinSequence) {
    return bad(
      'state_contradiction',
      `${path}.nextJoinSequence`,
      'nextJoinSequence 必须大于已有 joinSequence',
    );
  }

  if (status !== 'dissolved' && status !== 'closed' && players.length === 0) {
    return bad('state_contradiction', `${path}.players`, '当前房间状态必须至少有 1 名在座玩家');
  }
  if (status === 'voting' && players.length < MIN_PLAYERS) {
    return bad('state_contradiction', `${path}.players`, '投票状态至少需要 2 名在座玩家');
  }
  if (raw.ownerPlayerId !== null && !playerIds.has(raw.ownerPlayerId)) {
    return bad('invalid_owner', `${path}.ownerPlayerId`, '房主必须是在座玩家');
  }
  if (players.length > 0 && raw.ownerPlayerId === null) {
    return bad('invalid_owner', `${path}.ownerPlayerId`, '有在座玩家时必须存在房主');
  }
  if (players.length === 0 && raw.ownerPlayerId !== null) {
    return bad('invalid_owner', `${path}.ownerPlayerId`, '无在座玩家时不能保留房主');
  }

  if (status === 'waiting') {
    const onlineCount = players.filter((player) => player.connection === 'online').length;
    if (onlineCount === 0 && raw.waitingEmptySince === null) {
      return bad(
        'state_contradiction',
        `${path}.waitingEmptySince`,
        '等待房间无在线连接时必须记录回收计时起点',
      );
    }
    if (onlineCount > 0 && raw.waitingEmptySince !== null) {
      return bad(
        'state_contradiction',
        `${path}.waitingEmptySince`,
        '等待房间有在线连接时不得存在回收计时起点',
      );
    }
  } else if (raw.waitingEmptySince !== null) {
    return bad('state_contradiction', `${path}.waitingEmptySince`, '非等待状态不得保留回收计时起点');
  }

  if (status === 'finished' && raw.finishedAt === null) {
    return bad('state_contradiction', `${path}.finishedAt`, '已结束房间必须记录结束时间');
  }
  if (status !== 'finished' && status !== 'closed' && raw.finishedAt !== null) {
    return bad('state_contradiction', `${path}.finishedAt`, '当前状态不得记录结束时间');
  }
  if (status === 'dissolved' && raw.dissolvedAt === null) {
    return bad('state_contradiction', `${path}.dissolvedAt`, '已解散房间必须记录解散时间');
  }
  if (status !== 'dissolved' && status !== 'closed' && raw.dissolvedAt !== null) {
    return bad('state_contradiction', `${path}.dissolvedAt`, '当前状态不得记录解散时间');
  }
  if (status === 'closed' && raw.closedAt === null) {
    return bad('state_contradiction', `${path}.closedAt`, '已关闭房间必须记录关闭时间');
  }
  if (status !== 'closed' && raw.closedAt !== null) {
    return bad('state_contradiction', `${path}.closedAt`, '未关闭房间不得记录关闭时间');
  }

  let currentGame: GameReference | null = null;
  if (raw.currentGame !== null) {
    const result = validateGameReference(raw.currentGame, `${path}.currentGame`);
    if (!result.ok) return result;
    currentGame = result.value;
  }
  let lastGame: GameResultSummary | null = null;
  if (raw.lastGame !== null) {
    const result = validateGameResult(raw.lastGame, `${path}.lastGame`, raw.createdAt);
    if (!result.ok) return result;
    lastGame = result.value;
  }
  let vote: DissolutionVote | null = null;
  if (raw.vote !== null) {
    const result = validateVote(raw.vote, `${path}.vote`);
    if (!result.ok) return result;
    vote = result.value;
  }
  let lastVote: VoteResult | null = null;
  if (raw.lastVote !== null) {
    const result = validateVoteResult(raw.lastVote, `${path}.lastVote`);
    if (!result.ok) return result;
    lastVote = result.value;
  }

  if (status === 'playing' && !currentGame) {
    return bad('state_contradiction', `${path}.currentGame`, '对局中必须存在当前对局');
  }
  if (status !== 'playing' && status !== 'voting' && currentGame) {
    return bad('state_contradiction', `${path}.currentGame`, '非对局状态不得存在当前对局');
  }
  if (status === 'voting') {
    if (!vote) return bad('state_contradiction', `${path}.vote`, '投票状态必须有进行中的投票');
    if (vote.resumeStatus === 'playing' && !currentGame) {
      return bad('state_contradiction', `${path}.currentGame`, '恢复状态为对局中时必须存在当前对局');
    }
    if (vote.resumeStatus === 'waiting' && currentGame) {
      return bad('state_contradiction', `${path}.currentGame`, '恢复状态为等待时不得存在当前对局');
    }
    const seatedIds = new Set(players.map((player) => player.playerId));
    if (
      vote.eligiblePlayerIds.length !== seatedIds.size
      || vote.eligiblePlayerIds.some((playerId) => !seatedIds.has(playerId))
    ) {
      return bad('invalid_vote', `${path}.vote.eligiblePlayerIds`, '投票名册必须与在座玩家一致');
    }
  } else if (vote) {
    return bad('state_contradiction', `${path}.vote`, '非投票状态不得存在进行中的投票');
  }
  if (status === 'voting' && currentGame) {
    if (!players.some((player) => player.playerId === currentGame?.startPlayerId)) {
      return bad('state_contradiction', `${path}.currentGame.startPlayerId`, '起始玩家必须仍在座');
    }
  }
  if (status === 'playing' && currentGame) {
    if (!players.some((player) => player.playerId === currentGame?.startPlayerId)) {
      return bad('state_contradiction', `${path}.currentGame.startPlayerId`, '起始玩家必须仍在座');
    }
  }
  if (status === 'finished' && !lastGame) {
    return bad('state_contradiction', `${path}.lastGame`, '已结束房间必须存在上一局结果');
  }
  if (currentGame && lastGame && currentGame.gameNo !== lastGame.gameNo + 1) {
    return bad('state_contradiction', `${path}.currentGame.gameNo`, '对局编号必须在上局编号上递增');
  }
  if (currentGame && !lastGame && currentGame.gameNo !== 1) {
    return bad('state_contradiction', `${path}.currentGame.gameNo`, '首局编号必须为 1');
  }

  return {
    ok: true,
    value: {
      roomId: raw.roomId,
      roomCode: raw.roomCode,
      status,
      ownerPlayerId: raw.ownerPlayerId as string | null,
      targetPlayerCount: raw.targetPlayerCount as PlayerCount,
      players,
      nextJoinSequence: raw.nextJoinSequence,
      roomVersion: raw.roomVersion,
      createdAt: raw.createdAt,
      waitingStartedAt: raw.waitingStartedAt as number | null,
      waitingEmptySince: raw.waitingEmptySince as number | null,
      currentGame,
      lastGame,
      vote,
      lastVote,
      finishedAt: raw.finishedAt as number | null,
      dissolvedAt: raw.dissolvedAt as number | null,
      closedAt: raw.closedAt as number | null,
    },
  };
}
