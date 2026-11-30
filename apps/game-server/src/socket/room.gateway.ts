import {
  Inject,
  OnWSConnection,
  OnWSDisConnection,
  OnWSMessage,
  WSController,
} from '@midwayjs/core';
import { Context } from '@midwayjs/socketio';
import { RealtimeService } from '../realtime/realtime.service';
import type { AckPayload } from '../realtime/protocol';

/**
 * Socket.IO 房间与对局协议入口。
 * 事件名与信封中的 type 必须一致；所有回包通过 ACK 返回，错误使用结构化错误码。
 */
@WSController('/')
export class RoomGateway {
  @Inject()
  ctx!: Context;

  @Inject()
  realtimeService!: RealtimeService;

  @OnWSConnection()
  async onConnection(): Promise<void> {
    await this.realtimeService.handleConnection(this.ctx);
  }

  @OnWSDisConnection()
  async onDisconnection(): Promise<void> {
    await this.realtimeService.handleDisconnect(this.ctx);
  }

  @OnWSMessage('room.create')
  async create(raw: unknown): Promise<AckPayload> {
    return this.realtimeService.createRoom(this.ctx, raw);
  }

  @OnWSMessage('room.join')
  async join(raw: unknown): Promise<AckPayload> {
    return this.realtimeService.joinRoom(this.ctx, raw);
  }

  @OnWSMessage('room.ready')
  async ready(raw: unknown): Promise<AckPayload> {
    return this.realtimeService.setReady(this.ctx, raw);
  }

  @OnWSMessage('room.leave')
  async leave(raw: unknown): Promise<AckPayload> {
    return this.realtimeService.leaveRoom(this.ctx, raw);
  }

  @OnWSMessage('room.start')
  async start(raw: unknown): Promise<AckPayload> {
    return this.realtimeService.startGame(this.ctx, raw);
  }

  @OnWSMessage('room.rematch')
  async rematch(raw: unknown): Promise<AckPayload> {
    return this.realtimeService.rematch(this.ctx, raw);
  }

  @OnWSMessage('room.remove')
  async remove(raw: unknown): Promise<AckPayload> {
    return this.realtimeService.removePlayer(this.ctx, raw);
  }

  @OnWSMessage('room.sync')
  async sync(raw: unknown): Promise<AckPayload> {
    return this.realtimeService.sync(this.ctx, raw);
  }

  @OnWSMessage('vote.start')
  async startVote(raw: unknown): Promise<AckPayload> {
    return this.realtimeService.startVote(this.ctx, raw);
  }

  @OnWSMessage('vote.cast')
  async castVote(raw: unknown): Promise<AckPayload> {
    return this.realtimeService.castVote(this.ctx, raw);
  }

  @OnWSMessage('game.action')
  async action(raw: unknown): Promise<AckPayload> {
    return this.realtimeService.gameAction(this.ctx, raw);
  }
}
