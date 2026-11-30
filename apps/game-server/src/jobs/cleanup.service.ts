import {
  GAME_RECORD_RETENTION_MS,
  closeRoom,
  getRoomCleanupEligibility,
} from '@bombcat/room-core';
import type { Clock } from '../common/clock';
import type { Store } from '../persistence/types';
import type { RoomService } from '../room/room.service';
import { recordToRoomState } from '../room/state';

export interface CleanupReport {
  closedRooms: number;
  deletedGames: number;
}

/** 房间回收与对局记录保留。只关闭/删除已经满足 room-core 领域条件的对象。 */
export class CleanupService {
  constructor(
    private readonly store: Store,
    private readonly clock: Clock,
    private readonly rooms: RoomService
  ) {}

  async closeEligibleRooms(now: number = this.clock.now()): Promise<number> {
    const candidates = await this.store.listCleanupCandidateRooms();
    let closed = 0;
    for (const candidate of candidates) {
      const candidateState = (() => {
        try {
          return recordToRoomState(candidate);
        } catch {
          return null;
        }
      })();
      if (!candidateState) continue;
      if (!getRoomCleanupEligibility(candidateState, now).eligible) continue;
      const result = await this.store.transaction(async tx => {
        const record = await tx.lockRoom(candidate.id);
        if (!record) return null;
        const state = recordToRoomState(record);
        const closedResult = closeRoom(state, { now });
        if (!closedResult.ok) return null;
        await this.rooms.persistTransition(tx, record, closedResult.state, closedResult.effects);
        return {
          state: closedResult.state,
          events: closedResult.events,
          effects: closedResult.effects,
        };
      });
      if (result) {
        this.rooms.publishState(result.state, result.events, result.effects);
        closed += 1;
      }
    }
    return closed;
  }

  /** 正常结束与废弃对局保留 90 天；删除按 ended_at 截止时间执行，返回删除数量。 */
  async purgeExpiredGames(now: number = this.clock.now()): Promise<number> {
    const before = now - GAME_RECORD_RETENTION_MS;
    return this.store.deleteExpiredGames(before);
  }

  async runOnce(now: number = this.clock.now()): Promise<CleanupReport> {
    const closedRooms = await this.closeEligibleRooms(now);
    const deletedGames = await this.purgeExpiredGames(now);
    return { closedRooms, deletedGames };
  }
}
