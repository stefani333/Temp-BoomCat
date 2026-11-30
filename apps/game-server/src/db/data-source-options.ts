import { join } from 'path';
import { DataSourceOptions } from 'typeorm';

const DEFAULT_DB_PORT = 5432;
const DEFAULT_CONNECT_TIMEOUT_MS = 3000;
const DEFAULT_POOL_MAX = 10;

function parsePositiveInteger(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/**
 * 数据库连接参数统一从环境变量读取，仓库内不保存任何凭据。
 * 服务启动与 TypeORM CLI 迁移共用同一份配置，避免两套口径。
 */
export function createDataSourceOptions(): DataSourceOptions {
  return {
    type: 'postgres',
    host: process.env.BOMBCAT_DB_HOST ?? '127.0.0.1',
    port: parsePositiveInteger(process.env.BOMBCAT_DB_PORT, DEFAULT_DB_PORT),
    username: process.env.BOMBCAT_DB_USER ?? 'bombcat',
    password: process.env.BOMBCAT_DB_PASSWORD ?? '',
    database: process.env.BOMBCAT_DB_NAME ?? 'bombcat',
    // 表结构只由版本化迁移变更，禁止运行时同步。
    synchronize: false,
    logging: false,
    // 实体与迁移都只加载编译产物，保证服务运行环境与 CLI 使用同一批定义。
    entities: [join(__dirname, '..', 'entities', '*.js')],
    migrations: [join(__dirname, '..', 'migration', '*.js')],
    extra: {
      connectionTimeoutMillis: parsePositiveInteger(
        process.env.BOMBCAT_DB_CONNECT_TIMEOUT_MS,
        DEFAULT_CONNECT_TIMEOUT_MS
      ),
      max: parsePositiveInteger(process.env.BOMBCAT_DB_POOL_MAX, DEFAULT_POOL_MAX),
    },
  };
}
