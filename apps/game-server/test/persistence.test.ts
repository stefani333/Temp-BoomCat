import { describe, expect, it } from 'vitest';
import { generateAuthoritativeSeed } from '../src/game/seed';
import { generateRoomCode } from '../src/common/id';
import { toApiError } from '../src/common/errors';
import { MemoryStore } from '../src/persistence/memory-store';
import { StaleRoomVersionError } from '../src/persistence/types';
import { errorAck } from '../src/realtime/protocol';

const baseRoom = {
  id: '5a6b7c8d-1111-4111-8111-111111111111',
  code: 'ABC234',
  status: 'waiting',
  hostPlayerId: null,
  targetPlayerCount: 2,
  roomVersion: 0,
  snapshot: { schemaVersion: 1, roomId: '5a6b7c8d-1111-4111-8111-111111111111', state: {} },
  createdAt: 1,
  updatedAt: 1,
  waitingStartedAt: 1,
  waitingEmptySince: null,
  finishedAt: null,
  dissolvedAt: null,
  closedAt: null,
  voteDeadlineAt: null,
  recoveryError: null,
};

describe('权威随机种子', () => {
  it('覆盖无符号 32 位上下边界', () => {
    expect(generateAuthoritativeSeed(() => Buffer.from([0, 0, 0, 0]))).toBe(0);
    expect(generateAuthoritativeSeed(() => Buffer.from([255, 255, 255, 255]))).toBe(4_294_967_295);
    expect(generateAuthoritativeSeed(() => Buffer.from([1, 0, 0, 0]))).toBe(16_777_216);
  });

  it('随机源长度错误时拒绝生成，不静默回退', () => {
    expect(() => generateAuthoritativeSeed(() => Buffer.alloc(3))).toThrow('4 字节');
  });
});

describe('房间号生成', () => {
  it('始终为六位且排除易混淆字符，并混合字母与数字', () => {
    for (let index = 0; index < 200; index += 1) {
      const code = generateRoomCode();
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
      expect(/[A-Z]/.test(code)).toBe(true);
      expect(/[0-9]/.test(code)).toBe(true);
    }
  });
});

describe('持久化事务语义（内存实现）', () => {
  it('版本条件更新拒绝过期写入', async () => {
    const store = new MemoryStore();
    await store.transaction(async tx => tx.insertRoom(baseRoom));
    const record = await store.findRoom(baseRoom.id);
    if (!record) throw new Error('room missing');
    await expect(
      store.transaction(async tx => tx.updateRoom({ ...record, roomVersion: 1 }, 5))
    ).rejects.toBeInstanceOf(StaleRoomVersionError);
  });

  it('动作记录按 (game, player, reqId) 唯一，重复写入返回 false', async () => {
    const store = new MemoryStore();
    const action = {
      gameId: 'game-1',
      roomId: baseRoom.id,
      playerId: 'player-1',
      reqId: 'request-001',
      actionType: 'DRAW_CARD',
      stateVersion: 3,
      resultCode: 'OK',
      actionPayload: {},
      result: { stateVersion: 4 },
    };
    expect(await store.insertAction(action)).toBe(true);
    expect(await store.insertAction(action)).toBe(false);
  });

  it('版本冲突对外返回可重同步的客户端错误码', async () => {
    const store = new MemoryStore();
    await store.transaction(async tx => tx.insertRoom(baseRoom));
    const record = await store.findRoom(baseRoom.id);
    if (!record) throw new Error('room missing');

    const conflict = await store
      .transaction(async tx => tx.updateRoom({ ...record, roomVersion: 1 }, 5))
      .catch((error: unknown) => error);
    expect(conflict).toBeInstanceOf(StaleRoomVersionError);

    expect(errorAck(conflict, 'req-1')).toMatchObject({
      ok: false,
      code: 'STALE_ROOM_VERSION',
      resyncRequired: true,
    });
    expect(toApiError(conflict, 'req-1')).toEqual({
      code: 'STALE_ROOM_VERSION',
      message: '房间数据已更新，请重新同步',
      requestId: 'req-1',
      retryable: false,
      resyncRequired: true,
    });
    if (conflict instanceof StaleRoomVersionError) {
      expect(conflict.httpStatus).toBe(409);
      expect(conflict.expected).toBe(5);
      expect(conflict.actual).toBe(0);
    }
  });
});
