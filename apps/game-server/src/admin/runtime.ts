import { Inject, Provide, Scope, ScopeEnum } from '@midwayjs/core';
import { AppError } from '../common/errors';
import { RateLimiter } from '../common/rate-limit';
import { MemoryStore } from '../persistence/memory-store';
import { MultiplayerService } from '../multiplayer.service';
import { DatabaseService } from '../service/database.service';
import { createAdminConfig, AdminService } from './service';
import { MemoryAdminStore } from './store-memory';
import { TypeOrmAdminStore } from './store-typeorm';

/**
 * 后台运行时容器。
 * 与多人联机服务共享同一个存储实例，保证后台看到的是同一份房间、对局与游客数据。
 * 后台初始化不阻塞游戏服务就绪；未就绪时后台接口返回 503。
 */
@Provide()
@Scope(ScopeEnum.Singleton)
export class AdminRuntime {
  @Inject()
  multiplayerService!: MultiplayerService;

  @Inject()
  databaseService!: DatabaseService;

  /** 登录入口限流：按客户端 IP 计数，与登录锁定互补。 */
  readonly loginLimiter = new RateLimiter(() => this.multiplayerService.clock.now());

  private serviceValue: AdminService | null = null;

  private initializing: Promise<AdminService> | null = null;

  private readyValue = false;

  get ready(): boolean {
    return this.readyValue;
  }

  async ensureReady(): Promise<AdminService> {
    if (this.serviceValue) return this.serviceValue;
    if (!this.initializing) {
      this.initializing = this.initialise().catch(error => {
        this.initializing = null;
        throw error;
      });
    }
    return this.initializing;
  }

  /** 已初始化时直接返回，不触发新的初始化。 */
  get service(): AdminService {
    if (!this.serviceValue) {
      throw new AppError('SERVICE_UNAVAILABLE', '后台服务尚未就绪', {
        httpStatus: 503,
        retryable: true,
      });
    }
    return this.serviceValue;
  }

  private async initialise(): Promise<AdminService> {
    await this.multiplayerService.ensureReady();
    const config = createAdminConfig();
    const store =
      this.multiplayerService.persistenceService.mode === 'memory'
        ? new MemoryAdminStore(
            this.multiplayerService.store as MemoryStore,
            () => this.multiplayerService.clock.now()
          )
        : new TypeOrmAdminStore(await this.databaseService.getInitializedDataSource());
    const service = new AdminService({
      store,
      clock: this.multiplayerService.clock,
      config,
    });
    await service.ensureBootstrapAdmin();
    this.serviceValue = service;
    this.readyValue = true;
    return service;
  }
}
