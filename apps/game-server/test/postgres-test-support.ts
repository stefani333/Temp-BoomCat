import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { isTestDatabaseName, isTestDatabaseUrl } from '../src/db/database-guard';

export interface PgTestEnv {
  url: string;
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

function parseUrl(url: string): PgTestEnv {
  const parsed = new URL(url);
  return {
    url,
    host: parsed.hostname,
    port: Number(parsed.port || 5432),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: decodeURIComponent(parsed.pathname.replace(/^\//, '')),
  };
}

function readLocalEnvFile(): Record<string, string> {
  const file = join(process.cwd(), '.env.local');
  if (!existsSync(file)) return {};
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(line => line.trim() && !line.trim().startsWith('#'))
    .reduce<Record<string, string>>((acc, line) => {
      const index = line.indexOf('=');
      if (index > 0) {
        acc[line.slice(0, index).trim()] = line.slice(index + 1).trim();
      }
      return acc;
    }, {});
}

/**
 * 解析独立的 PostgreSQL 测试连接。
 * 优先使用 BOMBCAT_TEST_DATABASE_URL；否则用 .env.local 的连接参数配合 BOMBCAT_TEST_DB_NAME。
 * 任一路径都要求库名把 test 作为独立词元，避免误连开发库或生产库。
 */
export function resolvePgTestEnv(): PgTestEnv | null {
  const explicit = process.env.BOMBCAT_TEST_DATABASE_URL;
  if (explicit && isTestDatabaseUrl(explicit)) {
    return parseUrl(explicit);
  }
  const name = process.env.BOMBCAT_TEST_DB_NAME;
  if (!name || !isTestDatabaseName(name)) {
    return null;
  }
  const file = readLocalEnvFile();
  const host = file.BOMBCAT_DB_HOST;
  const user = file.BOMBCAT_DB_USER;
  if (!host || !user) return null;
  const port = Number(file.BOMBCAT_DB_PORT ?? 5432);
  const password = file.BOMBCAT_DB_PASSWORD ?? '';
  const url = `postgres://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${name}`;
  return { url, host, port, user, password, database: name };
}

/** 写库类用例必须显式确认，且连接必须指向测试库。 */
export const pgWriteTestsEnabled =
  process.env.BOMBCAT_TEST_DB_CONFIRM === '1' && resolvePgTestEnv() !== null;

/** 让 readiness/drift 用例优先使用专用测试账号，避免回落到 .env.local 的开发账号。 */
export function applyTestDatabaseOverrides(env: Record<string, string>): Record<string, string> {
  const resolved = resolvePgTestEnv();
  if (resolved) {
    env.BOMBCAT_DB_HOST = resolved.host;
    env.BOMBCAT_DB_PORT = String(resolved.port);
    env.BOMBCAT_DB_USER = resolved.user;
    env.BOMBCAT_DB_PASSWORD = resolved.password;
    env.BOMBCAT_DB_NAME = resolved.database;
  }
  return env;
}

/** 启动真实服务端子进程所需的数据库环境。 */
export function pgServerEnv(
  env: PgTestEnv,
  extra: Record<string, string> = {}
): Record<string, string> {
  return {
    NODE_ENV: 'production',
    BOMBCAT_STORE: 'postgres',
    BOMBCAT_DB_HOST: env.host,
    BOMBCAT_DB_PORT: String(env.port),
    BOMBCAT_DB_USER: env.user,
    BOMBCAT_DB_PASSWORD: env.password,
    BOMBCAT_DB_NAME: env.database,
    BOMBCAT_APP_KEYS: 'm6-postgres-test-keys',
    BOMBCAT_LOG_DIR: '/tmp/boomcat-pg-test-logs',
    ...extra,
  };
}
