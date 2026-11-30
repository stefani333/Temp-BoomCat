import { describe, expect, it } from 'vitest';
import {
  castVote,
  disconnectPlayer,
  getVoteView,
  markPlayerEliminated,
  resolveVoteTimeout,
  startDissolutionVote,
  VOTE_DURATION_MS,
  type RoomState,
} from '../index';
import {
  BASE_TIME,
  STEP,
  createReadyRoom,
  createWaitingRoom,
  expectFail,
  expectOk,
  snapshot,
  startPlaying,
  startVote,
} from './fixtures';

const T = BASE_TIME + STEP * 20;
const VOTE_NOW = T + STEP * 10;

function waitingVote(room: RoomState, voteId = 'vote-1', now = VOTE_NOW): RoomState {
  return expectOk(
    startDissolutionVote(room, { actorPlayerId: 'p2', voteId, now }),
  );
}

describe('发起投票', () => {
  it('等待房间发起投票后进入投票状态并冻结名册', () => {
    const room = createWaitingRoom(3);
    const result = startDissolutionVote(room, { actorPlayerId: 'p2', voteId: 'vote-1', now: VOTE_NOW });
    const state = expectOk(result);
    expect(state.status).toBe('voting');
    expect(state.vote).toEqual({
      voteId: 'vote-1',
      initiatorPlayerId: 'p2',
      startedAt: VOTE_NOW,
      deadlineAt: VOTE_NOW + VOTE_DURATION_MS,
      resumeStatus: 'waiting',
      eligiblePlayerIds: ['p1', 'p2', 'p3'],
      ballots: [{ playerId: 'p2', choice: 'approve', votedAt: VOTE_NOW, implicit: false }],
    });
    expect(VOTE_DURATION_MS).toBe(120_000);
    expect(result.ok && result.effects).toEqual([
      { type: 'schedule_vote_deadline', voteId: 'vote-1', deadlineAt: VOTE_NOW + VOTE_DURATION_MS },
    ]);
  });

  it('对局中发起投票记录恢复状态为对局中且保留当前对局', () => {
    const playing = startPlaying(createReadyRoom(3), { now: T });
    const state = startVote(playing, 'p1', VOTE_NOW);
    expect(state.vote?.resumeStatus).toBe('playing');
    expect(state.currentGame?.gameId).toBe('game-1');
  });

  it('人数不足、非成员、断线、状态不符与重复投票分别拒绝', () => {
    const solo: RoomState = { ...createWaitingRoom(2), players: createWaitingRoom(2).players.slice(0, 1) };
    expectFail(
      startDissolutionVote(solo, { actorPlayerId: 'p1', voteId: 'v', now: VOTE_NOW }),
      'PLAYER_COUNT_TOO_LOW',
    );
    expectFail(
      startDissolutionVote(createWaitingRoom(3), { actorPlayerId: 'p9', voteId: 'v', now: VOTE_NOW }),
      'NOT_IN_ROOM',
    );
    const offline = expectOk(
      disconnectPlayer(createWaitingRoom(3), { playerId: 'p2', now: BASE_TIME }),
    );
    expectFail(
      startDissolutionVote(offline, { actorPlayerId: 'p2', voteId: 'v', now: VOTE_NOW }),
      'PLAYER_OFFLINE',
    );
    expectFail(
      startDissolutionVote({ ...createWaitingRoom(3), status: 'finished' }, {
        actorPlayerId: 'p1',
        voteId: 'v',
        now: VOTE_NOW,
      }),
      'ROOM_LOCKED',
    );
    const voting = waitingVote(createWaitingRoom(3));
    expectFail(
      startDissolutionVote(voting, { actorPlayerId: 'p1', voteId: 'v2', now: VOTE_NOW + STEP }),
      'VOTE_ACTIVE',
    );
    expectFail(
      startDissolutionVote({ ...createWaitingRoom(3), status: 'dissolved' }, {
        actorPlayerId: 'p1',
        voteId: 'v',
        now: VOTE_NOW,
      }),
      'ROOM_CLOSED',
    );
  });
});

describe('投票与实时视图', () => {
  it('部分同意时保持投票状态并更新视图', () => {
    const voting = waitingVote(createWaitingRoom(3));
    const result = castVote(voting, {
      playerId: 'p1',
      choice: 'approve',
      now: VOTE_NOW + STEP,
    });
    const state = expectOk(result);
    expect(state.status).toBe('voting');
    expect(state.vote?.ballots).toHaveLength(2);
    const view = getVoteView(state, VOTE_NOW + STEP * 2);
    expect(view?.remainingMs).toBe(VOTE_DURATION_MS - STEP * 2);
    expect(view?.entries).toEqual([
      { playerId: 'p1', choice: 'approve', votedAt: VOTE_NOW + STEP, implicit: false },
      { playerId: 'p2', choice: 'approve', votedAt: VOTE_NOW, implicit: false },
      { playerId: 'p3', choice: 'pending', votedAt: null, implicit: false },
    ]);
  });

  it('重复投票、非名册成员、离线与无投票时分别拒绝', () => {
    const voting = waitingVote(createWaitingRoom(3));
    expectFail(
      castVote(voting, { playerId: 'p2', choice: 'approve', now: VOTE_NOW + STEP }),
      'ALREADY_VOTED',
    );
    const rosterMissing: RoomState = voting.vote
      ? {
          ...voting,
          vote: { ...voting.vote, eligiblePlayerIds: voting.vote.eligiblePlayerIds.filter((id) => id !== 'p3') },
        }
      : voting;
    expectFail(
      castVote(rosterMissing, { playerId: 'p3', choice: 'approve', now: VOTE_NOW + STEP }),
      'NOT_ELIGIBLE',
    );
    const offline = expectOk(disconnectPlayer(voting, { playerId: 'p3', now: VOTE_NOW + STEP }));
    expectFail(
      castVote(offline, { playerId: 'p3', choice: 'approve', now: VOTE_NOW + STEP * 2 }),
      'PLAYER_OFFLINE',
    );
    expectFail(
      castVote(createWaitingRoom(3), { playerId: 'p1', choice: 'approve', now: VOTE_NOW }),
      'NO_ACTIVE_VOTE',
    );
  });

  it('被淘汰观战者仍可投票', () => {
    const playing = startPlaying(createReadyRoom(3), { now: T });
    const eliminated = expectOk(
      markPlayerEliminated(playing, { playerId: 'p3', gameId: 'game-1', now: T + STEP }),
    );
    const voting = startVote(eliminated, 'p1', VOTE_NOW);
    expect(voting.vote?.eligiblePlayerIds).toContain('p3');
    const state = expectOk(
      castVote(voting, { playerId: 'p3', choice: 'approve', now: VOTE_NOW + STEP }),
    );
    expect(state.vote?.ballots.some((ballot) => ballot.playerId === 'p3')).toBe(true);
  });

  it('超过截止时间后的投票被拒绝且不改变状态', () => {
    const voting = waitingVote(createWaitingRoom(3));
    const before = snapshot(voting);
    expectFail(
      castVote(voting, { playerId: 'p1', choice: 'approve', now: VOTE_NOW + VOTE_DURATION_MS }),
      'VOTE_EXPIRED',
    );
    expect(voting).toEqual(before);
  });
});

describe('投票结果', () => {
  it('一票否决立即结束投票并恢复原状态', () => {
    const room = createReadyRoom(3);
    const voting = waitingVote(room);
    const result = castVote(voting, { playerId: 'p1', choice: 'reject', now: VOTE_NOW + STEP });
    const state = expectOk(result);
    expect(state.status).toBe('waiting');
    expect(state.vote).toBeNull();
    expect(state.lastVote).toMatchObject({
      voteId: 'vote-1',
      status: 'rejected',
      endedAt: VOTE_NOW + STEP,
      resumeStatus: 'waiting',
    });
    expect(state.players.every((player) => player.isReady)).toBe(true);
    expect(result.ok && result.effects).toContainEqual({
      type: 'cancel_vote_deadline',
      voteId: 'vote-1',
    });
    expect(getVoteView(state, VOTE_NOW + STEP)).toBeNull();
  });

  it('全部同意立即通过并解散等待房间', () => {
    const voting = waitingVote(createWaitingRoom(3));
    const partiallyVoted = expectOk(
      castVote(voting, { playerId: 'p1', choice: 'approve', now: VOTE_NOW + STEP }),
    );
    const result = castVote(partiallyVoted, {
      playerId: 'p3',
      choice: 'approve',
      now: VOTE_NOW + STEP * 2,
    });
    const state = expectOk(result);
    expect(state.status).toBe('dissolved');
    expect(state.lastVote?.status).toBe('approved');
    expect(state.lastGame).toBeNull();
    expect(result.ok && result.events.some((event) => event.type === 'vote_approved')).toBe(true);
    expect(result.ok && result.events.some((event) => event.type === 'room_dissolved')).toBe(true);
  });

  it('对局中投票通过会废弃对局并声明清理快照', () => {
    const playing = startPlaying(createReadyRoom(2), { now: T });
    const voting = startVote(playing, 'p1', VOTE_NOW);
    const result = castVote(voting, { playerId: 'p2', choice: 'approve', now: VOTE_NOW + STEP });
    const state = expectOk(result);
    expect(state.status).toBe('dissolved');
    expect(state.lastGame).toMatchObject({
      outcome: 'abandoned',
      reason: 'dissolution_vote_passed',
      winnerPlayerId: null,
    });
    expect(state.currentGame).toBeNull();
    expect(result.ok && result.effects).toContainEqual({
      type: 'clear_game_snapshot',
      gameId: 'game-1',
      gameNo: 1,
    });
  });

  it('投票被拒后若房主在投票期间断线，此时转移房主', () => {
    const playing = startPlaying(createReadyRoom(3), { now: T });
    const voting = startVote(playing, 'p3', VOTE_NOW);
    const hostOffline = expectOk(
      disconnectPlayer(voting, { playerId: 'p1', now: VOTE_NOW + STEP }),
    );
    const result = castVote(hostOffline, {
      playerId: 'p2',
      choice: 'reject',
      now: VOTE_NOW + STEP * 2,
    });
    const state = expectOk(result);
    expect(state.status).toBe('playing');
    expect(state.ownerPlayerId).toBe('p2');
    expect(result.ok && result.events.some((event) => event.type === 'host_transferred')).toBe(true);
  });
});

describe('投票超时', () => {
  it('未到截止时间拒绝处理超时', () => {
    const voting = waitingVote(createWaitingRoom(3));
    expectFail(resolveVoteTimeout(voting, { now: VOTE_NOW + STEP }), 'VOTE_NOT_DUE');
    expectFail(resolveVoteTimeout(createWaitingRoom(3), { now: VOTE_NOW }), 'NO_ACTIVE_VOTE');
  });

  it('超时未投票按同意处理，结果记为 expired 并解散', () => {
    const voting = waitingVote(createWaitingRoom(3));
    const result = resolveVoteTimeout(voting, { now: VOTE_NOW + VOTE_DURATION_MS + STEP });
    const state = expectOk(result);
    expect(state.status).toBe('dissolved');
    expect(state.lastVote?.status).toBe('expired');
    expect(state.lastVote?.ballots.map((ballot) => ballot.implicit)).toEqual([false, true, true]);
    expect(state.lastVote?.ballots.every((ballot) => ballot.choice === 'approve')).toBe(true);
    expect(state.lastVote?.ballots.slice(1).every((ballot) => ballot.votedAt === VOTE_NOW + VOTE_DURATION_MS)).toBe(true);
    expect(result.ok && result.events.some((event) => event.type === 'vote_expired')).toBe(true);
  });

  it('对局中投票超时会废弃对局', () => {
    const playing = startPlaying(createReadyRoom(2), { now: T });
    const voting = startVote(playing, 'p1', VOTE_NOW);
    const state = expectOk(
      resolveVoteTimeout(voting, { now: VOTE_NOW + VOTE_DURATION_MS + STEP }),
    );
    expect(state.status).toBe('dissolved');
    expect(state.lastGame?.reason).toBe('dissolution_vote_passed');
    expect(state.lastVote?.resumeStatus).toBe('playing');
  });

  it('超时处理依据绝对截止时间，不依赖进程内状态', () => {
    const voting = waitingVote(createWaitingRoom(2));
    const deadline = voting.vote?.deadlineAt;
    expect(deadline).toBe(VOTE_NOW + VOTE_DURATION_MS);
    const state = expectOk(resolveVoteTimeout(voting, { now: (deadline ?? 0) + 1 }));
    expect(state.lastVote?.deadlineAt).toBe(deadline);
  });
});
