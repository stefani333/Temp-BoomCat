import { Body, Controller, Get, Inject, Param, Post } from '@midwayjs/core';
import { Context } from '@midwayjs/koa';
import { AppError, toApiError } from '../common/errors';
import { requestIdFromContext } from '../common/request-id';
import { RATE_LIMITS } from '../common/rate-limit';
import type { ResolvedGuest } from '../identity/identity.service';
import type { PlayerGameView } from '../game/game.service';
import { MultiplayerService } from '../multiplayer.service';
import type { RoomView } from '../room/state';

interface GuestBody {
  displayName?: string;
}

interface CreateRoomBody {
  targetPlayerCount?: number;
  nickname?: string;
}

interface JoinRoomBody {
  nickname?: string;
}

const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;

/**
 * 多人联机 HTTP API。
 * 身份使用 Bearer 游客会话令牌；房间只读信息可匿名获取，其余操作需要有效会话。
 */
@Controller('/api/v1')
export class MultiplayerController {
  @Inject()
  ctx!: Context;

  @Inject()
  multiplayerService!: MultiplayerService;

  private requestId(): string | null {
    return requestIdFromContext(this.ctx);
  }

  private async guard(): Promise<void> {
    if (!this.multiplayerService.ready) {
      try {
        await this.multiplayerService.ensureReady();
      } catch {
        throw new AppError('SERVICE_UNAVAILABLE', '服务尚未就绪', {
          httpStatus: 503,
          retryable: true,
        });
      }
    }
    if (!this.multiplayerService.ready) {
      throw new AppError('SERVICE_UNAVAILABLE', '服务尚未就绪', {
        httpStatus: 503,
        retryable: true,
      });
    }
  }

  private async authenticate(): Promise<ResolvedGuest> {
    const header = this.ctx.get('authorization');
    if (!header || !header.toLowerCase().startsWith('bearer ')) {
      throw new AppError('AUTH_REQUIRED', '缺少游客会话令牌', { httpStatus: 401 });
    }
    return this.multiplayerService.identity.resolveToken(header.slice(7).trim());
  }

  private send(data: unknown): void {
    this.ctx.status = 200;
    this.ctx.body = { ok: true, data };
  }

  private fail(error: unknown): void {
    const body = toApiError(error, this.requestId());
    const appError = error instanceof AppError ? error : null;
    this.ctx.status = appError?.httpStatus ?? 500;
    this.ctx.body = { ok: false, error: body };
  }

  private clientIp(): string {
    return this.ctx.ip || 'unknown';
  }

  private roomCode(value: string): string {
    const code = value.trim().toUpperCase();
    if (!ROOM_CODE_PATTERN.test(code)) {
      throw new AppError('INVALID_ROOM_CODE', '房间号格式不正确', { httpStatus: 400 });
    }
    return code;
  }

  @Post('/guests')
  async createGuest(@Body() body: GuestBody): Promise<void> {
    try {
      await this.guard();
      this.multiplayerService.limiter.check(
        `guest:${this.clientIp()}`,
        RATE_LIMITS.guestPerIp.limit,
        RATE_LIMITS.guestPerIp.windowMs
      );
      const session = await this.multiplayerService.identity.createGuest(body?.displayName);
      this.send(session);
    } catch (error) {
      this.fail(error);
    }
  }

  @Post('/rooms')
  async createRoom(@Body() body: CreateRoomBody): Promise<void> {
    try {
      await this.guard();
      const guest = await this.authenticate();
      this.multiplayerService.limiter.check(
        `create:${this.clientIp()}`,
        RATE_LIMITS.roomCreatePerIp.limit,
        RATE_LIMITS.roomCreatePerIp.windowMs
      );
      const target = Number(body?.targetPlayerCount ?? 4);
      if (!Number.isInteger(target) || target < 2 || target > 5) {
        throw new AppError('INVALID_TARGET_COUNT', '目标人数必须是 2 至 5 的整数', {
          httpStatus: 400,
        });
      }
      const result = await this.multiplayerService.rooms.create({
        guestId: guest.guestId,
        nickname: guest.displayName,
        targetPlayerCount: target,
      });
      this.send(result);
    } catch (error) {
      this.fail(error);
    }
  }

  @Post('/rooms/:code/join')
  async joinRoom(@Param('code') code: string, @Body() body: JoinRoomBody): Promise<void> {
    try {
      await this.guard();
      const guest = await this.authenticate();
      this.multiplayerService.limiter.check(
        `join:${this.clientIp()}`,
        RATE_LIMITS.roomJoinPerIp.limit,
        RATE_LIMITS.roomJoinPerIp.windowMs
      );
      const result = await this.multiplayerService.rooms.join({
        guestId: guest.guestId,
        nickname: guest.displayName,
        roomCode: this.roomCode(code),
      });
      this.send(result);
    } catch (error) {
      this.fail(error);
    }
  }

  @Get('/rooms/:code')
  async getRoom(@Param('code') code: string): Promise<void> {
    try {
      await this.guard();
      const room = await this.multiplayerService.rooms.getRoomByCode(this.roomCode(code));
      if (!room) {
        throw new AppError('ROOM_NOT_FOUND', '房间不存在或已关闭', { httpStatus: 404 });
      }
      let me: { guestId: string; isMember: boolean } | null = null;
      const header = this.ctx.get('authorization');
      if (header?.toLowerCase().startsWith('bearer ')) {
        try {
          const guest = await this.multiplayerService.identity.resolveToken(header.slice(7).trim());
          me = {
            guestId: guest.guestId,
            isMember: room.members.some(member => member.playerId === guest.guestId),
          };
        } catch {
          me = null;
        }
      }
      this.send({ room, me });
    } catch (error) {
      this.fail(error);
    }
  }

  @Get('/rooms/:code/me')
  async getMyRoom(@Param('code') code: string): Promise<void> {
    try {
      await this.guard();
      const guest = await this.authenticate();
      const room = await this.multiplayerService.rooms.getRoomByCode(this.roomCode(code));
      if (!room) {
        throw new AppError('ROOM_NOT_FOUND', '房间不存在或已关闭', { httpStatus: 404 });
      }
      if (!room.members.some(member => member.playerId === guest.guestId)) {
        throw new AppError('NOT_IN_ROOM', '你不在该房间内', { httpStatus: 403 });
      }
      this.send({ room });
    } catch (error) {
      this.fail(error);
    }
  }

  @Post('/rooms/:code/leave')
  async leaveRoom(@Param('code') code: string): Promise<void> {
    try {
      await this.guard();
      const guest = await this.authenticate();
      const room = await this.multiplayerService.rooms.getRoomByCode(this.roomCode(code));
      if (!room) {
        throw new AppError('ROOM_NOT_FOUND', '房间不存在或已关闭', { httpStatus: 404 });
      }
      const view = await this.multiplayerService.rooms.leave(guest.guestId, room.roomId);
      this.send({ room: view });
    } catch (error) {
      this.fail(error);
    }
  }

  @Get('/rooms/:code/game')
  async getGame(
    @Param('code') code: string
  ): Promise<void> {
    try {
      await this.guard();
      const guest = await this.authenticate();
      const room = await this.multiplayerService.rooms.getRoomByCode(this.roomCode(code));
      if (!room) {
        throw new AppError('ROOM_NOT_FOUND', '房间不存在或已关闭', { httpStatus: 404 });
      }
      if (!room.members.some(member => member.playerId === guest.guestId)) {
        throw new AppError('NOT_IN_ROOM', '你不在该房间内', { httpStatus: 403 });
      }
      const current = await this.multiplayerService.games.currentView(guest.guestId, room.roomId);
      this.send({
        game: (current?.view ?? null) as PlayerGameView | null,
        stateVersion: current?.stateVersion ?? null,
        roomVersion: room.roomVersion,
      });
    } catch (error) {
      this.fail(error);
    }
  }
}

export type { RoomView };
