import { Destroy, Provide, Scope, ScopeEnum } from '@midwayjs/core';
import { DataSource } from 'typeorm';
import { createDataSourceOptions } from '../db/data-source-options';
import { evaluateMigrationState, type MigrationStateDetails } from './migration-state';

/**
 * 期望已执行的迁移清单，必须与 src/migration 下的迁移类名严格一致。
 * 与代码加载到的迁移、数据库已执行的迁移三方比对，见 migration-state.ts。
 *
 * 首期不保留 server_meta 及其两条初始化迁移，业务表在阶段 C 之后按架构文档新增，
 * 新增迁移时在此登记。
 */
export const EXPECTED_MIGRATIONS: string[] = [
  'InitMultiplayer1796200000000',
  'AdminConsole1796300000000',
];

export type MigrationCheckStatus = 'ok' | 'pending' | 'unexpected' | 'unknown';

export interface ReadinessChecks {
  database: 'up' | 'down';
  migrations: MigrationCheckStatus;
}

export interface ReadinessResult {
  ready: boolean;
  checks: ReadinessChecks;
  reason?: string;
  details?: MigrationStateDetails;
}

/**
 * 连接层故障的错误码与信息特征。只有命中这些特征才重建连接池并重试，
 * 业务错误（如版本冲突、SQL 语法错误）必须原样抛给调用方。
 */
const CONNECTION_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'ENOTFOUND',
  'ETIMEDOUT',
  'EPIPE',
  'EHOSTUNREACH',
  'EAI_AGAIN',
  '08000',
  '08001',
  '08003',
  '08004',
  '08006',
  '53300',
  '57P01',
  '57P02',
  '57P03',
]);

const CONNECTION_ERROR_HINTS = [
  'driver not connected',
  'connection terminated',
  'connection is not established',
  'client has encountered a connection error',
  'connection timeout',
  'timeout exceeded when trying to connect',
  'cannot execute operation on "default" connection',
  'query runner already released',
  'connection closed',
];

/** 连接层故障的最大尝试次数：重建连接池后重试一次即可覆盖连接池过期场景。 */
const QUERY_ATTEMPTS = 2;

export function isConnectionError(error: unknown): boolean {
  if (typeof error === 'string') {
    return CONNECTION_ERROR_HINTS.some(hint => error.toLowerCase().includes(hint));
  }
  if (!error || typeof error !== 'object') {
    return false;
  }
  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string' && CONNECTION_ERROR_CODES.has(code)) {
    return true;
  }
  const message = (error as { message?: unknown }).message;
  if (typeof message !== 'string') {
    return false;
  }
  const lower = message.toLowerCase();
  return CONNECTION_ERROR_HINTS.some(hint => lower.includes(hint));
}

/**
 * 数据库就绪检查。
 *
 * 数据库不可达、存在待执行迁移、或迁移集合出现未登记/未加载不一致时均返回 ready=false，
 * 由就绪探针返回 503。连接采用惰性初始化，数据库不可用不会阻止进程启动。
 */
@Provide()
@Scope(ScopeEnum.Singleton)
export class DatabaseService {
  private dataSource: DataSource | null = null;

  private pendingInit: Promise<DataSource> | null = null;

  private pendingCheck: Promise<ReadinessResult> | null = null;

  private pendingReset: Promise<void> | null = null;

  /** 连接池代次：仅当代次一致时才允许销毁，避免迟到的旧连接错误销毁刚建好的连接池。 */
  private generation = 0;

  async check(): Promise<ReadinessResult> {
    if (!this.pendingCheck) {
      this.pendingCheck = this.runCheck().finally(() => {
        this.pendingCheck = null;
      });
    }
    return this.pendingCheck;
  }

  @Destroy()
  async close(): Promise<void> {
    await this.resetDataSource();
  }

  /** 允许测试替换连接池实现，生产环境固定使用版本化迁移的 DataSource 配置。 */
  protected createDataSource(): DataSource {
    return new DataSource(createDataSourceOptions());
  }

  private async runCheck(): Promise<ReadinessResult> {
    try {
      await this.query('SELECT 1');
    } catch {
      await this.resetDataSource();
      return {
        ready: false,
        checks: { database: 'down', migrations: 'unknown' },
        reason: 'database_unavailable',
      };
    }

    let executed: string[];
    let loaded: string[];
    try {
      const snapshot = await this.run(async dataSource => {
        const rows: Array<{ name: string }> = await dataSource.query(
          'SELECT name FROM migrations ORDER BY id ASC'
        );
        return { executed: rows.map(row => row.name), loaded: readLoadedMigrationNames(dataSource) };
      }, true);
      executed = snapshot.executed;
      loaded = snapshot.loaded;
    } catch {
      return {
        ready: false,
        checks: { database: 'up', migrations: 'unknown' },
        reason: 'migration_state_unreadable',
      };
    }

    const state = evaluateMigrationState({
      expected: EXPECTED_MIGRATIONS,
      loaded,
      executed,
    });

    if (state.ok) {
      return {
        ready: true,
        checks: { database: 'up', migrations: 'ok' },
        details: state.details,
      };
    }

    return {
      ready: false,
      checks: {
        database: 'up',
        migrations: state.reason === 'migrations_pending' ? 'pending' : 'unexpected',
      },
      reason: state.reason,
      details: state.details,
    };
  }

  /** 单飞初始化：并发调用共享同一次连接池创建，避免同时建立多个连接池。 */
  private async getDataSource(): Promise<DataSource> {
    if (this.dataSource?.isInitialized) {
      return this.dataSource;
    }
    if (!this.pendingInit) {
      this.pendingInit = this.initializeDataSource();
    }
    return this.pendingInit;
  }

  private async initializeDataSource(): Promise<DataSource> {
    try {
      const dataSource = this.createDataSource();
      await dataSource.initialize();
      this.dataSource = dataSource;
      this.generation += 1;
      return dataSource;
    } finally {
      this.pendingInit = null;
    }
  }

  /**
   * 统一的数据访问入口。
   *
   * 业务仓储不得长期持有 DataSource 实例：连接池被重建后旧实例会抛出
   * "Driver not Connected"。所有访问都经由本方法按需取连接，连接层故障时
   * 重置连接池，仅显式标记的只读操作可重试一次；业务错误直接向上抛出，不触发重建。
   */
  async run<T>(work: (dataSource: DataSource) => Promise<T>, retryRead = false): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < QUERY_ATTEMPTS; attempt += 1) {
      let generation = this.generation;
      let started = false;
      try {
        const dataSource = await this.getDataSource();
        generation = this.generation;
        started = true;
        return await work(dataSource);
      } catch (error) {
        lastError = error;
        if (!isConnectionError(error)) throw error;
        if (started) {
          await this.resetIfGeneration(generation);
          // 连接丢失时提交结果未知，禁止自动重放写操作和事务。
          if (!retryRead) throw error;
        }
      }
    }
    throw lastError;
  }

  async query<T = unknown>(sql: string, parameters?: unknown[]): Promise<T> {
    return this.run<T>(async dataSource => dataSource.query(sql, parameters) as Promise<T>, sql.trim() === 'SELECT 1');
  }

  /**
   * 业务仓储复用的唯一连接池入口。数据库不可用时抛错，由调用方决定降级或拒绝请求，
   * 不在本方法内做静默回退，避免把内存状态误当成持久化状态。
   * 仅用于启动期判定，运行期访问请使用 run()。
   */
  async getInitializedDataSource(): Promise<DataSource> {
    return this.getDataSource();
  }

  /**
   * 重置连接池：单飞执行，并发故障共享同一次销毁，避免连续 destroy 造成雪崩。
   * 销毁前等待进行中的初始化，避免刚创建出来的连接池被遗弃。
   */
  private resetDataSource(): Promise<void> {
    if (!this.pendingReset) {
      this.pendingReset = this.destroyDataSource().finally(() => {
        this.pendingReset = null;
      });
    }
    return this.pendingReset;
  }

  /**
   * 按代次重置：连接池已被其他请求重建时，旧请求的失败不应销毁新的连接池。
   * 若重置正在进行则直接复用，不再发起第二次销毁。
   */
  private resetIfGeneration(generation: number): Promise<void> {
    if (generation !== this.generation) {
      return this.pendingReset ?? Promise.resolve();
    }
    return this.resetDataSource();
  }

  private async destroyDataSource(): Promise<void> {
    if (this.pendingInit) {
      await this.pendingInit.catch(() => undefined);
    }
    const dataSource = this.dataSource;
    // 先置空再销毁：重置期间到来的查询会直接创建新连接池，不会拿到正在销毁的实例。
    this.dataSource = null;
    if (!dataSource?.isInitialized) {
      return;
    }
    await dataSource.destroy().catch(() => undefined);
  }
}

/**
 * 读取 TypeORM 实际加载到的迁移类名。
 * 命名规则与 TypeORM 1.1.3 MigrationExecutor.getMigrations 一致：优先 name，其次 constructor.name。
 */
export function readLoadedMigrationNames(dataSource: DataSource): string[] {
  return dataSource.migrations.map(
    migration => migration.name ?? migration.constructor.name
  );
}
