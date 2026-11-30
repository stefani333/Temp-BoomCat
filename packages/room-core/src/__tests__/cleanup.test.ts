import { describe, expect, it } from 'vitest';
import {
  closeRoom,
  disconnectPlayer,
  finishGame,
  getGameRecordRetention,
  getRoomCleanupEligibility,
  leaveRoom,
  startRematch,
  WAITING_ROOM_RECLAIM_MS,
  FINISHED_ROOM_RETENTION_MS,
  GAME_RECORD_RETENTION_MS,
  type RoomState,
} from '../index';
import {
  BASE_TIME,
  STEP,
  createReadyRoom,
  createWaitingRoom,
  expectFail,
  expectOk,
  startPlaying,
} from './fixtures';

const T = BASE_TIME + STEP * 20;

function offlinedWaitingRoom(): RoomState {
  const room = createWaitingRoom(2);
  const first = expectOk(disconnectPlayer(room, { playerId: 'p2', now: BASE_TIME + STEP }));
  return expectOk(disconnectPlayer(first, { playerId: 'p1', now: BASE_TIME + STEP * 2 }));
}

function finishedRoom(): RoomState {
  const playing = startPlaying(createReadyRoom(2), { now: T });
  return expectOk(finishGame(playing, { gameId: 'game-1', winnerPlayerId: 'p1', now: T + STEP }));
}

describe('房间回收资格', () => {
  it('等待房间有在线玩家时不回收', () => {
    const room = createWaitingRoom(2);
    expect(getRoomCleanupEligibility(room, BASE_TIME + WAITING_ROOM_RECLAIM_MS * 2)).toEqual({
      eligible: false,
      reason: 'active',
      dueAt: null,
    });
  });

  it('等待房间无人连接满 30 分钟才符合回收条件', () => {
    const room = offlinedWaitingRoom();
    const since = BASE_TIME + STEP * 2;
    const almost = getRoomCleanupEligibility(room, since + WAITING_ROOM_RECLAIM_MS - 1);
    expect(almost).toEqual({
      eligible: false,
      reason: 'not_due',
      dueAt: since + WAITING_ROOM_RECLAIM_MS,
    });
    const due = getRoomCleanupEligibility(room, since + WAITING_ROOM_RECLAIM_MS);
    expect(due.eligible).toBe(true);
    expect(due.reason).toBe('waiting_empty_timeout');
  });

  it('对局中与投票中不因断线回收', () => {
    const playing = startPlaying(createReadyRoom(2), { now: T });
    const offline: RoomState = {
      ...playing,
      waitingEmptySince: null,
      players: playing.players.map((player) => ({
        ...player,
        connection: 'offline' as const,
        connectionId: null,
      })),
    };
    expect(getRoomCleanupEligibility(offline, T + 10 * 24 * 60 * 60 * 1000).reason).toBe('active');
    expect(
      getRoomCleanupEligibility({ ...offline, status: 'voting' }, T + 10 * 24 * 60 * 60 * 1000)
        .reason,
    ).toBe('active');
  });

  it('已结束房间满 24 小时才回收', () => {
    const finished = finishedRoom();
    const endedAt = T + STEP;
    const almost = getRoomCleanupEligibility(finished, endedAt + FINISHED_ROOM_RETENTION_MS - 1);
    expect(almost.eligible).toBe(false);
    expect(almost.reason).toBe('not_due');
    const due = getRoomCleanupEligibility(finished, endedAt + FINISHED_ROOM_RETENTION_MS);
    expect(due).toEqual({
      eligible: true,
      reason: 'finished_retention',
      dueAt: endedAt + FINISHED_ROOM_RETENTION_MS,
    });
  });

  it('已解散房间在归档后即可关闭', () => {
    const waiting = createWaitingRoom(2);
    const left = expectOk(leaveRoom(waiting, { playerId: 'p2', now: BASE_TIME + STEP }));
    const dissolved = expectOk(leaveRoom(left, { playerId: 'p1', now: BASE_TIME + STEP * 2 }));
    const eligibility = getRoomCleanupEligibility(dissolved, BASE_TIME + STEP * 3);
    expect(eligibility.eligible).toBe(true);
    expect(eligibility.reason).toBe('dissolved_archived');
  });
});

describe('关闭房间', () => {
  it('未满足条件时拒绝关闭', () => {
    expectFail(closeRoom(createWaitingRoom(2), { now: BASE_TIME }), 'NOT_CLEANABLE');
    const playing = startPlaying(createReadyRoom(2), { now: T });
    expectFail(closeRoom(playing, { now: T + STEP }), 'NOT_CLEANABLE');
  });

  it('满足条件后进入已关闭终态并记录原因', () => {
    const room = offlinedWaitingRoom();
    const now = BASE_TIME + STEP * 2 + WAITING_ROOM_RECLAIM_MS;
    const result = closeRoom(room, { now });
    const state = expectOk(result);
    expect(state.status).toBe('closed');
    expect(state.closedAt).toBe(now);
    expect(result.ok && result.events).toEqual([
      { type: 'room_closed', reason: 'waiting_empty_timeout' },
    ]);
    expectFail(closeRoom(state, { now: now + STEP }), 'NOT_CLEANABLE');
  });

  it('已结束房间超过保留期后可以关闭', () => {
    const finished = finishedRoom();
    const now = T + STEP + FINISHED_ROOM_RETENTION_MS;
    const state = expectOk(closeRoom(finished, { now }));
    expect(state.status).toBe('closed');
    expect(state.finishedAt).toBe(T + STEP);
  });

  it('再来一局后的等待房间不再按已结束房间回收', () => {
    const finished = finishedRoom();
    const waiting = expectOk(
      startRematch(finished, { actorPlayerId: 'p1', now: T + STEP * 2 }),
    );
    expect(
      getRoomCleanupEligibility(waiting, T + STEP * 2 + FINISHED_ROOM_RETENTION_MS).reason,
    ).toBe('active');
  });
});

describe('对局记录保留', () => {
  it('没有对局记录时没有保留期限', () => {
    expect(getGameRecordRetention(createWaitingRoom(2), BASE_TIME)).toEqual({
      dueAt: null,
      expired: false,
    });
  });

  it('正常结束与废弃对局都按 90 天保留', () => {
    const finished = finishedRoom();
    const endedAt = T + STEP;
    expect(GAME_RECORD_RETENTION_MS).toBe(90 * 24 * 60 * 60 * 1000);
    const retention = getGameRecordRetention(finished, endedAt + STEP);
    expect(retention.dueAt).toBe(endedAt + GAME_RECORD_RETENTION_MS);
    expect(retention.expired).toBe(false);
    expect(
      getGameRecordRetention(finished, endedAt + GAME_RECORD_RETENTION_MS).expired,
    ).toBe(true);

    const waiting = createWaitingRoom(2);
    const left = expectOk(leaveRoom(waiting, { playerId: 'p2', now: BASE_TIME + STEP }));
    const dissolved = expectOk(leaveRoom(left, { playerId: 'p1', now: BASE_TIME + STEP * 2 }));
    expect(dissolved.lastGame).toBeNull();
  });
});
