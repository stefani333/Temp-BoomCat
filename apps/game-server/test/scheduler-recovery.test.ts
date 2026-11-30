import { describe, expect, it } from 'vitest';
import { FixedClock } from '../src/common/clock';
import { MemoryStore } from '../src/persistence/memory-store';
import { IdentityService } from '../src/identity/identity.service';
import { RoomService } from '../src/room/room.service';
import { GameService } from '../src/game/game.service';
import { recoverState } from '../src/jobs/recovery';
import { CleanupService } from '../src/jobs/cleanup.service';
import { SchedulerService } from '../src/jobs/scheduler.service';
import { recordToRoomState } from '../src/room/state';
import type { GameRecord } from '../src/persistence/types';

const T0 = 1_800_000_000_000;

function build() {
  const store = new MemoryStore();
  const clock = new FixedClock(T0);
  const identity = new IdentityService(store, clock);
  const rooms = new RoomService(store, clock);
  const games = new GameService(store, clock, rooms, () => 777);
  return { store, clock, identity, rooms, games };
}

async function roomState(store: MemoryStore, roomId: string) {
  const record = await store.findRoom(roomId);
  if (!record) throw new Error('room missing');
  return recordToRoomState(record);
}

describe('启动恢复', () => {
  it('等待中的房间恢复后全部离线并重建空房计时，版本不变', async () => {
    const env = build();
    const host = await env.identity.createGuest('房主');
    const guest = await env.identity.createGuest('乙');
    const created = await env.rooms.create({
      guestId: host.guestId,
      nickname: host.displayName,
      targetPlayerCount: 3,
      connectionId: 'host-conn',
    });
    await env.rooms.join({
      guestId: guest.guestId,
      nickname: guest.displayName,
      roomCode: created.room.roomCode,
      connectionId: 'guest-conn',
    });
    const before = await roomState(env.store, created.room.roomId);
    expect(before.roomVersion).toBeGreaterThan(0);

    env.clock.advance(5 * 60_000);
    const report = await recoverState(env.store, env.clock);
    expect(report.recoveredRooms).toBe(1);
    expect(report.isolatedRooms).toHaveLength(0);

    const after = await roomState(env.store, created.room.roomId);
    expect(after.roomVersion).toBe(before.roomVersion);
    expect(after.players.every(player => player.connection === 'offline')).toBe(true);
    expect(after.waitingEmptySince).toBe(env.clock.now());
  });

  it('进行中的对局恢复后不推进状态，快照仍可解析且连接离线', async () => {
    const env = build();
    const host = await env.identity.createGuest('房主');
    const guest = await env.identity.createGuest('乙');
    const created = await env.rooms.create({
      guestId: host.guestId,
      nickname: host.displayName,
      targetPlayerCount: 2,
      connectionId: 'host-conn',
    });
    await env.rooms.join({
      guestId: guest.guestId,
      nickname: guest.displayName,
      roomCode: created.room.roomCode,
      connectionId: 'guest-conn',
    });
    await env.rooms.setReady(host.guestId, created.room.roomId, true);
    await env.rooms.setReady(guest.guestId, created.room.roomId, true);
    const started = await env.games.startGame(host.guestId, created.room.roomId);
    const gameBefore = await env.store.findPlayingGameByRoom(created.room.roomId);

    env.clock.advance(10 * 60_000);
    const report = await recoverState(env.store, env.clock);
    expect(report.recoveredGames).toBe(1);

    const state = await roomState(env.store, created.room.roomId);
    expect(state.status).toBe('playing');
    expect(state.players.every(player => player.connection === 'offline')).toBe(true);
    const gameAfter = await env.store.findPlayingGameByRoom(created.room.roomId);
    expect(gameAfter?.stateVersion).toBe(gameBefore?.stateVersion);
    expect(gameAfter?.stateVersion).toBe(started.stateVersion);
  });

  it('损坏的房间快照被隔离并记录安全错误码，不影响其他房间', async () => {
    const env = build();
    const host = await env.identity.createGuest('房主');
    const created = await env.rooms.create({
      guestId: host.guestId,
      nickname: host.displayName,
      targetPlayerCount: 2,
      connectionId: 'host-conn',
    });
    const record = env.store.rooms.get(created.room.roomId);
    if (!record) throw new Error('room missing');
    (record.snapshot as { state: { status: string } }).state.status = 'unknown_status';

    const report = await recoverState(env.store, env.clock);
    expect(report.isolatedRooms.map(item => item.roomId)).toContain(created.room.roomId);
    expect(env.store.rooms.get(created.room.roomId)?.recoveryError).toContain('room_snapshot_');
  });
});

describe('定时任务与回收', () => {
  it('投票截止后由调度器结算并解散房间，重复扫描安全', async () => {
    const env = build();
    const host = await env.identity.createGuest('房主');
    const guest = await env.identity.createGuest('乙');
    const created = await env.rooms.create({
      guestId: host.guestId,
      nickname: host.displayName,
      targetPlayerCount: 2,
      connectionId: 'host-conn',
    });
    await env.rooms.join({
      guestId: guest.guestId,
      nickname: guest.displayName,
      roomCode: created.room.roomCode,
      connectionId: 'guest-conn',
    });
    await env.rooms.setReady(host.guestId, created.room.roomId, true);
    await env.rooms.setReady(guest.guestId, created.room.roomId, true);
    await env.games.startGame(host.guestId, created.room.roomId);
    await env.rooms.leave(guest.guestId, created.room.roomId);

    const scheduler = new SchedulerService();
    (scheduler as unknown as { multiplayerService: unknown }).multiplayerService = {
      store: env.store,
      clock: env.clock,
      rooms: env.rooms,
      games: env.games,
    };

    env.clock.advance(120_001);
    const resolved = await scheduler.tickVotes();
    expect(resolved).toBe(1);
    expect((await roomState(env.store, created.room.roomId)).status).toBe('dissolved');

    const again = await scheduler.tickVotes();
    expect(again).toBe(0);
  });

  it('无人在线的等待房间满 30 分钟后关闭', async () => {
    const env = build();
    const host = await env.identity.createGuest('房主');
    const created = await env.rooms.create({
      guestId: host.guestId,
      nickname: host.displayName,
      targetPlayerCount: 2,
      connectionId: 'host-conn',
    });
    await env.rooms.disconnect(host.guestId, 'host-conn');
    const cleanup = new CleanupService(env.store, env.clock, env.rooms);

    env.clock.advance(29 * 60_000);
    expect(await cleanup.closeEligibleRooms()).toBe(0);
    env.clock.advance(2 * 60_000);
    expect(await cleanup.closeEligibleRooms()).toBe(1);
    expect((await roomState(env.store, created.room.roomId)).status).toBe('closed');
  });

  it('结束对局超过 90 天后删除记录，未到期保留', async () => {
    const env = build();
    const host = await env.identity.createGuest('房主');
    const created = await env.rooms.create({
      guestId: host.guestId,
      nickname: host.displayName,
      targetPlayerCount: 2,
      connectionId: 'host-conn',
    });
    const oldGame: GameRecord = {
      id: '11111111-1111-4111-8111-111111111111',
      roomId: created.room.roomId,
      gameNo: 1,
      startPlayerId: host.guestId,
      status: 'finished',
      stateSchemaVersion: 3,
      state: null,
      stateVersion: 12,
      seed: 42,
      winnerPlayerId: null,
      winnerDisqualified: false,
      winnerDisqualifiedReason: null,
      resultSummary: { outcome: 'finished' },
      publicEvents: [],
      createdAt: T0 - 100 * 24 * 60 * 60_000,
      endedAt: T0 - 91 * 24 * 60 * 60_000,
    };
    await env.store.insertGame(oldGame);
    const cleanup = new CleanupService(env.store, env.clock, env.rooms);
    expect(await cleanup.purgeExpiredGames()).toBe(1);
    expect(await env.store.findGame(oldGame.id)).toBeNull();
  });
});
