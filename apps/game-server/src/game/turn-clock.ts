import type { GameView } from '@bombcat/game-core';
import type { RoomView } from '../room/state';
import type { Clock } from '../common/clock';

export interface TurnClock {
  gameId: string;
  turnNumber: number;
  playerId: string;
  stateVersion: number;
  remainingMs: number;
  deadlineAt: number | null;
}

type Entry = TurnClock & { pending: boolean; roomVersion: number };

// 单实例服务的回合时钟。等待重连时不保留定时任务，房间关闭即释放。
export class TurnClocks {
  private readonly entries = new Map<string, Entry>();
  constructor(private readonly clock: Clock) {}

  update(room: RoomView, view: GameView) {
    if (view.phase !== 'playing' || !view.currentPlayerId || room.status !== 'playing') return;
    const previous = this.entries.get(room.roomId);
    if (previous && (previous.roomVersion > room.roomVersion ||
        (previous.gameId === view.gameId && previous.stateVersion > view.stateVersion))) return;
    const sameTurn = previous && previous.gameId === view.gameId &&
      previous.turnNumber === view.turnNumber && previous.playerId === view.currentPlayerId;
    this.entries.set(room.roomId, {
      gameId: view.gameId, playerId: view.currentPlayerId, turnNumber: view.turnNumber,
      stateVersion: view.stateVersion, roomVersion: room.roomVersion,
      remainingMs: sameTurn ? previous.remainingMs : 30_000,
      deadlineAt: sameTurn ? previous.deadlineAt : null,
      pending: !!view.pending || !view.drawPileCount,
    });
    this.roomChanged(room);
  }

  roomChanged(room: RoomView) {
    const entry = this.entries.get(room.roomId);
    if (!entry || room.roomVersion < entry.roomVersion) return;
    if (room.status !== 'playing' && room.status !== 'voting') {
      this.entries.delete(room.roomId);
      return;
    }
    entry.roomVersion = room.roomVersion;
    const active = room.status === 'playing' && !entry.pending &&
      room.members.some(m => m.playerId === entry.playerId && m.online && !m.eliminated);
    if (active) entry.deadlineAt ??= this.clock.now() + entry.remainingMs;
    else if (entry.deadlineAt !== null) {
      entry.remainingMs = Math.max(0, entry.deadlineAt - this.clock.now());
      entry.deadlineAt = null;
    }
  }

  read(roomId: string): TurnClock | undefined {
    const entry = this.entries.get(roomId);
    if (!entry) return;
    const { gameId, playerId, stateVersion, turnNumber, deadlineAt, remainingMs } = entry;
    return { gameId, playerId, stateVersion, turnNumber, deadlineAt, remainingMs };
  }

  *due() {
    for (const [roomId, entry] of this.entries) {
      if (entry.deadlineAt !== null && entry.deadlineAt <= this.clock.now()) {
        yield { roomId, ...entry };
      }
    }
  }
}
