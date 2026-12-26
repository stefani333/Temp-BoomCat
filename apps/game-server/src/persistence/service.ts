import { Inject, Provide, Scope, ScopeEnum } from '@midwayjs/core';
import { DatabaseService } from '../service/database.service';
import { MemoryStore } from './memory-store';
import { TypeOrmStore } from './typeorm-store';
import type { Store } from './types';

export type StoreMode = 'postgres' | 'memory';

export function resolveStoreMode(
  env: NodeJS.ProcessEnv = process.env
): StoreMode {
  const raw = (env.BOMBCAT_STORE ?? 'postgres').toLowerCase();
  if (raw === 'memory') {
    const allowed = env.NODE_ENV !== 'production' || env.BOMBCAT_ALLOW_MEMORY_STORE === '1';
    if (!allowed) {
      throw new Error('生产环境禁止使用内存存储；如确需用于演示，必须显式设置 BOMBCAT_ALLOW_MEMORY_STORE=1');
    }
    return 'memory';
  }
  if (raw !== 'postgres') {
    throw new Error(`不支持的存储模式：${raw}`);
  }
  return 'postgres';
}

/**
 * 存储入口。默认使用 PostgreSQL；只有显式配置 memory 时才使用内存实现，
 * 该模式用于本地演示与无数据库的自动化测试，不具备持久化能力。
 */
@Provide()
@Scope(ScopeEnum.Singleton)
export class PersistenceService {
  @Inject()
  databaseService!: DatabaseService;

  private store: Store | null = null;

  private initializing: Promise<Store> | null = null;

  private modeValue: StoreMode | null = null;

  get mode(): StoreMode {
    return this.modeValue ?? resolveStoreMode();
  }

  async getStore(): Promise<Store> {
    if (this.store) return this.store;
    if (!this.initializing) {
      this.initializing = this.createStore().then(store => {
        this.store = store;
        return store;
      });
    }
    return this.initializing;
  }

  private async createStore(): Promise<Store> {
    this.modeValue = resolveStoreMode();
    if (this.modeValue === 'memory') {
      return new MemoryStore();
    }
    // 启动期确认数据库可用；连接池由 DatabaseService 统一持有，仓储不再长期持有 DataSource 实例。
    await this.databaseService.getInitializedDataSource();
    return new TypeOrmStore(null, this.databaseService);
  }

  async close(): Promise<void> {
    if (this.store) {
      await this.store.close();
      this.store = null;
      this.initializing = null;
    }
  }
}
