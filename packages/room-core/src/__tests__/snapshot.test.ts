import { describe, expect, it } from 'vitest';
import {
  createRoomSnapshot,
  finishGame,
  leaveRoom,
  parseRoomSnapshot,
  resolveVoteTimeout,
  restoreRoom,
  ROOM_SNAPSHOT_SCHEMA_VERSION,
  VOTE_DURATION_MS,
  closeRoom,
  disconnectPlayer,
  WAITING_ROOM_RECLAIM_MS,
  type RoomSnapshotV1,
  type RoomState,
} from '../index';
import {
  BASE_TIME,
  STEP,
  createReadyRoom,
  createWaitingRoom,
  expectOk,
  startPlaying,
  startVote,
} from './fixtures';

const T = BASE_TIME + STEP * 20;

function raw(state: RoomState): RoomSnapshotV1 {
  return JSON.parse(JSON.stringify(createRoomSnapshot(state)));
}

function collectKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, keys);
    return keys;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      keys.add(key);
      collectKeys(item, keys);
    }
  }
  return keys;
}

function finishedRoom(): RoomState {
  const playing = startPlaying(createReadyRoom(2), { now: T });
  return expectOk(finishGame(playing, { gameId: 'game-1', winnerPlayerId: 'p2', now: T + STEP }));
}

function dissolvedRoom(): RoomState {
  const waiting = createWaitingRoom(2);
  const left = expectOk(leaveRoom(waiting, { playerId: 'p2', now: BASE_TIME + STEP }));
  return expectOk(leaveRoom(left, { playerId: 'p1', now: BASE_TIME + STEP * 2 }));
}

function closedRoom(): RoomState {
  const waiting = createWaitingRoom(2);
  const offline = expectOk(disconnectPlayer(waiting, { playerId: 'p2', now: BASE_TIME + STEP }));
  const bothOffline = expectOk(disconnectPlayer(offline, { playerId: 'p1', now: BASE_TIME + STEP * 2 }));
  return expectOk(closeRoom(bothOffline, { now: BASE_TIME + STEP * 2 + WAITING_ROOM_RECLAIM_MS }));
}

describe('快照生成', () => {
  it('快照是深拷贝，修改快照不影响房间状态', () => {
    const room = createReadyRoom(3);
    const snapshot = createRoomSnapshot(room);
    snapshot.state.players[0]!.isReady = false;
    snapshot.state.players[0]!.nickname = '改动';
    expect(room.players[0]?.isReady).toBe(true);
    expect(room.players[0]?.nickname).toBe('房主');
    expect(snapshot.schemaVersion).toBe(ROOM_SNAPSHOT_SCHEMA_VERSION);
    expect(snapshot.roomId).toBe(room.roomId);
  });

  it('快照不含游戏 seed、随机状态、抽牌堆或游戏状态版本', () => {
    const snapshot = createRoomSnapshot(startPlaying(createReadyRoom(3), { now: T }));
    const keys = collectKeys(snapshot);
    for (const forbidden of ['seed', 'rngState', 'drawPile', 'removedPile', 'stateVersion', 'hand']) {
      expect(keys.has(forbidden)).toBe(false);
    }
    expect(keys.has('players')).toBe(true);
  });

  it('等待、对局、投票、结束、解散、关闭六种状态均可序列化', () => {
    const states = [
      createWaitingRoom(3),
      startPlaying(createReadyRoom(3), { now: T }),
      startVote(startPlaying(createReadyRoom(3), { now: T }), 'p1', T + STEP),
      finishedRoom(),
      dissolvedRoom(),
      closedRoom(),
    ];
    for (const state of states) {
      const parsed = parseRoomSnapshot(raw(state));
      expect(parsed.ok).toBe(true);
      if (parsed.ok) expect(parsed.value.state.status).toBe(state.status);
    }
  });
});

describe('快照解析拒绝非法数据', () => {
  function assertCode(input: unknown, code: string): void {
    const result = parseRoomSnapshot(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe(code);
  }

  it('缺少 Schema 版本、非法版本与未知版本被拒绝', () => {
    const snapshot = raw(createWaitingRoom(3)) as unknown as Record<string, unknown>;
    const noVersion = { ...snapshot };
    delete noVersion.schemaVersion;
    assertCode(noVersion, 'missing_schema_version');
    assertCode({ ...snapshot, schemaVersion: 0 }, 'invalid_schema_version');
    assertCode({ ...snapshot, schemaVersion: 1.5 }, 'invalid_schema_version');
    assertCode({ ...snapshot, schemaVersion: '1' }, 'invalid_schema_version');
    assertCode({ ...snapshot, schemaVersion: 2 }, 'unsupported_schema_version');
    assertCode({ ...snapshot, schemaVersion: 99 }, 'unsupported_schema_version');
  });

  it('非对象、未知字段、缺少房间字段与 roomId 不一致被拒绝', () => {
    assertCode(null, 'invalid_input');
    assertCode([], 'invalid_input');
    assertCode('snapshot', 'invalid_input');
    const snapshot = raw(createWaitingRoom(3)) as unknown as Record<string, unknown>;
    assertCode({ ...snapshot, extra: 1 }, 'unknown_field');
    assertCode({ ...snapshot, roomId: '' }, 'invalid_type');
    assertCode({ ...snapshot, roomId: 'room-2' }, 'state_contradiction');
    const noState = { ...snapshot };
    delete noState.state;
    assertCode(noState, 'missing_field');
    const state = snapshot.state as unknown as Record<string, unknown>;
    assertCode({ ...snapshot, state: { ...state, extra: 1 } }, 'unknown_field');
    assertCode({ ...snapshot, state: { ...state, status: 'unknown' } }, 'invalid_enum');
  });

  it('玩家字段、重复玩家、重复座位与重复 joinSequence 被拒绝', () => {
    const snapshot = raw(createWaitingRoom(3));
    const clone = () => JSON.parse(JSON.stringify(snapshot)) as RoomSnapshotV1;
    const cases: Array<(state: RoomSnapshotV1) => void> = [
      (state) => {
        delete (state.state.players[0] as unknown as Record<string, unknown>).nickname;
      },
      (state) => {
        (state.state.players[0] as unknown as Record<string, unknown>).extra = 1;
      },
      (state) => {
        state.state.players[1]!.playerId = 'p1';
      },
      (state) => {
        state.state.players[1]!.seat = 1;
      },
      (state) => {
        state.state.players[1]!.joinSequence = 1;
      },
      (state) => {
        state.state.players[1]!.connectionId = null;
      },
      (state) => {
        state.state.players[1]!.eliminated = true;
      },
      (state) => {
        state.state.players[2]!.seat = 9;
      },
      (state) => {
        state.state.players[0]!.nickname = '';
      },
    ];
    const expected = [
      'missing_field',
      'unknown_field',
      'duplicate_player',
      'duplicate_seat',
      'duplicate_join_sequence',
      'state_contradiction',
      'state_contradiction',
      'invalid_type',
      'invalid_enum',
    ];
    cases.forEach((mutate, index) => {
      const copy = clone();
      mutate(copy);
      assertCode(copy, expected[index] as string);
    });
  });

  it('房主引用不一致被拒绝', () => {
    const snapshot = raw(createWaitingRoom(3));
    assertCode({ ...snapshot, state: { ...snapshot.state, ownerPlayerId: 'p9' } }, 'invalid_owner');
    assertCode({ ...snapshot, state: { ...snapshot.state, ownerPlayerId: null } }, 'invalid_owner');
    const empty = raw(dissolvedRoom());
    assertCode({ ...empty, state: { ...empty.state, ownerPlayerId: 'p1' } }, 'invalid_owner');
  });

  it('状态矛盾被拒绝', () => {
    const waiting = raw(createWaitingRoom(2));
    const playing = raw(startPlaying(createReadyRoom(2), { now: T }));
    const voting = raw(startVote(startPlaying(createReadyRoom(2), { now: T }), 'p1', T + STEP));
    assertCode(
      { ...waiting, state: { ...waiting.state, status: 'playing' } },
      'state_contradiction',
    );
    assertCode(
      { ...playing, state: { ...playing.state, status: 'waiting' } },
      'state_contradiction',
    );
    assertCode({ ...voting, state: { ...voting.state, status: 'waiting', vote: null } }, 'state_contradiction');
    assertCode(
      { ...voting, state: { ...voting.state, vote: null } },
      'state_contradiction',
    );
    assertCode(
      { ...waiting, state: { ...waiting.state, players: [], nextJoinSequence: 2 } },
      'state_contradiction',
    );
    assertCode(
      { ...waiting, state: { ...waiting.state, status: 'finished', lastGame: null, finishedAt: BASE_TIME } },
      'state_contradiction',
    );
  });

  it('投票数据非法被拒绝', () => {
    const voting = raw(startVote(startPlaying(createReadyRoom(3), { now: T }), 'p1', T + STEP));
    const vote = voting.state.vote!;
    assertCode(
      { ...voting, state: { ...voting.state, vote: { ...vote, deadlineAt: vote.deadlineAt + 1 } } },
      'invalid_vote',
    );
    assertCode(
      {
        ...voting,
        state: {
          ...voting.state,
          vote: { ...vote, eligiblePlayerIds: vote.eligiblePlayerIds.filter((id) => id !== 'p1') },
        },
      },
      'invalid_vote',
    );
    assertCode(
      {
        ...voting,
        state: { ...voting.state, vote: { ...vote, ballots: [...vote.ballots, ...vote.ballots] } },
      },
      'invalid_vote',
    );
    assertCode(
      {
        ...voting,
        state: {
          ...voting.state,
          vote: { ...vote, eligiblePlayerIds: vote.eligiblePlayerIds.slice(0, 2) },
        },
      },
      'invalid_vote',
    );
    assertCode(
      {
        ...voting,
        state: { ...voting.state, vote: { ...vote, deadlineAt: vote.startedAt + VOTE_DURATION_MS + 1 } },
      },
      'invalid_vote',
    );
  });
});

describe('恢复房间', () => {
  it('恢复后所有连接一律置为离线，不认为重启前的连接仍然有效', () => {
    const playing = startPlaying(createReadyRoom(3), { now: T });
    const result = restoreRoom(raw(playing), { now: T + STEP * 10 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.normalizedConnections).toBe(true);
    expect(result.state.players.every((player) => player.connection === 'offline')).toBe(true);
    expect(result.state.players.every((player) => player.connectionId === null)).toBe(true);
    expect(result.state.roomVersion).toBe(playing.roomVersion);
    expect(result.state.status).toBe('playing');
    expect(result.state.currentGame?.gameId).toBe('game-1');
  });

  it('等待房间恢复后重新开始 30 分钟回收计时', () => {
    const waiting = createWaitingRoom(2);
    const now = T + STEP * 100;
    const result = restoreRoom(raw(waiting), { now });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.waitingEmptySince).toBe(now);
  });

  it('恢复保留绝对投票截止时间，可在重启后继续处理超时', () => {
    const voting = startVote(startPlaying(createReadyRoom(3), { now: T }), 'p1', T + STEP);
    const restored = restoreRoom(raw(voting), { now: T + STEP * 2 });
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.state.vote?.deadlineAt).toBe(voting.vote?.deadlineAt);
    expect(restored.state.vote?.ballots).toEqual(voting.vote?.ballots);
    const resolved = resolveVoteTimeout(restored.state, {
      now: (voting.vote?.deadlineAt ?? 0) + 1,
    });
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.state.status).toBe('dissolved');
      expect(resolved.state.lastVote?.status).toBe('expired');
    }
  });

  it('恢复保留上一局结果与胜者资格标记', () => {
    const finished = finishedRoom();
    const disconnected = expectOk(
      disconnectPlayer(finished, { playerId: 'p2', now: T + STEP * 2 }),
    );
    const restored = restoreRoom(raw(disconnected), { now: T + STEP * 3 });
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.state.lastGame).toEqual(disconnected.lastGame);
    expect(restored.state.lastGame?.winnerDisqualified).toBe(true);
    expect(restored.state.finishedAt).toBe(disconnected.finishedAt);
  });

  it('空玩家的已解散房间可以恢复', () => {
    const dissolved = dissolvedRoom();
    expect(dissolved.players).toEqual([]);
    const result = restoreRoom(raw(dissolved), { now: BASE_TIME + STEP * 3 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.status).toBe('dissolved');
    expect(result.state.ownerPlayerId).toBeNull();
    expect(parseRoomSnapshot(createRoomSnapshot(result.state)).ok).toBe(true);
  });

  it('恢复后的状态可以再次生成通过校验的快照', () => {
    const states = [
      createWaitingRoom(3),
      startPlaying(createReadyRoom(3), { now: T }),
      startVote(startPlaying(createReadyRoom(2), { now: T }), 'p1', T + STEP),
      finishedRoom(),
      dissolvedRoom(),
      closedRoom(),
    ];
    for (const state of states) {
      const restored = restoreRoom(raw(state), { now: T + STEP * 50 });
      expect(restored.ok).toBe(true);
      if (!restored.ok) continue;
      const reparsed = parseRoomSnapshot(createRoomSnapshot(restored.state));
      expect(reparsed.ok).toBe(true);
    }
  });

  it('恢复非法快照时返回结构错误且不修改输入对象', () => {
    const snapshot = raw(createWaitingRoom(2));
    const tampered = { ...snapshot, state: { ...snapshot.state, status: 'playing' } };
    const before = JSON.parse(JSON.stringify(tampered));
    const result = restoreRoom(tampered, { now: BASE_TIME });
    expect(result.ok).toBe(false);
    expect(tampered).toEqual(before);
  });

  it('恢复时间非法时拒绝', () => {
    const snapshot = raw(createWaitingRoom(2));
    const result = restoreRoom(snapshot, { now: Number.NaN });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('invalid_time');
  });
});
