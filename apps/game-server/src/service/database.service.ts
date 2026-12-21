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
 * 数据库就绪检查。
 *
 * 数据库不可达、存在待执行迁移、或迁移集合出现未登记/未加载不一致时均返回 ready=false，
 * 由就绪探针返回 503。连接采用惰性初始化，数据库不可用不会阻止进程启动。
 */
@Provide()
@Scope(ScopeEnum.Singleton)
export class DatabaseService {
  private dataSource: DataSource | null = null;

  private pendingCheck: Promise<ReadinessResult> | null = null;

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

  private async runCheck(): Promise<ReadinessResult> {
    let dataSource: DataSource;
    try {
      dataSource = await this.getDataSource();
      await dataSource.query('SELECT 1');
    } catch {
      await this.resetDataSource();
      return {
        ready: false,
        checks: { database: 'down', migrations: 'unknown' },
        reason: 'database_unavailable',
      };
    }

    let executed: string[];
    try {
      const rows: Array<{ name: string }> = await dataSource.query(
        'SELECT name FROM migrations ORDER BY id ASC'
      );
      executed = rows.map(row => row.name);
    } catch {
      return {
        ready: false,
        checks: { database: 'up', migrations: 'unknown' },
        reason: 'migration_state_unreadable',
      };
    }

    const state = evaluateMigrationState({
      expected: EXPECTED_MIGRATIONS,
      loaded: readLoadedMigrationNames(dataSource),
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

  private async getDataSource(): Promise<DataSource> {
    if (this.dataSource?.isInitialized) {
      return this.dataSource;
    }
    const dataSource = new DataSource(createDataSourceOptions());
    await dataSource.initialize();
    this.dataSource = dataSource;
    return dataSource;
  }

  /**
   * 业务仓储复用的唯一 DataSource。数据库不可用时抛错，由调用方决定降级或拒绝请求，
   * 不在本方法内做静默回退，避免把内存状态误当成持久化状态。
   */
  async getInitializedDataSource(): Promise<DataSource> {
    return this.getDataSource();
  }

  private async resetDataSource(): Promise<void> {
    const dataSource = this.dataSource;
    this.dataSource = null;
    if (!dataSource?.isInitialized) {
      return;
    }
    try {
      await dataSource.destroy();
    } catch {
      // 关闭失败不阻断就绪判定，连接池对象已不再被引用。
    }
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
