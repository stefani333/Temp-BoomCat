import { describe, expect, it } from 'vitest';
import { GameEngine } from '../engine';
import { getGameView } from '../view';

const HOST = 'guest-7f3c2a1e';
const SECOND = 'guest-2b9d4c6a';

describe('多人联机甲席位身份', () => {
  it('允许服务端指定房主玩家 ID，并与房间座位保持一致', () => {
    const engine = GameEngine.createRoom({
      targetPlayerCount: 2,
      seed: 1234,
      roomId: 'room-1',
      hostName: '房主',
      hostPlayerId: HOST,
    });
    expect(engine.apply({ type: 'JOIN_ROOM', playerId: SECOND, name: '玩家乙', isBot: false })).toEqual({
      ok: true,
    });

    const hostView = getGameView(engine, HOST);
    expect(hostView.myPlayerId).toBe(HOST);
    expect(hostView.players.map(player => player.id)).toEqual([HOST, SECOND]);
    expect(hostView.isHost).toBe(true);
  });

  it('未指定房主 ID 时保持单机默认值 p1', () => {
    const engine = GameEngine.createRoom({ targetPlayerCount: 2, seed: 99 });
    expect(engine.snapshot().players[0]?.id).toBe('p1');
  });

  it('允许服务端指定持久化对局 ID', () => {
    const engine = GameEngine.createRoom({
      targetPlayerCount: 2,
      seed: 77,
      gameId: '0f6a2b1c-4d3e-4f5a-8b9c-0d1e2f3a4b5c',
    });
    expect(engine.snapshot().gameId).toBe('0f6a2b1c-4d3e-4f5a-8b9c-0d1e2f3a4b5c');
  });

  it('自定义房主 ID 经快照恢复后保持稳定', () => {
    const engine = GameEngine.createRoom({
      targetPlayerCount: 2,
      seed: 5,
      hostPlayerId: HOST,
      hostName: '房主',
    });
    const snapshot = engine.snapshot();
    const restored = GameEngine.restore({
      schemaVersion: 3,
      gameId: snapshot.gameId,
      roomId: snapshot.roomId,
      state: snapshot,
    });
    expect(restored.snapshot().players[0]?.id).toBe(HOST);
  });
});
