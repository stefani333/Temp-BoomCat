import { describe, expect, it } from 'vitest';
import { FixedClock } from '../src/common/clock';
import { MemoryStore } from '../src/persistence/memory-store';
import { IdentityService } from '../src/identity/identity.service';
import { RoomService } from '../src/room/room.service';
import { GameService } from '../src/game/game.service';
import { recordToRoomState } from '../src/room/state';

const T0 = 1_800_000_000_000;

function setup(): {
  store: MemoryStore;
  clock: FixedClock;
  identity: IdentityService;
  rooms: RoomService;
  games: GameService;
} {
  const store = new MemoryStore();
  const clock = new FixedClock(T0);
  const identity = new IdentityService(store, clock);
  const rooms = new RoomService(store, clock);
  const games = new GameService(store, clock, rooms, () => 20_260_101);
  return { store, clock, identity, rooms, games };
}

async function createTwoPlayerRoom() {
  const env = setup();
  const host = await env.identity.createGuest('房主');
  const guest = await env.identity.createGuest('玩家乙');
  const created = await env.rooms.create({
    guestId: host.guestId,
    nickname: host.displayName,
    targetPlayerCount: 2,
    connectionId: 'conn-host',
  });
  const joined = await env.rooms.join({
    guestId: guest.guestId,
    nickname: guest.displayName,
    roomCode: created.room.roomCode,
    connectionId: 'conn-guest',
  });
  await env.rooms.setReady(host.guestId, created.room.roomId, true);
  await env.rooms.setReady(guest.guestId, created.room.roomId, true);
  return { ...env, host, guest, roomId: created.room.roomId, code: created.room.roomCode, joined };
}

async function roomState(store: MemoryStore, roomId: string) {
  const record = await store.findRoom(roomId);
  if (!record) throw new Error('room missing');
  return recordToRoomState(record);
}

/** 测试用机器人：只抽牌，遇到待处理提示按最小合法动作响应。 */
function nextBotAction(state: Record<string, any>): { playerId: string; action: Record<string, unknown> } | null {
  const pending = state.pending;
  if (pending) {
    const hand = (state.players as Array<{ id: string; hand: Array<{ id: string; type: string }> }>)
      .find(player => player.id === pending.sourcePlayerId)?.hand ?? [];
    switch (pending.awaiting) {
      case 'counter':
        return {
          playerId: pending.counterQueue[0],
          action: { type: 'RESPOND_COUNTER', useNope: false },
        };
      case 'favorGive': {
        const targetId = pending.targetPlayerId;
        const target = (state.players as Array<{ id: string; hand: Array<{ id: string }> }>)
          .find(player => player.id === targetId);
        if (!target?.hand[0]) return null;
        return {
          playerId: targetId,
          action: { type: 'CHOOSE_FAVOR_CARD', cardId: target.hand[0].id },
        };
      }
      case 'seeFutureAck':
        return { playerId: pending.sourcePlayerId, action: { type: 'ACK_SEE_FUTURE' } };
      case 'bombDecision':
        return {
          playerId: pending.sourcePlayerId,
          action: { type: 'RESOLVE_BOMB', useDefuse: hand.some(card => card.type === 'defuse') },
        };
      case 'bombInsert':
        return { playerId: pending.sourcePlayerId, action: { type: 'CHOOSE_BOMB_INSERT', index: 0 } };
      default:
        return null;
    }
  }
  if (!state.currentPlayerId) return null;
  return { playerId: state.currentPlayerId, action: { type: 'DRAW_CARD' } };
}

describe('多人联机房间与对局编排', () => {
  it('两个游客可创建、加入、准备并开局，房间与对局版本独立', async () => {
    const env = await createTwoPlayerRoom();
    const started = await env.games.startGame(env.host.guestId, env.roomId);

    expect(started.room.status).toBe('playing');
    expect(started.room.members).toHaveLength(2);
    expect(started.room.targetPlayerCount).toBe(2);
    expect(started.stateVersion).toBeGreaterThan(0);

    const record = await env.store.findRoom(env.roomId);
    expect(record?.status).toBe('playing');
    expect(record?.voteDeadlineAt).toBeNull();
    const serialized = JSON.stringify(record?.snapshot);
    expect(serialized).not.toContain('"seed"');
    expect(serialized).not.toContain('rngState');
    expect(serialized).not.toContain('drawPile');

    const game = await env.store.findPlayingGameByRoom(env.roomId);
    expect(game).not.toBeNull();
    expect(game?.seed).toBe(20_260_101);
    expect(game?.stateVersion).toBe(started.stateVersion);
  });

  it('动作按版本推进，重复 reqId 返回原结果且不重复结算', async () => {
    const env = await createTwoPlayerRoom();
    await env.games.startGame(env.host.guestId, env.roomId);
    const restored = await env.games.restorePlayingGame(env.roomId);
    if (!restored) throw new Error('game missing');
    const snapshot = restored.engine.snapshot() as Record<string, any>;
    const selected = nextBotAction(snapshot);
    if (!selected) throw new Error('no action');
    const base = snapshot.stateVersion as number;
    const reqId = 'action-0001';

    const first = await env.games.act(selected.playerId, env.roomId, reqId, base, selected.action);
    expect(first.duplicate).toBe(false);
    expect(first.stateVersion).toBeGreaterThan(base);

    const duplicate = await env.games.act(selected.playerId, env.roomId, reqId, base, selected.action);
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.stateVersion).toBe(first.stateVersion);

    await expect(
      env.games.act(selected.playerId, env.roomId, 'action-0002', base, selected.action)
    ).rejects.toMatchObject({ code: 'STALE_STATE' });
  });

  it('完整对局可由房间服务驱动到结束并写入结果', async () => {
    const env = await createTwoPlayerRoom();
    await env.games.startGame(env.host.guestId, env.roomId);

    let finished = false;
    for (let step = 0; step < 300 && !finished; step += 1) {
      const state = await roomState(env.store, env.roomId);
      if (state.status === 'finished') {
        finished = true;
        break;
      }
      const restored = await env.games.restorePlayingGame(env.roomId);
      if (!restored) break;
      const snapshot = restored.engine.snapshot() as Record<string, any>;
      const selected = nextBotAction(snapshot);
      if (!selected) break;
      const ack = await env.games.act(
        selected.playerId,
        env.roomId,
        `bot-step-${String(step).padStart(4, '0')}`,
        snapshot.stateVersion as number,
        selected.action
      );
      if (ack.finished) finished = true;
    }

    expect(finished).toBe(true);
    const state = await roomState(env.store, env.roomId);
    expect(state.status).toBe('finished');
    expect(state.lastGame?.outcome).toBe('finished');
    expect(state.lastGame?.winnerPlayerId).toBeTruthy();
    const game = await env.store.findLatestGameByRoom(env.roomId);
    expect(game?.status).toBe('finished');
    expect(game?.state).toBeNull();
    expect(game?.endedAt).not.toBeNull();
  });

  it('重赛保留座位与目标人数，并重置准备状态', async () => {
    const env = await createTwoPlayerRoom();
    await env.games.startGame(env.host.guestId, env.roomId);
    // 直接构造结束：通过解散投票废弃对局不覆盖正常结束路径，这里使用一局快速结束。
    let finished = false;
    for (let step = 0; step < 300 && !finished; step += 1) {
      const restored = await env.games.restorePlayingGame(env.roomId);
      if (!restored) break;
      const snapshot = restored.engine.snapshot() as Record<string, any>;
      const selected = nextBotAction(snapshot);
      if (!selected) break;
      const ack = await env.games.act(
        selected.playerId,
        env.roomId,
        `rematch-step-${String(step).padStart(4, '0')}`,
        snapshot.stateVersion as number,
        selected.action
      );
      finished = ack.finished;
    }
    expect(finished).toBe(true);

    const waiting = await env.rooms.rematch(env.host.guestId, env.roomId);
    expect(waiting.status).toBe('waiting');
    expect(waiting.targetPlayerCount).toBe(2);
    expect(waiting.members.map(member => member.joinSequence)).toEqual([1, 2]);
    expect(waiting.members.every(member => !member.isReady)).toBe(true);
    expect(waiting.lastGame).not.toBeNull();
  });

  it('对局中离开触发解散投票，超时后废弃对局并解散房间', async () => {
    const env = await createTwoPlayerRoom();
    await env.games.startGame(env.host.guestId, env.roomId);

    const voting = await env.rooms.leave(env.guest.guestId, env.roomId);
    expect(voting.status).toBe('voting');
    expect(voting.vote).not.toBeNull();

    env.clock.advance(120_001);
    const dissolved = await env.rooms.resolveVoteTimeout(env.roomId);
    expect(dissolved?.status).toBe('dissolved');

    const game = await env.store.findLatestGameByRoom(env.roomId);
    expect(game?.status).toBe('abandoned');
    expect(game?.state).toBeNull();
  });

  it('解散投票全员同意后立即解散，无需等待超时', async () => {
    const env = await createTwoPlayerRoom();
    await env.games.startGame(env.host.guestId, env.roomId);
    const voting = await env.rooms.leave(env.guest.guestId, env.roomId);
    expect(voting.status).toBe('voting');

    const dissolved = await env.rooms.castVote(env.host.guestId, env.roomId, 'approve');
    expect(dissolved.status).toBe('dissolved');
    const game = await env.store.findLatestGameByRoom(env.roomId);
    expect(game?.status).toBe('abandoned');
  });

  it('非房主不能开始游戏', async () => {
    const env = await createTwoPlayerRoom();
    await expect(env.games.startGame(env.guest.guestId, env.roomId)).rejects.toMatchObject({
      code: 'NOT_HOST',
    });
    expect((await roomState(env.store, env.roomId)).status).toBe('waiting');
  });

  it('重复创建房间对同一游客幂等返回原房间', async () => {
    const env = setup();
    const guest = await env.identity.createGuest('房主');
    const first = await env.rooms.create({
      guestId: guest.guestId,
      nickname: guest.displayName,
      targetPlayerCount: 3,
    });
    const second = await env.rooms.create({
      guestId: guest.guestId,
      nickname: guest.displayName,
      targetPlayerCount: 3,
    });
    expect(second.room.roomId).toBe(first.room.roomId);
    expect(second.room.roomCode).toBe(first.room.roomCode);
  });

  it('断线后房主转移，重连替换旧连接并恢复在线', async () => {
    const env = setup();
    const host = await env.identity.createGuest('房主');
    const guest = await env.identity.createGuest('玩家乙');
    const created = await env.rooms.create({
      guestId: host.guestId,
      nickname: host.displayName,
      targetPlayerCount: 3,
      connectionId: 'conn-host',
    });
    await env.rooms.join({
      guestId: guest.guestId,
      nickname: guest.displayName,
      roomCode: created.room.roomCode,
      connectionId: 'conn-guest',
    });

    const afterDisconnect = await env.rooms.disconnect(host.guestId, 'conn-host');
    expect(afterDisconnect?.ownerPlayerId).toBe(guest.guestId);

    const reconnected = await env.rooms.reconnect(guest.guestId, 'conn-guest-2');
    expect(reconnected?.members.find(member => member.playerId === guest.guestId)?.online).toBe(true);
  });
});
