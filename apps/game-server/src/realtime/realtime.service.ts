import { Inject, Provide, Scope, ScopeEnum } from '@midwayjs/core';
import type { Socket } from 'socket.io';
import { AppError } from '../common/errors';
import { RATE_LIMITS } from '../common/rate-limit';
import type { MultiplayerService } from '../multiplayer.service';
import type { GameObserver, PlayerGameView } from '../game/game.service';
import type { RoomObserver } from '../room/room.service';
import type { RoomView } from '../room/state';
import type { RoomEffect, RoomEvent } from '@bombcat/room-core';
import {
  errorAck,
  okAck,
  parseEnvelope,
  roomChannel,
  type AckPayload,
  type SocketEnvelope,
} from './protocol';

interface BoundConnection {
  socket: Socket;
  guestId: string;
  roomId: string | null;
}

/**
 * 实时层：负责 Socket 鉴权、连接绑定、房间频道广播与逐玩家游戏视图下发。
 * 业务状态全部由 room-core / game-core 决定，本层不实现任何游戏规则。
 */
@Provide()
@Scope(ScopeEnum.Singleton)
export class RealtimeService implements RoomObserver, GameObserver {
  private readonly connections = new Map<string, BoundConnection>();

  private readonly guestIndex = new Map<string, Set<string>>();

  @Inject()
  multiplayerService!: MultiplayerService;

  private initialized = false;

  constructor(multiplayer?: MultiplayerService) {
    if (multiplayer) this.multiplayerService = multiplayer;
  }

  /** 在启动恢复完成后注册观察者；重复调用安全。 */
  init(): void {
    if (this.initialized) return;
    this.multiplayerService.rooms.setObserver(this);
    this.multiplayerService.games.setObserver(this);
    this.initialized = true;
  }

  async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    await this.multiplayerService.ensureReady();
    this.init();
  }

  isActive(connectionId: string): boolean {
    return this.connections.has(connectionId);
  }

  private bind(socket: Socket, guestId: string): void {
    for (const [connectionId, bound] of this.connections) {
      if (bound.guestId === guestId && connectionId !== socket.id) {
        bound.socket.emit('session.revoked', {
          code: 'SESSION_REPLACED',
          message: '账号已在新的连接登录',
        });
        bound.socket.disconnect(true);
        this.unbind(connectionId);
      }
    }
    this.connections.set(socket.id, { socket, guestId, roomId: null });
    const set = this.guestIndex.get(guestId) ?? new Set<string>();
    set.add(socket.id);
    this.guestIndex.set(guestId, set);
  }

  private unbind(connectionId: string): void {
    const bound = this.connections.get(connectionId);
    if (!bound) return;
    this.connections.delete(connectionId);
    const set = this.guestIndex.get(bound.guestId);
    if (set) {
      set.delete(connectionId);
      if (set.size === 0) this.guestIndex.delete(bound.guestId);
    }
  }

  private setRoom(connectionId: string, roomId: string | null): void {
    const bound = this.connections.get(connectionId);
    if (bound) bound.roomId = roomId;
  }

  private socketsForGuest(guestId: string): Socket[] {
    const ids = this.guestIndex.get(guestId);
    if (!ids) return [];
    return [...ids]
      .map(id => this.connections.get(id)?.socket)
      .filter((socket): socket is Socket => Boolean(socket));
  }

  private requireConnection(socket: Socket): BoundConnection {
    const bound = this.connections.get(socket.id);
    if (!bound) {
      throw new AppError('AUTH_REQUIRED', '连接未完成游客鉴权', { httpStatus: 401 });
    }
    return bound;
  }

  private requireRoom(socket: Socket, envelope: SocketEnvelope): BoundConnection {
    const bound = this.requireConnection(socket);
    if (!bound.roomId) {
      throw new AppError('NOT_IN_ROOM', '当前连接不在任何房间内', { httpStatus: 403 });
    }
    if (envelope.roomId && envelope.roomId !== bound.roomId) {
      throw new AppError('NOT_IN_ROOM', '房间身份与连接绑定不一致', { httpStatus: 403 });
    }
    return bound;
  }

  async handleConnection(socket: Socket): Promise<void> {
    try {
      this.multiplayerService.limiter.check(
        `guest:${socket.handshake.address}`,
        RATE_LIMITS.guestPerIp.limit,
        RATE_LIMITS.guestPerIp.windowMs
      );
      await this.ensureInitialized();
      const token = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
      const guest = await this.multiplayerService.identity.resolveToken(token);
      this.bind(socket, guest.guestId);

      const active = await this.multiplayerService.rooms.findActiveRoom(guest.guestId);
      if (active) {
        const view = await this.multiplayerService.rooms.reconnect(guest.guestId, socket.id);
        await socket.join(roomChannel(active.id));
        this.setRoom(socket.id, active.id);
        if (view) socket.emit('room.updated', { type: 'room.updated', data: { room: view } });
      }
      socket.emit('session.ready', {
        type: 'session.ready',
        data: { guestId: guest.guestId, connectionId: socket.id },
      });
      await this.pushSync(socket);
    } catch (error) {
      const ack = errorAck(error, null);
      socket.emit('session.error', ack);
      socket.disconnect(true);
    }
  }

  async handleDisconnect(socket: Socket): Promise<void> {
    const bound = this.connections.get(socket.id);
    this.unbind(socket.id);
    if (!bound?.roomId) return;
    try {
      await this.multiplayerService.rooms.disconnect(bound.guestId, socket.id);
    } catch {
      // 断线清理失败不能影响进程；下一次连接或定时任务会继续收敛状态。
    }
  }

  private async run<T>(
    socket: Socket,
    raw: unknown,
    type: string,
    work: (envelope: SocketEnvelope, bound: BoundConnection) => Promise<T>,
    versions: (data: T) => { roomVersion?: number; stateVersion?: number } = () => ({})
  ): Promise<AckPayload> {
    let requestId: string | null = null;
    try {
      const envelope = parseEnvelope(raw, type);
      requestId = envelope.reqId;
      if (!this.isActive(socket.id)) {
        throw new AppError('AUTH_REQUIRED', '连接已失效，请重新连接', { httpStatus: 401 });
      }
      await this.multiplayerService.ensureReady();
      const bound = this.requireConnection(socket);
      const data = await work(envelope, bound);
      return okAck(requestId, data, versions(data));
    } catch (error) {
      return errorAck(error, requestId);
    }
  }

  private payloadObject(envelope: SocketEnvelope): Record<string, unknown> {
    const payload = envelope.payload;
    return payload && typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {};
  }

  async createRoom(socket: Socket, raw: unknown): Promise<AckPayload> {
    return this.run(socket, raw, 'room.create', async (envelope, bound) => {
      const payload = this.payloadObject(envelope);
      this.multiplayerService.limiter.check(
        `create:${socket.handshake.address}`,
        RATE_LIMITS.roomCreatePerIp.limit,
        RATE_LIMITS.roomCreatePerIp.windowMs
      );
      const nickname = typeof payload.nickname === 'string' ? payload.nickname : undefined;
      const target = Number(payload.targetPlayerCount ?? 4);
      const created = await this.multiplayerService.rooms.create({
        guestId: bound.guestId,
        nickname: this.nicknameFor(bound.guestId, nickname),
        targetPlayerCount: target,
        connectionId: socket.id,
      });
      await socket.join(roomChannel(created.room.roomId));
      this.setRoom(socket.id, created.room.roomId);
      await this.pushSync(socket);
      return { room: created.room };
    }, data => ({ roomVersion: data.room.roomVersion }));
  }

  async joinRoom(socket: Socket, raw: unknown): Promise<AckPayload> {
    return this.run(socket, raw, 'room.join', async (envelope, bound) => {
      const payload = this.payloadObject(envelope);
      this.multiplayerService.limiter.check(
        `join:${socket.handshake.address}`,
        RATE_LIMITS.roomJoinPerIp.limit,
        RATE_LIMITS.roomJoinPerIp.windowMs
      );
      if (typeof payload.roomCode !== 'string' || payload.roomCode.trim() === '') {
        throw new AppError('INVALID_ARGUMENT', 'roomCode 不能为空', { httpStatus: 400 });
      }
      const nickname = typeof payload.nickname === 'string' ? payload.nickname : undefined;
      const joined = await this.multiplayerService.rooms.join({
        guestId: bound.guestId,
        nickname: this.nicknameFor(bound.guestId, nickname),
        roomCode: payload.roomCode.trim().toUpperCase(),
        connectionId: socket.id,
      });
      await socket.join(roomChannel(joined.room.roomId));
      this.setRoom(socket.id, joined.room.roomId);
      await this.pushSync(socket);
      return { room: joined.room };
    }, data => ({ roomVersion: data.room.roomVersion }));
  }

  async setReady(socket: Socket, raw: unknown): Promise<AckPayload> {
    return this.run(socket, raw, 'room.ready', async (envelope, bound) => {
      const payload = this.payloadObject(envelope);
      if (typeof payload.ready !== 'boolean') {
        throw new AppError('INVALID_ARGUMENT', 'ready 必须是布尔值', { httpStatus: 400 });
      }
      const room = this.requireRoom(socket, envelope);
      const view = await this.multiplayerService.rooms.setReady(bound.guestId, room.roomId!, payload.ready);
      return { room: view };
    }, data => ({ roomVersion: data.room.roomVersion }));
  }

  async leaveRoom(socket: Socket, raw: unknown): Promise<AckPayload> {
    return this.run(socket, raw, 'room.leave', async (envelope, bound) => {
      // 幂等离房：连接已不在任何房间（房间已解散/关闭）时，离房语义已满足。
      // 否则已归档房间的「返回大厅」会因 NOT_IN_ROOM 失败，客户端无法回到大厅。
      if (!bound.roomId) {
        return { room: null };
      }
      if (envelope.roomId && envelope.roomId !== bound.roomId) {
        throw new AppError('NOT_IN_ROOM', '房间身份与连接绑定不一致', { httpStatus: 403 });
      }
      const view = await this.multiplayerService.rooms.leave(bound.guestId, bound.roomId);
      // 已真正离开（座位已释放）时必须立即解除连接绑定并退出房间频道，
      // 否则离开者会继续收到该房间的 room.updated / room.dissolved 广播，
      // 被重新拉回房间视图；只有「对局中退出转为解散投票」时玩家仍留在房间内。
      const stillMember = view.members.some(member => member.playerId === bound.guestId);
      if (!stillMember) {
        await socket.leave(roomChannel(bound.roomId));
        this.setRoom(socket.id, null);
      }
      return { room: view };
    }, data => ({ roomVersion: data.room?.roomVersion ?? 0 }));
  }

  async startGame(socket: Socket, raw: unknown): Promise<AckPayload> {
    return this.run(socket, raw, 'room.start', async (envelope, bound) => {
      const room = this.requireRoom(socket, envelope);
      try {
        const outcome = await this.multiplayerService.games.startGame(bound.guestId, room.roomId!);
        return { room: outcome.room, gameId: outcome.gameId, stateVersion: outcome.stateVersion };
      } catch (error) {
        // 开局重试幂等：客户端 ACK 丢失后重发、或多人几乎同时触发时，
        // 第一次请求已经把房间推进到 playing。此时返回同一局的既有结果，
        // 不重复初始化 game、不重复增加 game_no，也不把成功包装成失败。
        if (error instanceof AppError && error.code === 'ROOM_LOCKED') {
          const current = await this.multiplayerService.games.currentView(bound.guestId, room.roomId!);
          const latest = current
            ? await this.multiplayerService.rooms.getRoom(room.roomId!)
            : null;
          if (current && latest) {
            return {
              room: latest,
              gameId: current.gameId,
              stateVersion: current.stateVersion,
            };
          }
        }
        throw error;
      }
    }, data => ({ roomVersion: data.room.roomVersion, stateVersion: data.stateVersion }));
  }

  async rematch(socket: Socket, raw: unknown): Promise<AckPayload> {
    return this.run(socket, raw, 'room.rematch', async (envelope, bound) => {
      const room = this.requireRoom(socket, envelope);
      const view = await this.multiplayerService.rooms.rematch(bound.guestId, room.roomId!);
      return { room: view };
    }, data => ({ roomVersion: data.room.roomVersion }));
  }

  async removePlayer(socket: Socket, raw: unknown): Promise<AckPayload> {
    return this.run(socket, raw, 'room.remove', async (envelope, bound) => {
      const room = this.requireRoom(socket, envelope);
      const payload = this.payloadObject(envelope);
      if (typeof payload.playerId !== 'string') {
        throw new AppError('INVALID_ARGUMENT', 'playerId 不能为空', { httpStatus: 400 });
      }
      const view = await this.multiplayerService.rooms.removePlayer(
        bound.guestId,
        room.roomId!,
        payload.playerId
      );
      return { room: view };
    }, data => ({ roomVersion: data.room.roomVersion }));
  }

  async startVote(socket: Socket, raw: unknown): Promise<AckPayload> {
    return this.run(socket, raw, 'vote.start', async (envelope, bound) => {
      const room = this.requireRoom(socket, envelope);
      const view = await this.multiplayerService.rooms.startVote(bound.guestId, room.roomId!);
      return { room: view };
    }, data => ({ roomVersion: data.room.roomVersion }));
  }

  async castVote(socket: Socket, raw: unknown): Promise<AckPayload> {
    return this.run(socket, raw, 'vote.cast', async (envelope, bound) => {
      const room = this.requireRoom(socket, envelope);
      const payload = this.payloadObject(envelope);
      if (payload.choice !== 'approve' && payload.choice !== 'reject') {
        throw new AppError('INVALID_ARGUMENT', 'choice 必须是 approve 或 reject', { httpStatus: 400 });
      }
      const view = await this.multiplayerService.rooms.castVote(
        bound.guestId,
        room.roomId!,
        payload.choice
      );
      return { room: view };
    }, data => ({ roomVersion: data.room.roomVersion }));
  }

  async gameAction(socket: Socket, raw: unknown): Promise<AckPayload> {
    return this.run(socket, raw, 'game.action', async (envelope, bound) => {
      const room = this.requireRoom(socket, envelope);
      const payload = this.payloadObject(envelope);
      this.multiplayerService.limiter.check(
        `action:${bound.guestId}`,
        RATE_LIMITS.actionPerPlayer.limit,
        RATE_LIMITS.actionPerPlayer.windowMs
      );
      if (!Number.isInteger(payload.baseStateVersion)) {
        throw new AppError('INVALID_ARGUMENT', 'baseStateVersion 必须是整数', { httpStatus: 400 });
      }
      const ack = await this.multiplayerService.games.act(
        bound.guestId,
        room.roomId!,
        envelope.reqId,
        payload.baseStateVersion as number,
        payload.action
      );
      return ack;
    }, data => ({ stateVersion: data.stateVersion }));
  }

  async sync(socket: Socket, raw: unknown): Promise<AckPayload> {
    return this.run(socket, raw, 'room.sync', async () => {
      const snapshot = await this.buildSync(socket);
      return snapshot;
    }, data => ({
      roomVersion: typeof data.roomVersion === 'number' ? data.roomVersion : undefined,
      stateVersion: typeof data.stateVersion === 'number' ? data.stateVersion : undefined,
    }));
  }

  async pushSync(socket: Socket): Promise<void> {
    const data = await this.buildSync(socket);
    if (data.room) {
      socket.emit('room.updated', { type: 'room.updated', data: { room: data.room } });
      if (data.vote) socket.emit('vote.updated', { type: 'vote.updated', data: { vote: data.vote } });
    }
    if (data.game) {
      socket.emit('game.view', {
        type: 'game.view',
        stateVersion: data.stateVersion,
        roomVersion: data.roomVersion,
        data: data.game,
      });
    }
    socket.emit('server.time', { type: 'server.time', now: this.multiplayerService.clock.now() });
  }

  private async buildSync(socket: Socket): Promise<Record<string, unknown>> {
    const bound = this.connections.get(socket.id);
    if (!bound?.roomId) return { room: null, game: null };
    const room = await this.multiplayerService.rooms.getRoom(bound.roomId);
    if (!room) return { room: null, game: null };
    const game = await this.multiplayerService.games.currentView(bound.guestId, bound.roomId);
    return {
      room,
      vote: room.vote,
      game: game?.view ?? null,
      roomVersion: room.roomVersion,
      stateVersion: game?.stateVersion ?? null,
      serverTime: this.multiplayerService.clock.now(),
    };
  }

  private nicknameFor(guestId: string, provided: string | undefined): string {
    // 长度与内容校验由 room-core 执行，这里不做静默截断，避免超出长度仍被接受。
    if (provided && provided.trim()) return provided.trim();
    return `玩家${guestId.slice(-4).toUpperCase()}`;
  }

  // ===== RoomObserver =====

  onRoomTransition(input: {
    room: RoomView;
    events: RoomEvent[];
    effects: RoomEffect[];
    changed: boolean;
  }): void {
    if (!input.changed) return;
    const channel = roomChannel(input.room.roomId);
    const reason = input.events.find(event => event.type === 'room_dissolved');
    if (input.room.status === 'dissolved' || input.room.status === 'closed') {
      this.emitToRoom(channel, input.room.status === 'closed' ? 'room.closed' : 'room.dissolved', {
        type: input.room.status === 'closed' ? 'room.closed' : 'room.dissolved',
        roomVersion: input.room.roomVersion,
        data: {
          reason: reason && 'reason' in reason ? reason.reason : 'dissolved',
          room: input.room,
        },
      });
      for (const bound of this.connections.values()) {
        if (bound.roomId === input.room.roomId) {
          void bound.socket.leave(channel);
          bound.roomId = null;
        }
      }
    } else {
      this.emitToRoom(channel, 'room.updated', {
        type: 'room.updated',
        roomVersion: input.room.roomVersion,
        data: { room: input.room, turnClock: this.multiplayerService.games.turns.read(input.room.roomId) },
      });
    }
    if (input.room.vote) {
      this.emitToRoom(channel, 'vote.updated', {
        type: 'vote.updated',
        roomVersion: input.room.roomVersion,
        data: { vote: input.room.vote },
      });
    }
    for (const effect of input.effects) {
      if (effect.type === 'notify_player_removed' && typeof effect.playerId === 'string') {
        for (const target of this.socketsForGuest(effect.playerId)) {
          target.emit('room.removed', {
            type: 'room.removed',
            roomVersion: input.room.roomVersion,
            data: { reason: 'removed' },
          });
          this.setRoom(target.id, null);
        }
      }
      if (
        effect.type === 'disconnect_replaced_connection'
        && typeof effect.connectionId === 'string'
      ) {
        const old = this.connections.get(effect.connectionId);
        if (old) {
          old.socket.emit('session.revoked', {
            code: 'SESSION_REPLACED',
            message: '账号已在新的连接登录',
          });
          old.socket.disconnect(true);
          this.unbind(effect.connectionId);
        }
      }
    }
  }

  private emitToRoom(channel: string, event: string, payload: unknown): void {
    for (const bound of this.connections.values()) {
      if (bound.roomId !== null && channel === roomChannel(bound.roomId)) {
        bound.socket.emit(event, payload);
      }
    }
  }

  // ===== GameObserver =====

  onGameViews(input: {
    roomId: string;
    gameId: string;
    stateVersion: number;
    views: Array<{ playerId: string; view: PlayerGameView; isSpectator: boolean; eliminated: boolean }>;
  }): void {
    for (const entry of input.views) {
      for (const socket of this.socketsForGuest(entry.playerId)) {
        socket.emit('game.view', {
          type: 'game.view',
          stateVersion: input.stateVersion,
          roomVersion: entry.view.roomVersion,
          data: entry.view,
        });
      }
    }
  }

  onGameEnded(input: {
    roomId: string;
    gameId: string;
    stateVersion: number;
    result: unknown;
    publicEvents: Array<{ seq: number; kind: string; message: string }>;
    room: RoomView;
    views: Array<{ playerId: string; view: PlayerGameView }>;
  }): void {
    const channel = roomChannel(input.roomId);
    for (const entry of input.views) {
      for (const socket of this.socketsForGuest(entry.playerId)) {
        socket.emit('game.final_view', {
          type: 'game.final_view',
          stateVersion: input.stateVersion,
          roomVersion: input.room.roomVersion,
          data: entry.view,
        });
      }
    }
    this.emitToRoom(channel, 'game.ended', {
      type: 'game.ended',
      stateVersion: input.stateVersion,
      roomVersion: input.room.roomVersion,
      data: {
        gameId: input.gameId,
        result: input.result,
        publicEvents: input.publicEvents,
        room: input.room,
      },
    });
  }
}
