import { join } from 'path';
import { DataSourceOptions } from 'typeorm';

const DEFAULT_DB_PORT = 5432;
const DEFAULT_CONNECT_TIMEOUT_MS = 3000;
const DEFAULT_POOL_MAX = 10;

function parsePositiveInteger(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export type DbSslOption = false | { rejectUnauthorized: true };

/**
 * BOMBCAT_DB_SSL 只接受布尔值，默认关闭。
 * 开启后强制校验服务端证书（使用系统 CA），不提供跳过校验的开关。
 * 取值非法时直接抛错，避免拼写错误导致 TLS 被静默忽略。
 */
export function parseDbSsl(raw: string | undefined): DbSslOption {
  const value = (raw ?? '').trim().toLowerCase();
  if (value === '' || value === 'false' || value === '0') {
    return false;
  }
  if (value === 'true' || value === '1') {
    return { rejectUnauthorized: true };
  }
  throw new Error(`BOMBCAT_DB_SSL 只接受 true 或 false，当前值：${raw}`);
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
    // 本地开发库不启用 TLS；托管数据库要求 TLS 时设置 BOMBCAT_DB_SSL=true 并校验证书。
    ssl: parseDbSsl(process.env.BOMBCAT_DB_SSL),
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
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
    },
  };
}
