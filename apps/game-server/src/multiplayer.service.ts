import { Inject, Provide, Scope, ScopeEnum } from '@midwayjs/core';
import { SystemClock, type Clock } from './common/clock';
import { AppError } from './common/errors';
import { RateLimiter } from './common/rate-limit';
import { PersistenceService } from './persistence/service';
import type { RoomRecord, Store } from './persistence/types';
import { GameService } from './game/game.service';
import { IdentityService } from './identity/identity.service';
import { RoomService } from './room/room.service';
import { recordToRoomState } from './room/state';
import { recoverState, type RecoveryIssue, type RecoveryReport } from './jobs/recovery';

/**
 * 多人联机服务容器。
 * 首次访问时初始化存储、创建领域服务并完成启动恢复；恢复完成前 ready=false，
 * HTTP 与 Socket 入口据此拒绝业务流量。
 */
@Provide()
@Scope(ScopeEnum.Singleton)
export class MultiplayerService {
  @Inject()
  persistenceService!: PersistenceService;

  readonly clock: Clock = new SystemClock();

  readonly limiter = new RateLimiter(() => this.clock.now());

  identity!: IdentityService;

  rooms!: RoomService;

  games!: GameService;

  private storeValue: Store | null = null;

  private initializing: Promise<void> | null = null;

  private readyValue = false;

  private recoveryValue: RecoveryReport | null = null;

  get ready(): boolean {
    return this.readyValue;
  }

  get recovery(): RecoveryReport | null {
    return this.recoveryValue;
  }

  async ensureReady(): Promise<void> {
    if (this.readyValue) return;
    if (!this.initializing) {
      this.initializing = this.initialise().catch(error => {
        this.initializing = null;
        throw error;
      });
    }
    await this.initializing;
  }

  get store(): Store {
    if (!this.storeValue) {
      throw new AppError('SERVICE_UNAVAILABLE', '服务尚未初始化完成', {
        httpStatus: 503,
        retryable: true,
      });
    }
    return this.storeValue;
  }

  private async initialise(): Promise<void> {
    const store = await this.persistenceService.getStore();
    this.storeValue = store;
    this.identity = new IdentityService(store, this.clock);
    this.rooms = new RoomService(store, this.clock);
    this.games = new GameService(store, this.clock, this.rooms);
    this.recoveryValue = await this.recover();
    this.readyValue = true;
  }

  /** 启动恢复入口，实现见 jobs/recovery.ts，便于独立测试。 */
  async recover(): Promise<RecoveryReport> {
    const store = this.storeValue;
    if (!store) throw new Error('存储未初始化');
    return recoverState(store, this.clock);
  }

  /** 供测试与脚本直接构造服务，不经过 Midway 容器。 */
  static createForTesting(store: Store, clock: Clock): {
    rooms: RoomService;
    games: GameService;
    identity: IdentityService;
  } {
    const rooms = new RoomService(store, clock);
    return {
      rooms,
      games: new GameService(store, clock, rooms),
      identity: new IdentityService(store, clock),
    };
  }
}

export { recordToRoomState };
