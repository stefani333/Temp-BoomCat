import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadLocalEnv, resolveRuntimeEnv } from '../src/env/local-env';

const tempDirs: string[] = [];

function makeEnvFile(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'bombcat-env-'));
  tempDirs.push(dir);
  const file = join(dir, '.env.local');
  writeFileSync(file, content, 'utf8');
  return file;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('resolveRuntimeEnv', () => {
  it('development 与 test 保持原值', () => {
    expect(resolveRuntimeEnv('development')).toBe('development');
    expect(resolveRuntimeEnv('test')).toBe('test');
  });

  it('production 与其他取值一律按生产处理', () => {
    expect(resolveRuntimeEnv('production')).toBe('production');
    expect(resolveRuntimeEnv('staging')).toBe('production');
    expect(resolveRuntimeEnv('')).toBe('production');
    expect(resolveRuntimeEnv(undefined)).toBe('production');
  });
});

describe('loadLocalEnv', () => {
  it('development 下加载文件内容', () => {
    const envFile = makeEnvFile('BOMBCAT_DB_USER=file_user\nBOMBCAT_DB_PASSWORD=file_secret\n');
    const target: NodeJS.ProcessEnv = {};
    const result = loadLocalEnv({ envFile, nodeEnv: 'development', target });
    expect(result.loaded).toBe(true);
    expect(target.BOMBCAT_DB_USER).toBe('file_user');
    expect(target.BOMBCAT_DB_PASSWORD).toBe('file_secret');
    expect(result.appliedKeys).toEqual(['BOMBCAT_DB_USER', 'BOMBCAT_DB_PASSWORD']);
  });

  it('test 下同样加载文件内容', () => {
    const envFile = makeEnvFile('BOMBCAT_DB_NAME=file_db\n');
    const target: NodeJS.ProcessEnv = {};
    const result = loadLocalEnv({ envFile, nodeEnv: 'test', target });
    expect(result.loaded).toBe(true);
    expect(target.BOMBCAT_DB_NAME).toBe('file_db');
  });

  it('production 下即使文件存在也不加载', () => {
    const envFile = makeEnvFile('BOMBCAT_DB_USER=file_user\nBOMBCAT_DB_PASSWORD=file_secret\n');
    const target: NodeJS.ProcessEnv = {};
    const result = loadLocalEnv({ envFile, nodeEnv: 'production', target });
    expect(result.loaded).toBe(false);
    expect(result.appliedKeys).toEqual([]);
    expect(target.BOMBCAT_DB_USER).toBeUndefined();
    expect(target.BOMBCAT_DB_PASSWORD).toBeUndefined();
  });

  it('NODE_ENV 缺失时按生产处理且不读取文件', () => {
    delete process.env.NODE_ENV;
    const envFile = makeEnvFile('BOMBCAT_DB_PASSWORD=file_secret\n');
    const target: NodeJS.ProcessEnv = {};
    const result = loadLocalEnv({ envFile, nodeEnv: undefined, target });
    expect(result.loaded).toBe(false);
    expect(target.BOMBCAT_DB_PASSWORD).toBeUndefined();
  });

  it('已存在的进程环境变量不被文件覆盖', () => {
    const envFile = makeEnvFile('BOMBCAT_DB_USER=file_user\nBOMBCAT_DB_PASSWORD=file_secret\n');
    const target: NodeJS.ProcessEnv = {
      BOMBCAT_DB_USER: 'process_user',
      BOMBCAT_DB_PASSWORD: 'process_secret',
    };
    const result = loadLocalEnv({ envFile, nodeEnv: 'development', target });
    expect(target.BOMBCAT_DB_USER).toBe('process_user');
    expect(target.BOMBCAT_DB_PASSWORD).toBe('process_secret');
    expect(result.appliedKeys).toEqual([]);
  });

  it('只补齐缺失的键，不清空既有多余环境变量', () => {
    const envFile = makeEnvFile('BOMBCAT_DB_USER=file_user\nBOMBCAT_DB_NAME=file_db\n');
    const target: NodeJS.ProcessEnv = { BOMBCAT_DB_USER: 'process_user', PATH: '/usr/bin' };
    loadLocalEnv({ envFile, nodeEnv: 'development', target });
    expect(target.BOMBCAT_DB_USER).toBe('process_user');
    expect(target.BOMBCAT_DB_NAME).toBe('file_db');
    expect(target.PATH).toBe('/usr/bin');
  });

  it('文件不存在时安全返回未加载', () => {
    const missing = join(tmpdir(), 'bombcat-env-not-exists', '.env.local');
    const target: NodeJS.ProcessEnv = {};
    const result = loadLocalEnv({ envFile: missing, nodeEnv: 'development', target });
    expect(result.loaded).toBe(false);
    expect(result.appliedKeys).toEqual([]);
  });

  it('忽略注释行并解析带引号的值', () => {
    const envFile = makeEnvFile('# 注释\n\nBOMBCAT_DB_USER="quoted_user"\nBOMBCAT_DB_NAME=\'single_db\'\n');
    const target: NodeJS.ProcessEnv = {};
    loadLocalEnv({ envFile, nodeEnv: 'development', target });
    expect(target.BOMBCAT_DB_USER).toBe('quoted_user');
    expect(target.BOMBCAT_DB_NAME).toBe('single_db');
  });
});
