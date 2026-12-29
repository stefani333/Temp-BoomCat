import { TurnClocks, type TurnClock } from './turn-clock';
import {
  GameEngine,
  GameEngineRestoreError,
  SNAPSHOT_SCHEMA_VERSION,
  getGameView,
  type GameAction,
  type GameState,
  type GameView,
} from '@bombcat/game-core';
import {
  confirmGameStarted,
  createGameStartPlan,
  finishGame,
  markPlayerEliminated,
  type GameStartPlan,
  type RoomEffect,
  type RoomEvent,
  type RoomState,
} from '@bombcat/room-core';
import { AppError, appErrorFromCode } from '../common/errors';
import type { Clock } from '../common/clock';
import { newId } from '../common/id';
import type { GameRecord, Store, TransactionContext } from '../persistence/types';
import { recordToRoomState, toRoomView, type RoomView } from '../room/state';
import type { RoomService } from '../room/room.service';
import { generateAuthoritativeSeed } from './seed';
import type { RoomObserver } from '../room/room.service';

export interface PlayerGameView extends GameView {
  turnClock?: TurnClock;
  roomVersion: number;
  isSpectator: boolean;
  eliminated: boolean;
}

export interface GameObserver {
  onGameViews(input: {
    roomId: string;
    gameId: string;
    stateVersion: number;
    views: Array<{
      playerId: string;
      view: PlayerGameView;
      isSpectator: boolean;
      eliminated: boolean;
    }>;
  }): void | Promise<void>;
  onGameEnded(input: {
    roomId: string;
    gameId: string;
    stateVersion: number;
    result: unknown;
    publicEvents: Array<{ seq: number; kind: string; message: string }>;
    room: RoomView;
    views: Array<{ playerId: string; view: PlayerGameView }>;
  }): void | Promise<void>;
}

export interface ActionResultAck {
  stateVersion: number;
  duplicate: boolean;
  finished: boolean;
}

export interface StartGameOutcome {
  room: RoomView;
  stateVersion: number;
  gameId: string;
}

const CLIENT_ACTION_TYPES = new Set([
  'PLAY_CARD',
  'DRAW_CARD',
  'RESPOND_COUNTER',
  'CHOOSE_FAVOR_CARD',
  'RESOLVE_BOMB',
  'CHOOSE_BOMB_INSERT',
  'ACK_SEE_FUTURE',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 把客户端载荷转换为 game-core 动作；玩家身份一律由服务端连接绑定覆盖。 */
export function toGameAction(raw: unknown, playerId: string): GameAction {
  if (!isRecord(raw) || typeof raw.type !== 'string' || !CLIENT_ACTION_TYPES.has(raw.type)) {
    throw new AppError('INVALID_ACTION', '不支持的游戏动作', { httpStatus: 400 });
  }
  const type = raw.type;
  switch (type) {
    case 'PLAY_CARD': {
      if (!Array.isArray(raw.cardIds) || raw.cardIds.some(id => typeof id !== 'string')) {
        throw new AppError('INVALID_ACTION', 'cardIds 必须是非空字符串数组', { httpStatus: 400 });
      }
      const cardIds = raw.cardIds as string[];
      if (cardIds.length === 0) {
        throw new AppError('INVALID_ACTION', '至少选择一张卡牌', { httpStatus: 400 });
      }
      return {
        type,
        playerId,
        cardIds,
        ...(typeof raw.targetPlayerId === 'string' ? { targetPlayerId: raw.targetPlayerId } : {}),
        ...(typeof raw.namedCardName === 'string' ? { namedCardName: raw.namedCardName } : {}),
        ...(typeof raw.discardCardId === 'string' ? { discardCardId: raw.discardCardId } : {}),
      };
    }
    case 'DRAW_CARD':
      return { type, playerId };
    case 'RESPOND_COUNTER':
      if (typeof raw.useNope !== 'boolean') {
        throw new AppError('INVALID_ACTION', 'useNope 必须是布尔值', { httpStatus: 400 });
      }
      return { type, playerId, useNope: raw.useNope };
    case 'CHOOSE_FAVOR_CARD':
      if (typeof raw.cardId !== 'string') {
        throw new AppError('INVALID_ACTION', 'cardId 必须是字符串', { httpStatus: 400 });
      }
      return { type, playerId, cardId: raw.cardId };
    case 'RESOLVE_BOMB':
      if (typeof raw.useDefuse !== 'boolean') {
        throw new AppError('INVALID_ACTION', 'useDefuse 必须是布尔值', { httpStatus: 400 });
      }
      return { type, playerId, useDefuse: raw.useDefuse };
    case 'CHOOSE_BOMB_INSERT':
      if (!Number.isInteger(raw.index) || (raw.index as number) < 0) {
        throw new AppError('INVALID_ACTION', 'index 必须是非负整数', { httpStatus: 400 });
      }
      return { type, playerId, index: raw.index as number };
    case 'ACK_SEE_FUTURE':
      return { type, playerId };
    default:
      throw new AppError('INVALID_ACTION', '不支持的游戏动作', { httpStatus: 400 });
  }
}

function engineFromRecord(game: GameRecord): GameEngine {
  try {
    return GameEngine.restore(game.state);
  } catch (error) {
    if (error instanceof GameEngineRestoreError) {
      throw new AppError('INTERNAL_ERROR', `对局快照校验失败：${error.code}`, { httpStatus: 500 });
    }
    throw error;
  }
}

/**
 * 服务端权威对局编排。
 * 开局：room-core 计划 → 服务端密码学种子 → game-core 建房 → 同一事务落库 → 确认房间开局。
 * 动作：数据库幂等 → 版本校验 → game-core 结算 → 快照/动作记录/房间状态同事务提交 → 事务后广播。
 */
export class GameService {
  private observer: GameObserver | null = null;

  constructor(
    private readonly store: Store,
    private readonly clock: Clock,
    private readonly rooms: RoomService,
    private readonly seedFactory: () => number = generateAuthoritativeSeed
  ) {
    this.turns = new TurnClocks(clock);
    rooms.bindTurnClock(room => this.turns.roomChanged(room));
  }

  readonly turns: TurnClocks;

  async expireTurns(): Promise<void> {
    for (const turn of this.turns.due()) {
      try {
        await this.act(turn.playerId, turn.roomId, newId(), turn.stateVersion, { type: 'DRAW_CARD' }, turn);
      } catch (error) {
        // 玩家抢先操作、投票、断线均可能使本次任务过期。存储故障留待下轮重试。
        if (!(error instanceof AppError)) console.error('自动抽牌失败', turn.gameId, turn.turnNumber);
      }
    }
  }

  setObserver(observer: GameObserver): void {
    this.observer = observer;
  }

  private now(): number {
    return this.clock.now();
  }

  private failRoom(error: { code: string; detail: string }): never {
    throw appErrorFromCode(error.code, error.detail || '房间操作失败');
  }

  async startGame(guestId: string, roomId: string): Promise<StartGameOutcome> {
    const now = this.now();
    const committed = await this.store.transaction(async tx => {
      const record = await tx.lockRoom(roomId);
      if (!record) {
        throw new AppError('ROOM_NOT_FOUND', '房间不存在或已关闭', { httpStatus: 404 });
      }
      const roomState = recordToRoomState(record);
      const planResult = createGameStartPlan(roomState, { actorPlayerId: guestId, now });
      if (!planResult.ok) this.failRoom(planResult.error);
      const plan = planResult.plan;

      const seed = this.seedFactory();
      const gameId = newId();
      const engine = this.createEngine(roomState, plan, seed, gameId);
      const snapshot = engine.snapshot();

      const confirmed = confirmGameStarted(roomState, { plan, gameId, now });
      if (!confirmed.ok) this.failRoom(confirmed.error);

      const gameRecord: GameRecord = {
        id: gameId,
        roomId,
        gameNo: plan.gameNo,
        startPlayerId: plan.startPlayerId,
        status: 'playing',
        stateSchemaVersion: SNAPSHOT_SCHEMA_VERSION,
        state: {
          schemaVersion: SNAPSHOT_SCHEMA_VERSION,
          gameId: snapshot.gameId,
          roomId: snapshot.roomId,
          state: snapshot,
        },
        stateVersion: snapshot.stateVersion,
        seed,
        winnerPlayerId: null,
        winnerDisqualified: false,
        winnerDisqualifiedReason: null,
        resultSummary: null,
        publicEvents: [],
        createdAt: now,
        endedAt: null,
      };
      await tx.insertGame(gameRecord);
      await this.rooms.persistTransition(tx, record, confirmed.state, confirmed.effects);
      return {
        engine,
        roomState: confirmed.state,
        events: confirmed.events,
        effects: confirmed.effects,
        gameId,
        stateVersion: snapshot.stateVersion,
        plan,
      };
    });

    this.rooms.publishState(committed.roomState, committed.events, committed.effects);
    await this.broadcastViews(
      committed.roomState,
      committed.roomState.roomId,
      committed.gameId,
      committed.stateVersion,
      committed.engine
    );
    return {
      room: toRoomView(committed.roomState, now),
      stateVersion: committed.stateVersion,
      gameId: committed.gameId,
    };
  }

  /** 内部建房：座位顺序与房间座位一致，准备、先手与开始均由服务端代为执行。 */
  private createEngine(
    roomState: RoomState,
    plan: GameStartPlan,
    seed: number,
    gameId: string
  ): GameEngine {
    const byId = new Map(roomState.players.map(player => [player.playerId, player]));
    const firstId = plan.playerOrder[0];
    const first = firstId ? byId.get(firstId) : undefined;
    if (!first) throw new AppError('INTERNAL_ERROR', '开局席位为空', { httpStatus: 500 });
    const engine = GameEngine.createRoom({
      targetPlayerCount: plan.targetPlayerCount,
      seed,
      roomId: plan.roomId,
      gameId,
      hostPlayerId: first.playerId,
      hostName: first.nickname,
    });
    for (const playerId of plan.playerOrder.slice(1)) {
      const player = byId.get(playerId);
      if (!player) throw new AppError('INTERNAL_ERROR', '开局玩家不在房间内', { httpStatus: 500 });
      const joined = engine.apply(
        { type: 'JOIN_ROOM', playerId, name: player.nickname, isBot: false },
        `setup:join:${gameId}:${playerId}`
      );
      if (!joined.ok) throw new AppError('INTERNAL_ERROR', '对局席位创建失败', { httpStatus: 500 });
    }
    for (const playerId of plan.playerOrder) {
      const ready = engine.apply(
        { type: 'SET_READY', playerId, ready: true },
        `setup:ready:${gameId}:${playerId}`
      );
      if (!ready.ok) throw new AppError('INTERNAL_ERROR', '对局准备状态初始化失败', { httpStatus: 500 });
    }
    const startPlayer = engine.apply(
      { type: 'SET_START_PLAYER', playerId: first.playerId, startPlayerId: plan.startPlayerId },
      `setup:start-player:${gameId}`
    );
    if (!startPlayer.ok) throw new AppError('INTERNAL_ERROR', '先手设置失败', { httpStatus: 500 });
    const started = engine.apply(
      { type: 'START_GAME', playerId: first.playerId },
      `setup:start:${gameId}`
    );
    if (!started.ok) throw new AppError('INTERNAL_ERROR', '对局启动失败', { httpStatus: 500 });
    return engine;
  }

  async act(
    guestId: string,
    roomId: string,
    reqId: string,
    baseStateVersion: number,
    rawAction: unknown,
    timeout?: TurnClock
  ): Promise<ActionResultAck> {
    const now = this.now();
    const action = toGameAction(rawAction, guestId);
    const committed = await this.store.transaction(async tx => {
      const record = await tx.lockRoom(roomId);
      if (!record) throw new AppError('ROOM_NOT_FOUND', '房间不存在或已关闭', { httpStatus: 404 });
      const roomState = recordToRoomState(record);
      const member = roomState.players.find(player => player.playerId === guestId);
      if (!member) throw new AppError('NOT_IN_ROOM', '你不在该房间内', { httpStatus: 403 });
      if (member.eliminated || member.isSpectator) {
        throw new AppError('SPECTATOR_FORBIDDEN', '已淘汰玩家不能执行游戏动作', { httpStatus: 403 });
      }
      if (roomState.status !== 'playing' || !roomState.currentGame) {
        throw new AppError('ROOM_LOCKED', '当前没有进行中的对局', { httpStatus: 409 });
      }
      const game = await tx.lockGame(roomState.currentGame.gameId);
      if (!game || game.status !== 'playing') {
        throw new AppError('ROOM_LOCKED', '当前对局已结束', { httpStatus: 409 });
      }

      const processed = await tx.findAction(game.id, guestId, reqId);
      if (processed) {
        const stored = isRecord(processed.result) ? processed.result : {};
        return {
          duplicate: true,
          finished: stored.finished === true,
          stateVersion: typeof stored.stateVersion === 'number' ? stored.stateVersion : game.stateVersion,
          roomState,
          engine: null,
          publicEvents: [],
          roomChanged: false,
          gameId: game.id,
          events: [] as RoomEvent[],
          effects: [] as RoomEffect[],
          resultSummary: null,
        };
      }
      if (!Number.isInteger(baseStateVersion) || baseStateVersion !== game.stateVersion) {
        throw new AppError('STALE_STATE', '状态已更新，请同步后重试', {
          httpStatus: 409,
          resyncRequired: true,
          retryable: true,
        });
      }

      const engine = engineFromRecord(game);
      const turn = this.turns.read(roomId);
      const expired = turn && turn.gameId === game.id && turn.stateVersion === game.stateVersion
        && turn.deadlineAt !== null && turn.deadlineAt <= this.now();
      if (timeout) {
        const state = engine.snapshot();
        if (!expired || timeout.gameId !== game.id || timeout.turnNumber !== state.turnNumber
          || timeout.deadlineAt !== turn.deadlineAt || state.pending || state.currentPlayerId !== guestId
          || member.connection !== 'online' || action.type !== 'DRAW_CARD') {
          throw new AppError('STALE_STATE', '回合计时已更新', { httpStatus: 409 });
        }
      } else if (expired && guestId === turn.playerId) {
        throw new AppError('STALE_STATE', '本回合已超时，正在抽牌', { httpStatus: 409 });
      }
      const result = engine.apply(action, reqId);
      if (!result.ok) {
        throw new AppError('INVALID_ACTION', result.error ?? '动作不合法', { httpStatus: 400 });
      }
      const snapshot = engine.snapshot();
      await tx.updateGameState(
        game.id,
        game.stateVersion,
        {
          schemaVersion: SNAPSHOT_SCHEMA_VERSION,
          gameId: snapshot.gameId,
          roomId: snapshot.roomId,
          state: snapshot,
        },
        snapshot.stateVersion
      );

      let nextRoom = roomState;
      const roomEvents: RoomEvent[] = [];
      const roomEffects: RoomEffect[] = [];
      for (const player of snapshot.players) {
        if (player.alive) continue;
        const roomPlayer = nextRoom.players.find(item => item.playerId === player.id);
        if (!roomPlayer || roomPlayer.eliminated) continue;
        const marked = markPlayerEliminated(nextRoom, {
          playerId: player.id,
          gameId: game.id,
          now,
        });
        if (!marked.ok) this.failRoom(marked.error);
        nextRoom = marked.state;
        roomEvents.push(...marked.events);
        roomEffects.push(...marked.effects);
      }

      let finished = false;
      let publicEvents: Array<{ seq: number; kind: string; message: string }> = [];
      let resultSummary: unknown = null;
      if (snapshot.phase === 'finished') {
        if (!snapshot.winnerPlayerId) {
          throw new AppError('INTERNAL_ERROR', '对局结束但缺少胜利者', { httpStatus: 500 });
        }
        const finishedRoom = finishGame(nextRoom, {
          gameId: game.id,
          winnerPlayerId: snapshot.winnerPlayerId,
          now,
        });
        if (!finishedRoom.ok) this.failRoom(finishedRoom.error);
        nextRoom = finishedRoom.state;
        roomEvents.push(...finishedRoom.events);
        roomEffects.push(...finishedRoom.effects);
        finished = true;
        publicEvents = snapshot.eventLog
          .filter(event => !event.privateTo)
          .map(event => ({ seq: event.seq, kind: event.kind, message: event.message }));
        resultSummary = nextRoom.lastGame;
        await tx.finishGame(game.id, {
          status: 'finished',
          winnerPlayerId: snapshot.winnerPlayerId,
          winnerDisqualified: nextRoom.lastGame?.winnerDisqualified ?? false,
          winnerDisqualifiedReason: nextRoom.lastGame?.winnerDisqualified ? 'disconnected' : null,
          resultSummary: (resultSummary ?? {}) as object,
          publicEvents,
          endedAt: now,
        });
      }

      const roomChanged = nextRoom.roomVersion !== roomState.roomVersion;
      if (roomChanged) {
        await this.rooms.persistTransition(tx, record, nextRoom, roomEffects);
      }

      await tx.insertAction({
        gameId: game.id,
        roomId,
        playerId: guestId,
        reqId,
        actionType: action.type,
        stateVersion: snapshot.stateVersion,
        resultCode: 'OK',
        actionPayload: action as unknown as object,
        result: { stateVersion: snapshot.stateVersion, finished } as object,
      });

      return {
        duplicate: false,
        finished,
        stateVersion: snapshot.stateVersion,
        roomState: nextRoom,
        engine,
        publicEvents,
        roomChanged,
        gameId: game.id,
        events: roomEvents,
        effects: roomEffects,
        resultSummary,
      };
    });

    if (committed.duplicate) {
      return {
        stateVersion: committed.stateVersion,
        duplicate: true,
        finished: committed.finished,
      };
    }
    if (committed.roomChanged) {
      this.rooms.publishState(committed.roomState, committed.events, committed.effects);
    }
    if (committed.finished) {
      await this.broadcastEnded(committed);
    } else if (committed.engine) {
      await this.broadcastViews(
        committed.roomState,
        roomId,
        committed.gameId,
        committed.stateVersion,
        committed.engine
      );
    }
    return {
      stateVersion: committed.stateVersion,
      duplicate: false,
      finished: committed.finished,
    };
  }

  async currentView(
    guestId: string,
    roomId: string
  ): Promise<{ view: PlayerGameView; stateVersion: number; roomVersion: number; gameId: string } | null> {
    const record = await this.store.findRoom(roomId);
    if (!record) return null;
    const roomState = recordToRoomState(record);
    const member = roomState.players.find(player => player.playerId === guestId);
    if (!member) return null;
    if (roomState.status !== 'playing' || !roomState.currentGame) return null;
    const game = await this.store.findGame(roomState.currentGame.gameId);
    if (!game || game.status !== 'playing') return null;
    const engine = engineFromRecord(game);
    const view = getGameView(engine, guestId);
    this.turns.update(toRoomView(roomState, this.now()), view);
    return {
      view: {
        ...view,
        turnClock: this.turns.read(roomId),
        roomVersion: roomState.roomVersion,
        isSpectator: member.isSpectator,
        eliminated: member.eliminated,
      },
      stateVersion: view.stateVersion,
      roomVersion: roomState.roomVersion,
      gameId: game.id,
    };
  }

  private async broadcastViews(
    roomState: RoomState,
    roomId: string,
    gameId: string,
    stateVersion: number,
    engine: GameEngine
  ): Promise<void> {
    const views = roomState.players.map(player => {
      const view = getGameView(engine, player.playerId);
      return {
        playerId: player.playerId,
        view: {
          ...view,
          roomVersion: roomState.roomVersion,
          isSpectator: player.isSpectator,
          eliminated: player.eliminated,
        },
        isSpectator: player.isSpectator,
        eliminated: player.eliminated,
      };
    });
    if (views[0]) this.turns.update(toRoomView(roomState, this.now()), views[0].view);
    const turnClock = this.turns.read(roomId);
    for (const entry of views) Object.assign(entry.view, { turnClock });
    await this.observer?.onGameViews({ roomId, gameId, stateVersion, views });
  }

  private async broadcastEnded(input: {
    roomState: RoomState;
    gameId: string;
    stateVersion: number;
    publicEvents: Array<{ seq: number; kind: string; message: string }>;
    resultSummary: unknown;
    engine: GameEngine | null;
  }): Promise<void> {
    if (!this.observer) return;
    const views = input.engine
      ? input.roomState.players.map(player => {
          const view = getGameView(input.engine as GameEngine, player.playerId);
          return {
            playerId: player.playerId,
            view: {
              ...view,
              roomVersion: input.roomState.roomVersion,
              isSpectator: player.isSpectator,
              eliminated: player.eliminated,
            },
          };
        })
      : [];
    await this.observer.onGameEnded({
      roomId: input.roomState.roomId,
      gameId: input.gameId,
      stateVersion: input.stateVersion,
      result: input.resultSummary,
      publicEvents: input.publicEvents,
      room: toRoomView(input.roomState, this.now()),
      views,
    });
  }

  /** 供启动恢复与清理任务使用：读取进行中对局快照并恢复引擎。 */
  async restorePlayingGame(roomId: string): Promise<{ game: GameRecord; engine: GameEngine } | null> {
    const game = await this.store.findPlayingGameByRoom(roomId);
    if (!game) return null;
    return { game, engine: engineFromRecord(game) };
  }
}

export type { RoomObserver };
