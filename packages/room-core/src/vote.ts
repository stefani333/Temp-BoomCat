import { fail, succeed, type RoomTransitionResult } from './errors';
import {
  cloneRoomState,
  findPlayer,
  getPlayersByJoinSequence,
  isFiniteTime,
  isNonEmptyString,
  syncWaitingEmptySince,
} from './internal';
import { abandonGame, dissolveRoom, transferHost } from './state-ops';
import type {
  DissolutionVote,
  RoomEffect,
  RoomEvent,
  RoomState,
  VoteBallot,
  VoteChoice,
  VoteResult,
} from './types';
import { MIN_PLAYERS, VOTE_DURATION_MS } from './types';

export interface StartDissolutionVoteInput {
  actorPlayerId: string;
  voteId: string;
  now: number;
}

export interface CastVoteInput {
  playerId: string;
  choice: VoteChoice;
  now: number;
}

export interface ResolveVoteTimeoutInput {
  now: number;
}

/** 实时投票视图：逐人票型与剩余时间，仅包含房间成员信息，不含任何游戏私有状态。 */
export interface VoteViewEntry {
  playerId: string;
  /** pending 表示尚未投票。 */
  choice: VoteChoice | 'pending';
  votedAt: number | null;
  implicit: boolean;
}

export interface VoteView {
  voteId: string;
  status: 'active';
  initiatorPlayerId: string;
  startedAt: number;
  deadlineAt: number;
  remainingMs: number;
  resumeStatus: 'waiting' | 'playing';
  entries: VoteViewEntry[];
}

function canDissolve(state: RoomState): boolean {
  return state.status === 'waiting' || state.status === 'playing';
}

/**
 * 发起解散投票（T-09b、T-10）。
 * 投票名册在创建时冻结为全部在座玩家，包含已淘汰观战者（P-04、P-05）；
 * 发起者自动赞成；使用绝对截止时间，不依赖进程内定时器（D-08）。
 */
export function startDissolutionVote(
  state: RoomState,
  input: StartDissolutionVoteInput,
): RoomTransitionResult {
  if (!isNonEmptyString(input.actorPlayerId)) {
    return fail('INVALID_INPUT', 'actorPlayerId 必须是非空字符串');
  }
  if (!isNonEmptyString(input.voteId)) return fail('INVALID_INPUT', 'voteId 必须是非空字符串');
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  if (state.status === 'dissolved' || state.status === 'closed') {
    return fail('ROOM_CLOSED', '房间已解散或已关闭');
  }
  if (state.status === 'voting') return fail('VOTE_ACTIVE', '已有进行中的解散投票');
  if (!canDissolve(state)) return fail('ROOM_LOCKED', '当前房间状态不允许发起解散投票');
  const actor = findPlayer(state, input.actorPlayerId);
  if (!actor) return fail('NOT_IN_ROOM', '玩家不在房间内');
  if (actor.connection !== 'online') return fail('PLAYER_OFFLINE', '玩家当前不在线');
  if (state.players.length < MIN_PLAYERS) {
    return fail('PLAYER_COUNT_TOO_LOW', '至少需要 2 名在座玩家才能发起解散投票');
  }
  if (state.vote) return fail('VOTE_ACTIVE', '已有进行中的解散投票');

  const draft = cloneRoomState(state);
  const eligiblePlayerIds = getPlayersByJoinSequence(draft).map((player) => player.playerId);
  draft.vote = {
    voteId: input.voteId,
    initiatorPlayerId: input.actorPlayerId,
    startedAt: input.now,
    deadlineAt: input.now + VOTE_DURATION_MS,
    resumeStatus: state.status === 'playing' ? 'playing' : 'waiting',
    eligiblePlayerIds,
    ballots: [
      { playerId: input.actorPlayerId, choice: 'approve', votedAt: input.now, implicit: false },
    ],
  };
  draft.status = 'voting';
  const events: RoomEvent[] = [
    {
      type: 'vote_started',
      voteId: input.voteId,
      initiatorPlayerId: input.actorPlayerId,
      deadlineAt: draft.vote.deadlineAt,
      resumeStatus: draft.vote.resumeStatus,
    },
    {
      type: 'vote_cast',
      voteId: input.voteId,
      playerId: input.actorPlayerId,
      choice: 'approve',
      implicit: false,
    },
  ];
  return succeed(draft, events, [
    { type: 'schedule_vote_deadline', voteId: input.voteId, deadlineAt: draft.vote.deadlineAt },
  ]);
}

/** 投票（T-11）。一票否决立即结束投票并恢复原状态；全部同意立即通过并解散。 */
export function castVote(state: RoomState, input: CastVoteInput): RoomTransitionResult {
  if (input.choice !== 'approve' && input.choice !== 'reject') {
    return fail('INVALID_INPUT', 'choice 必须是 approve 或 reject');
  }
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  const vote = state.vote;
  if (state.status !== 'voting' || !vote) return fail('NO_ACTIVE_VOTE', '没有进行中的解散投票');
  if (!vote.eligiblePlayerIds.includes(input.playerId)) {
    return fail('NOT_ELIGIBLE', '玩家不在本次投票名册内');
  }
  const player = findPlayer(state, input.playerId);
  if (!player) return fail('NOT_ELIGIBLE', '玩家不在投票名册内');
  if (player.connection !== 'online') return fail('PLAYER_OFFLINE', '玩家当前不在线');
  if (vote.ballots.some((ballot) => ballot.playerId === input.playerId)) {
    return fail('ALREADY_VOTED', '玩家已投过票');
  }
  if (input.now >= vote.deadlineAt) {
    return fail('VOTE_EXPIRED', '投票已到截止时间，需要按超时处理');
  }

  const draft = cloneRoomState(state);
  const draftVote = draft.vote;
  if (!draftVote) return fail('NO_ACTIVE_VOTE', '没有进行中的解散投票');
  const ballot: VoteBallot = {
    playerId: input.playerId,
    choice: input.choice,
    votedAt: input.now,
    implicit: false,
  };
  draftVote.ballots.push(ballot);
  const events: RoomEvent[] = [
    { type: 'vote_cast', voteId: draftVote.voteId, playerId: input.playerId, choice: input.choice, implicit: false },
  ];
  const effects: RoomEffect[] = [];

  if (input.choice === 'reject') {
    finishVoteRejected(draft, draftVote, input.now, events, effects);
    return succeed(draft, events, effects);
  }
  const allVoted = draftVote.eligiblePlayerIds.every((playerId) =>
    draftVote.ballots.some((item) => item.playerId === playerId),
  );
  if (allVoted) {
    finishVotePassed(draft, draftVote, 'approved', input.now, events, effects);
    return succeed(draft, events, effects);
  }
  return succeed(draft, events);
}

/**
 * 投票超时处理（T-13）。只依据显式传入的时间判断，服务重启后同样可继续。
 * 超时未投票视为同意，投票结果记为 expired。
 */
export function resolveVoteTimeout(
  state: RoomState,
  input: ResolveVoteTimeoutInput,
): RoomTransitionResult {
  if (!isFiniteTime(input.now)) return fail('INVALID_INPUT', 'now 必须是毫秒时间戳');
  const vote = state.vote;
  if (state.status !== 'voting' || !vote) return fail('NO_ACTIVE_VOTE', '没有进行中的解散投票');
  if (input.now < vote.deadlineAt) return fail('VOTE_NOT_DUE', '投票尚未到截止时间');

  const draft = cloneRoomState(state);
  const draftVote = draft.vote;
  if (!draftVote) return fail('NO_ACTIVE_VOTE', '没有进行中的解散投票');
  const events: RoomEvent[] = [];
  const effects: RoomEffect[] = [];
  for (const playerId of draftVote.eligiblePlayerIds) {
    if (draftVote.ballots.some((ballot) => ballot.playerId === playerId)) continue;
    draftVote.ballots.push({
      playerId,
      choice: 'approve',
      votedAt: draftVote.deadlineAt,
      implicit: true,
    });
    events.push({
      type: 'vote_cast',
      voteId: draftVote.voteId,
      playerId,
      choice: 'approve',
      implicit: true,
    });
  }
  finishVotePassed(draft, draftVote, 'expired', input.now, events, effects);
  return succeed(draft, events, effects);
}

/** 投票被拒：恢复 resumeStatus；若房主在投票期间断线且仍离线，此时按 joinSequence 转移（P-14、T-12）。 */
function finishVoteRejected(
  state: RoomState,
  vote: DissolutionVote,
  now: number,
  events: RoomEvent[],
  effects: RoomEffect[],
): void {
  state.lastVote = buildVoteResult(vote, 'rejected', now);
  state.vote = null;
  state.status = vote.resumeStatus;
  events.push({ type: 'vote_rejected', voteId: vote.voteId });
  effects.push({ type: 'cancel_vote_deadline', voteId: vote.voteId });
  const owner = state.ownerPlayerId ? findPlayer(state, state.ownerPlayerId) : undefined;
  if (owner && owner.connection === 'offline') {
    transferHost(state, events, 'vote_rejected');
  }
  syncWaitingEmptySince(state, now);
}

/** 投票通过或超时同意：解散房间；进行中的对局记 abandoned，不产生胜者（P-21）。 */
function finishVotePassed(
  state: RoomState,
  vote: DissolutionVote,
  status: 'approved' | 'expired',
  now: number,
  events: RoomEvent[],
  effects: RoomEffect[],
): void {
  state.lastVote = buildVoteResult(vote, status, now);
  events.push({
    type: status === 'approved' ? 'vote_approved' : 'vote_expired',
    voteId: vote.voteId,
  });
  effects.push({ type: 'cancel_vote_deadline', voteId: vote.voteId });
  if (vote.resumeStatus === 'playing') {
    abandonGame(state, events, effects, 'dissolution_vote_passed', now);
  }
  dissolveRoom(state, events, status === 'approved' ? 'vote_passed' : 'vote_timeout', now);
}

function buildVoteResult(vote: DissolutionVote, status: 'approved' | 'rejected' | 'expired', now: number): VoteResult {
  return {
    voteId: vote.voteId,
    status,
    initiatorPlayerId: vote.initiatorPlayerId,
    startedAt: vote.startedAt,
    deadlineAt: vote.deadlineAt,
    endedAt: now,
    resumeStatus: vote.resumeStatus,
    ballots: vote.ballots.map((ballot) => ({ ...ballot })),
  };
}

/** 实时投票视图；无进行中投票时返回 null。 */
export function getVoteView(state: RoomState, now: number): VoteView | null {
  const vote = state.vote;
  if (state.status !== 'voting' || !vote) return null;
  const entries: VoteViewEntry[] = getPlayersByJoinSequence(state).map((player) => {
    const ballot = vote.ballots.find((item) => item.playerId === player.playerId);
    return {
      playerId: player.playerId,
      choice: ballot ? ballot.choice : 'pending',
      votedAt: ballot ? ballot.votedAt : null,
      implicit: ballot ? ballot.implicit : false,
    };
  });
  return {
    voteId: vote.voteId,
    status: 'active',
    initiatorPlayerId: vote.initiatorPlayerId,
    startedAt: vote.startedAt,
    deadlineAt: vote.deadlineAt,
    remainingMs: Math.max(0, vote.deadlineAt - now),
    resumeStatus: vote.resumeStatus,
    entries,
  };
}
