import {
  castVote,
  createRoom,
  disconnectPlayer,
  getVoteView,
  joinRoom,
  leaveRoom,
  reconnectPlayer,
  removePlayer,
  resolveVoteTimeout,
  setReady,
  startDissolutionVote,
  startRematch,
  type CastVoteInput,
  type RoomEffect,
  type RoomError,
  type RoomEvent,
  type RoomState,
  type RoomTransitionResult,
  type VoteChoice,
  type VoteView,
} from '@bombcat/room-core';
import { AppError, appErrorFromCode } from '../common/errors';
import type { Clock } from '../common/clock';
import { generateRoomCode, newId } from '../common/id';
import type { GameRecord, RoomRecord, Store, TransactionContext } from '../persistence/types';
import { StaleRoomVersionError } from '../persistence/types';
import { describeStartBlock, recordToRoomState, stateToRoomRecord, toRoomView, type RoomView } from './state';

const ROOM_CODE_RETRIES = 5;

export interface RoomCreated {
  room: RoomView;
  playerId: string;
}

export interface RoomObserver {
  onRoomTransition(input: {
    room: RoomView;
    events: RoomEvent[];
    effects: RoomEffect[];
    changed: boolean;
  }): void | Promise<void>;
}

export interface CreateRoomCommand {
  guestId: string;
  nickname: string;
  targetPlayerCount: number;
  connectionId?: string;
}

export interface JoinRoomCommand {
  guestId: string;
  nickname: string;
  roomCode: string;
  connectionId?: string;
}

interface TransitionOutcome {
  state: RoomState;
  events: RoomEvent[];
  effects: RoomEffect[];
  changed: boolean;
}

/**
 * 房间业务服务：把 room-core 纯函数命令与持久化、串行事务、广播衔接起来。
 * 所有命令在数据库事务内执行；事务提交成功后才通知实时层。
 */
export class RoomService {
  private onClockChange?: (room: RoomView) => void;

  bindTurnClock(listener: (room: RoomView) => void): void {
    this.onClockChange = listener;
  }

  private observer: RoomObserver | null = null;

  constructor(
    private readonly store: Store,
    private readonly clock: Clock
  ) {}

  setObserver(observer: RoomObserver): void {
    this.observer = observer;
  }

  private now(): number {
    return this.clock.now();
  }

  private fail(error: RoomError): never {
    throw appErrorFromCode(error.code, error.detail || '房间操作失败');
  }

  private requireSuccess(result: RoomTransitionResult): TransitionOutcome {
    if (!result.ok) this.fail(result.error);
    return {
      state: result.state,
      events: result.events,
      effects: result.effects,
      changed: result.changed,
    };
  }

  private async requireRoom(tx: TransactionContext, roomId: string): Promise<RoomRecord> {
    const record = await tx.lockRoom(roomId);
    if (!record) {
      throw new AppError('ROOM_NOT_FOUND', '房间不存在或已关闭', { httpStatus: 404 });
    }
    return record;
  }

  private async requireRoomByCode(tx: TransactionContext, code: string): Promise<RoomRecord> {
    const record = await tx.lockRoomByCode(code.toUpperCase());
    if (!record) {
      throw new AppError('ROOM_NOT_FOUND', '房间不存在或已关闭', { httpStatus: 404 });
    }
    return record;
  }

  /** 房间转换落库；若领域层要求清空对局快照，同时把进行中对局收尾为结束或废弃。 */
  async persistTransition(
    tx: TransactionContext,
    record: RoomRecord,
    state: RoomState,
    effects: RoomEffect[]
  ): Promise<void> {
    await this.closeAbandonedGame(tx, record.id, state, effects);
    const next = stateToRoomRecord(state, record, this.now());
    await tx.updateRoom(next, record.roomVersion);
  }

  private async closeAbandonedGame(
    tx: TransactionContext,
    roomId: string,
    state: RoomState,
    effects: RoomEffect[]
  ): Promise<void> {
    const clear = effects.find((effect): effect is Extract<RoomEffect, { type: 'clear_game_snapshot' }> =>
      effect.type === 'clear_game_snapshot'
    );
    if (!clear) return;
    const game = await tx.findPlayingGameByRoom(roomId);
    if (!game || game.id !== clear.gameId) return;
    const summary = state.lastGame?.gameId === clear.gameId ? state.lastGame : null;
    const outcome = summary?.outcome ?? 'abandoned';
    const reason = summary?.reason ?? 'last_player_left';
    await this.finishGameRecord(tx, game, {
      status: outcome === 'finished' ? 'finished' : 'abandoned',
      winnerPlayerId: outcome === 'finished' ? (summary?.winnerPlayerId ?? null) : null,
      winnerDisqualified: summary?.winnerDisqualified ?? false,
      winnerDisqualifiedReason: summary?.winnerDisqualified ? 'disconnected' : null,
      resultSummary: {
        outcome,
        reason,
        winnerPlayerId: outcome === 'finished' ? (summary?.winnerPlayerId ?? null) : null,
        winnerDisqualified: summary?.winnerDisqualified ?? false,
        endedAt: summary?.endedAt ?? this.now(),
      },
      publicEvents: [],
      endedAt: summary?.endedAt ?? this.now(),
    });
  }

  private async finishGameRecord(
    tx: TransactionContext,
    game: GameRecord,
    patch: Parameters<TransactionContext['finishGame']>[1]
  ): Promise<void> {
    await tx.finishGame(game.id, patch);
  }

  /** 事务提交后把房间变化交给实时层；供对局服务在同一事务完成后复用。 */
  publishState(state: RoomState, events: RoomEvent[] = [], effects: RoomEffect[] = []): void {
    this.notify({ state, events, effects, changed: true }, this.now());
  }

  private notify(outcome: TransitionOutcome, now: number): void {
    if (!outcome.changed) return;
    const view = toRoomView(outcome.state, now);
    this.onClockChange?.(view);
    void this.observer?.onRoomTransition({
      room: view,
      events: outcome.events,
      effects: outcome.effects,
      changed: true,
    });
  }

  private view(state: RoomState): RoomView {
    return toRoomView(state, this.now());
  }

  /** 创建房间。房间号冲突时重新生成，最多重试 5 次。 */
  async create(command: CreateRoomCommand): Promise<RoomCreated> {
    const existing = await this.findActiveRoom(command.guestId);
    if (existing) {
      const state = recordToRoomState(existing);
      return { room: this.view(state), playerId: command.guestId };
    }
    let lastError: unknown;
    for (let attempt = 0; attempt < ROOM_CODE_RETRIES; attempt += 1) {
      const roomId = newId();
      const roomCode = generateRoomCode();
      const now = this.now();
      const result = createRoom({
        roomId,
        roomCode,
        hostPlayerId: command.guestId,
        hostNickname: command.nickname,
        targetPlayerCount: command.targetPlayerCount,
        now,
        ...(command.connectionId ? { connectionId: command.connectionId } : {}),
      });
      if (!result.ok) this.fail(result.error);
      const state = result.state;
      const record = stateToRoomRecord(state, { createdAt: now, updatedAt: now }, now);
      try {
        await this.store.transaction(async tx => {
          await tx.insertRoom(record);
        });
        this.notify(
          { state, events: result.events, effects: result.effects, changed: true },
          now
        );
        return { room: this.view(state), playerId: command.guestId };
      } catch (error) {
        lastError = error;
        if (!isUniqueViolation(error)) throw error;
      }
    }
    throw new AppError('ROOM_CREATE_FAILED', '房间创建失败，请稍后重试', {
      httpStatus: 503,
      retryable: true,
    });
  }

  /** 按房间号加入。已是成员时幂等返回当前房间，不重复分配座位。 */
  async join(command: JoinRoomCommand): Promise<RoomCreated> {
    const now = this.now();
    const outcome = await this.store.transaction(async tx => {
      const record = await this.requireRoomByCode(tx, command.roomCode);
      const state = recordToRoomState(record);
      if (state.players.some(player => player.playerId === command.guestId)) {
        if (command.connectionId) {
          const reconnected = reconnectPlayer(state, {
            playerId: command.guestId,
            connectionId: command.connectionId,
            now,
          });
          if (reconnected.ok) {
            if (reconnected.changed) await this.persistTransition(tx, record, reconnected.state, reconnected.effects);
            return {
              state: reconnected.state,
              events: reconnected.events,
              effects: reconnected.effects,
              changed: reconnected.changed,
            };
          }
        }
        return { state, events: [], effects: [], changed: false };
      }
      const connectionId = command.connectionId ?? `http:${newId()}`;
      const joined = joinRoom(state, {
        playerId: command.guestId,
        nickname: command.nickname,
        connectionId,
        now,
      });
      if (!joined.ok) this.fail(joined.error);
      let stateAfter = joined.state;
      let events = joined.events;
      const effects: RoomEffect[] = [...joined.effects];
      if (!command.connectionId) {
        // HTTP 加入没有长连接，落库后立即置为离线，等待 Socket 重连接管座位。
        const offline = disconnectPlayer(stateAfter, {
          playerId: command.guestId,
          connectionId,
          now,
        });
        if (offline.ok) {
          stateAfter = offline.state;
          events = [...events, ...offline.events];
          effects.push(...offline.effects);
        }
      }
      await this.persistTransition(tx, record, stateAfter, effects);
      return { state: stateAfter, events, effects, changed: true };
    });
    this.notify(outcome, now);
    return { room: this.view(outcome.state), playerId: command.guestId };
  }

  async setReady(guestId: string, roomId: string, ready: boolean): Promise<RoomView> {
    const now = this.now();
    const outcome = await this.store.transaction(async tx => {
      const record = await this.requireRoom(tx, roomId);
      const state = recordToRoomState(record);
      const result = this.requireSuccess(setReady(state, { playerId: guestId, ready, now }));
      if (result.changed) await this.persistTransition(tx, record, result.state, result.effects);
      return result;
    });
    this.notify(outcome, now);
    return this.view(outcome.state);
  }

  async leave(guestId: string, roomId: string): Promise<RoomView> {
    const now = this.now();
    const outcome = await this.store.transaction(async tx => {
      const record = await this.requireRoom(tx, roomId);
      const state = recordToRoomState(record);
      const result = this.requireSuccess(
        leaveRoom(state, { playerId: guestId, now, voteId: newId() })
      );
      if (result.changed) await this.persistTransition(tx, record, result.state, result.effects);
      return result;
    });
    this.notify(outcome, now);
    return this.view(outcome.state);
  }

  async removePlayer(actorId: string, roomId: string, targetPlayerId: string): Promise<RoomView> {
    const now = this.now();
    const outcome = await this.store.transaction(async tx => {
      const record = await this.requireRoom(tx, roomId);
      const state = recordToRoomState(record);
      const result = this.requireSuccess(
        removePlayer(state, { actorPlayerId: actorId, targetPlayerId, now })
      );
      if (result.changed) await this.persistTransition(tx, record, result.state, result.effects);
      return result;
    });
    this.notify(outcome, now);
    return this.view(outcome.state);
  }

  async rematch(guestId: string, roomId: string): Promise<RoomView> {
    const now = this.now();
    // 多人几乎同时点击再来一局：后到的事务可能因房间版本已被改写而冲突。
    // 重读后房间已是 waiting，startRematch 按幂等成功返回，不会产生第二次状态转换。
    let outcome: TransitionOutcome | null = null;
    for (let attempt = 0; attempt < 3 && !outcome; attempt += 1) {
      try {
        outcome = await this.store.transaction(async tx => {
          const record = await this.requireRoom(tx, roomId);
          const state = recordToRoomState(record);
          const result = this.requireSuccess(startRematch(state, { actorPlayerId: guestId, now }));
          if (result.changed) await this.persistTransition(tx, record, result.state, result.effects);
          return result;
        });
      } catch (error) {
        if (!(error instanceof StaleRoomVersionError) || attempt === 2) throw error;
      }
    }
    const settled = outcome as TransitionOutcome;
    this.notify(settled, now);
    return this.view(settled.state);
  }

  async startVote(guestId: string, roomId: string): Promise<RoomView> {
    const now = this.now();
    const outcome = await this.store.transaction(async tx => {
      const record = await this.requireRoom(tx, roomId);
      const state = recordToRoomState(record);
      const result = this.requireSuccess(
        startDissolutionVote(state, { actorPlayerId: guestId, voteId: newId(), now })
      );
      if (result.changed) await this.persistTransition(tx, record, result.state, result.effects);
      return result;
    });
    this.notify(outcome, now);
    return this.view(outcome.state);
  }

  async castVote(guestId: string, roomId: string, choice: VoteChoice): Promise<RoomView> {
    const now = this.now();
    const outcome = await this.store.transaction(async tx => {
      const record = await this.requireRoom(tx, roomId);
      const state = recordToRoomState(record);
      const input: CastVoteInput = {
        playerId: guestId,
        choice,
        now,
      };
      const result = castVote(state, input);
      if (!result.ok) this.fail(result.error);
      if (result.changed) await this.persistTransition(tx, record, result.state, result.effects);
      return result;
    });
    this.notify(outcome, now);
    return this.view(outcome.state);
  }

  /**
   * 处理已到期的解散投票。重复调用安全：投票结束后状态不再是 voting，
   * room-core 返回 NO_ACTIVE_VOTE，由调用方忽略。
   */
  async resolveVoteTimeout(roomId: string): Promise<RoomView | null> {
    const now = this.now();
    const outcome = await this.store.transaction<TransitionOutcome | null>(async tx => {
      const record = await tx.lockRoom(roomId);
      if (!record || record.status !== 'voting') return null;
      const state = recordToRoomState(record);
      const result = resolveVoteTimeout(state, { now });
      if (!result.ok) return null;
      if (result.changed) await this.persistTransition(tx, record, result.state, result.effects);
      return {
        state: result.state,
        events: result.events,
        effects: result.effects,
        changed: result.changed,
      };
    });
    if (!outcome) return null;
    this.notify(outcome, now);
    return this.view(outcome.state);
  }

  async disconnect(guestId: string, connectionId: string): Promise<RoomView | null> {
    const record = await this.findActiveRoom(guestId);
    if (!record) return null;
    const now = this.now();
    const outcome = await this.store.transaction(async tx => {
      const locked = await tx.lockRoom(record.id);
      if (!locked) return null;
      const state = recordToRoomState(locked);
      const result = disconnectPlayer(state, { playerId: guestId, connectionId, now });
      if (!result.ok) return null;
      if (result.changed) await this.persistTransition(tx, locked, result.state, result.effects);
      return {
        state: result.state,
        events: result.events,
        effects: result.effects,
        changed: result.changed,
      };
    });
    if (!outcome) return null;
    this.notify(outcome, now);
    return this.view(outcome.state);
  }

  async reconnect(guestId: string, connectionId: string): Promise<RoomView | null> {
    const record = await this.findActiveRoom(guestId);
    if (!record) return null;
    const now = this.now();
    const outcome = await this.store.transaction(async tx => {
      const locked = await tx.lockRoom(record.id);
      if (!locked) return null;
      const state = recordToRoomState(locked);
      const result = reconnectPlayer(state, { playerId: guestId, connectionId, now });
      if (!result.ok) return null;
      if (result.changed) await this.persistTransition(tx, locked, result.state, result.effects);
      return {
        state: result.state,
        events: result.events,
        effects: result.effects,
        changed: result.changed,
      };
    });
    if (!outcome) return null;
    this.notify(outcome, now);
    return this.view(outcome.state);
  }

  async findActiveRoom(guestId: string): Promise<RoomRecord | null> {
    const rooms = await this.store.listRoomsByGuest(guestId);
    return rooms.find(room => room.status !== 'closed' && room.status !== 'dissolved') ?? null;
  }

  async getRoom(roomId: string): Promise<RoomView | null> {
    const record = await this.store.findRoom(roomId);
    return record ? this.view(recordToRoomState(record)) : null;
  }

  async getRoomByCode(code: string): Promise<RoomView | null> {
    const record = await this.store.findRoomByCode(code.toUpperCase());
    return record ? this.view(recordToRoomState(record)) : null;
  }

  async getRoomForGuest(guestId: string, roomId: string): Promise<RoomView | null> {
    const record = await this.store.findRoom(roomId);
    if (!record) return null;
    const state = recordToRoomState(record);
    if (!state.players.some(player => player.playerId === guestId)) return null;
    return this.view(state);
  }

  async getVote(roomId: string): Promise<VoteView | null> {
    const record = await this.store.findRoom(roomId);
    if (!record) return null;
    return getVoteView(recordToRoomState(record), this.now());
  }

  /** 供前端展示开始游戏被阻塞的原因；不修改状态。 */
  async startBlockReason(roomId: string): Promise<string | null> {
    const record = await this.store.findRoom(roomId);
    return record ? describeStartBlock(recordToRoomState(record)) : '房间不存在';
  }
}

export function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { code?: unknown; message?: unknown; driverError?: { code?: unknown } };
  if (record.code === '23505' || record.driverError?.code === '23505') return true;
  return typeof record.message === 'string' && /已存在|duplicate key/i.test(record.message);
}
