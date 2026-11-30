import { GameEngine } from '@bombcat/game-core';
import { parseRoomSnapshot, restoreRoom, type RoomState } from '@bombcat/room-core';
import type { Clock } from '../common/clock';
import type { RoomRecord, Store } from '../persistence/types';
import { stateToRoomRecord } from '../room/state';

export interface RecoveryIssue {
  roomId: string;
  code: string;
}

export interface RecoveryReport {
  recoveredRooms: number;
  recoveredGames: number;
  isolatedRooms: RecoveryIssue[];
  finishedAt: number;
}

/**
 * 启动恢复：校验房间与对局快照，连接统一置为离线，非法数据隔离并记录安全错误码。
 * 恢复过程只归一并回写快照，不推进对局、不触发投票结算、不认为旧连接仍在线。
 */
export async function recoverState(store: Store, clock: Clock): Promise<RecoveryReport> {
  const now = clock.now();
  const rooms = await store.listRecoverableRooms();
  let recoveredRooms = 0;
  let recoveredGames = 0;
  const isolatedRooms: RecoveryIssue[] = [];

  for (const record of rooms) {
    const parsed = parseRoomSnapshot(record.snapshot);
    if (!parsed.ok || parsed.value.roomId !== record.id) {
      await markRecoveryError(store, record, `room_snapshot_${parsed.ok ? 'mismatch' : parsed.error.code}`, now);
      isolatedRooms.push({ roomId: record.id, code: 'INVALID_ROOM_SNAPSHOT' });
      continue;
    }
    if (parsed.value.state.roomVersion !== record.roomVersion) {
      await markRecoveryError(store, record, 'room_snapshot_version_mismatch', now);
      isolatedRooms.push({ roomId: record.id, code: 'ROOM_VERSION_MISMATCH' });
      continue;
    }
    const restored = restoreRoom(record.snapshot, { now });
    if (!restored.ok) {
      await markRecoveryError(store, record, `room_snapshot_${restored.error.code}`, now);
      isolatedRooms.push({ roomId: record.id, code: 'INVALID_ROOM_SNAPSHOT' });
      continue;
    }
    const state = restored.state;
    if (state.status === 'playing') {
      const game = await store.findPlayingGameByRoom(record.id);
      if (!game) {
        await markRecoveryError(store, record, 'missing_playing_game', now);
        isolatedRooms.push({ roomId: record.id, code: 'MISSING_PLAYING_GAME' });
        continue;
      }
      try {
        GameEngine.restore(game.state);
        recoveredGames += 1;
      } catch {
        await markRecoveryError(store, record, 'invalid_game_snapshot', now);
        isolatedRooms.push({ roomId: record.id, code: 'INVALID_GAME_SNAPSHOT' });
        continue;
      }
    }
    await persistRestored(store, record, state, now);
    recoveredRooms += 1;
  }

  return { recoveredRooms, recoveredGames, isolatedRooms, finishedAt: now };
}

async function persistRestored(
  store: Store,
  record: RoomRecord,
  state: RoomState,
  now: number
): Promise<void> {
  const next = stateToRoomRecord(state, record, now);
  await store.transaction(async tx => {
    const locked = await tx.lockRoom(record.id);
    if (!locked) return;
    await tx.updateRoom(next, locked.roomVersion);
  });
}

async function markRecoveryError(
  store: Store,
  record: RoomRecord,
  code: string,
  now: number
): Promise<void> {
  await store.transaction(async tx => {
    const locked = await tx.lockRoom(record.id);
    if (!locked) return;
    await tx.updateRoom(
      { ...locked, recoveryError: code.slice(0, 120), updatedAt: now },
      locked.roomVersion
    );
  });
}
