import { afterEach, describe, expect, it } from 'vitest';
import { createDataSourceOptions, parseDbSsl } from '../src/db/data-source-options';

const ENV_KEYS = [
  'BOMBCAT_DB_HOST',
  'BOMBCAT_DB_PORT',
  'BOMBCAT_DB_USER',
  'BOMBCAT_DB_PASSWORD',
  'BOMBCAT_DB_NAME',
  'BOMBCAT_DB_SSL',
  'BOMBCAT_DB_CONNECT_TIMEOUT_MS',
  'BOMBCAT_DB_POOL_MAX',
] as const;

const original = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = original[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

function clearDbEnv(): void {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
}

describe('parseDbSsl', () => {
  it('未设置或 false 时关闭 TLS', () => {
    expect(parseDbSsl(undefined)).toBe(false);
    expect(parseDbSsl('')).toBe(false);
    expect(parseDbSsl('false')).toBe(false);
    expect(parseDbSsl('FALSE')).toBe(false);
    expect(parseDbSsl('0')).toBe(false);
  });

  it('true 时启用 TLS 并强制校验证书', () => {
    expect(parseDbSsl('true')).toEqual({ rejectUnauthorized: true });
    expect(parseDbSsl(' TRUE ')).toEqual({ rejectUnauthorized: true });
    expect(parseDbSsl('1')).toEqual({ rejectUnauthorized: true });
  });

  it('非法取值直接报错，不静默关闭 TLS', () => {
    expect(() => parseDbSsl('yes')).toThrow(/BOMBCAT_DB_SSL/);
    expect(() => parseDbSsl('require')).toThrow(/BOMBCAT_DB_SSL/);
    expect(() => parseDbSsl('no-verify')).toThrow(/BOMBCAT_DB_SSL/);
  });
});

describe('createDataSourceOptions', () => {
  it('默认关闭 TLS 并使用开发默认值', () => {
    clearDbEnv();
    const options = createDataSourceOptions();
    expect(options.ssl).toBe(false);
    expect(options.host).toBe('127.0.0.1');
    expect(options.port).toBe(5432);
    expect(options.username).toBe('bombcat');
    expect(options.database).toBe('bombcat');
  });

  it('读取 BOMBCAT_DB_SSL=true 并保留证书校验', () => {
    clearDbEnv();
    process.env.BOMBCAT_DB_SSL = 'true';
    const options = createDataSourceOptions();
    expect(options.ssl).toEqual({ rejectUnauthorized: true });
  });

  it('非法 SSL 取值在创建配置时即失败', () => {
    clearDbEnv();
    process.env.BOMBCAT_DB_SSL = 'on';
    expect(() => createDataSourceOptions()).toThrow(/BOMBCAT_DB_SSL/);
  });

  it('读取连接超时与连接池上限', () => {
    clearDbEnv();
    process.env.BOMBCAT_DB_CONNECT_TIMEOUT_MS = '5000';
    process.env.BOMBCAT_DB_POOL_MAX = '20';
    const extra = createDataSourceOptions().extra as Record<string, unknown>;
    expect(extra.connectionTimeoutMillis).toBe(5000);
    expect(extra.max).toBe(20);
  });

  it('非法数字回退到默认值', () => {
    clearDbEnv();
    process.env.BOMBCAT_DB_PORT = 'abc';
    process.env.BOMBCAT_DB_POOL_MAX = '-1';
    const options = createDataSourceOptions();
    const extra = options.extra as Record<string, unknown>;
    expect(options.port).toBe(5432);
    expect(extra.max).toBe(10);
  });
});
