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

describe('普通回合计时', () => {
  async function duel() {
    const env = build();
    const host = await env.identity.createGuest('甲');
    const guest = await env.identity.createGuest('乙');
    const { room } = await env.rooms.create({
      guestId: host.guestId, nickname: '玩家甲', targetPlayerCount: 2, connectionId: 'a',
    });
    await env.rooms.join({ guestId: guest.guestId, nickname: '玩家乙', roomCode: room.roomCode, connectionId: 'b' });
    const id = room.roomId;
    await env.rooms.setReady(host.guestId, id, true);
    await env.rooms.setReady(guest.guestId, id, true);
    const start = await env.games.startGame(host.guestId, id);
    return { ...env, id, a: host.guestId, b: guest.guestId, version: start.stateVersion };
  }

  it('同步不重置时间，截止前不抽牌，重复扫描只提交一次', async () => {
    const { games, clock, id, a, version } = await duel();
    clock.advance(29_999);
    await games.expireTurns();
    const before = await games.currentView(a, id);
    expect(before?.stateVersion).toBe(version);
    expect(before?.view.turnClock?.deadlineAt).toBe(T0 + 30_000);
    clock.advance(1);
    await expect(games.act(a, id, 'late', version, { type: 'DRAW_CARD' })).rejects.toMatchObject({ code: 'STALE_STATE' });
    await games.expireTurns();
    await games.expireTurns();
    const after = await games.currentView(a, id);
    expect(after?.stateVersion).toBe(version + 1);
    expect(after?.view.drawPileCount).toBe(before!.view.drawPileCount - 1);
  });

  it('投票和当前玩家断线期间不抽牌，恢复后保留剩余秒数', async () => {
    const { rooms, games, clock, id, a, b, version } = await duel();
    clock.advance(12_000);
    await rooms.startVote(a, id);
    clock.advance(40_000);
    await games.expireTurns();
    await rooms.castVote(b, id, 'reject');
    expect(games.turns.read(id)?.deadlineAt).toBe(clock.now() + 18_000);
    await rooms.disconnect(a, 'a');
    clock.advance(90_000);
    await games.expireTurns();
    expect((await games.currentView(a, id))?.stateVersion).toBe(version);
    await rooms.reconnect(a, 'new');
    expect(games.turns.read(id)?.deadlineAt).toBe(clock.now() + 18_000);
  });
});
