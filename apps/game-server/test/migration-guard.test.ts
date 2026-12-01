import { describe, expect, it } from 'vitest';
import {
  assertMigrationAllowed,
  isTestDatabaseName,
  isTestDatabaseUrl,
} from '../src/db/database-guard';

describe('isTestDatabaseName', () => {
  it('test 作为独立词元时识别为测试库', () => {
    expect(isTestDatabaseName('test')).toBe(true);
    expect(isTestDatabaseName('bombcat_test')).toBe(true);
    expect(isTestDatabaseName('bombcat_test_ci')).toBe(true);
    expect(isTestDatabaseName('test_bombcat')).toBe(true);
    expect(isTestDatabaseName('bombcat-test')).toBe(true);
    expect(isTestDatabaseName('BOMBCAT_TEST')).toBe(true);
  });

  it('仅包含 test 子串不算测试库', () => {
    expect(isTestDatabaseName('contest')).toBe(false);
    expect(isTestDatabaseName('latest')).toBe(false);
    expect(isTestDatabaseName('attested_db')).toBe(false);
    expect(isTestDatabaseName('testing')).toBe(false);
  });

  it('开发库与空值不算测试库', () => {
    expect(isTestDatabaseName('bombcat_dev')).toBe(false);
    expect(isTestDatabaseName('bombcat')).toBe(false);
    expect(isTestDatabaseName('')).toBe(false);
    expect(isTestDatabaseName(undefined)).toBe(false);
  });
});

describe('isTestDatabaseUrl', () => {
  it('按连接串中的库名判断', () => {
    expect(isTestDatabaseUrl('postgres://user:pass@127.0.0.1:5432/bombcat_test')).toBe(true);
    expect(isTestDatabaseUrl('postgres://user:pass@127.0.0.1:5432/bombcat-test')).toBe(true);
  });

  it('非测试库与非法连接串一律拒绝', () => {
    expect(isTestDatabaseUrl('postgres://user:pass@127.0.0.1:5432/bombcat_dev')).toBe(false);
    expect(isTestDatabaseUrl('postgres://user:pass@127.0.0.1:5432/contest')).toBe(false);
    expect(isTestDatabaseUrl('not-a-url')).toBe(false);
    expect(isTestDatabaseUrl('')).toBe(false);
    expect(isTestDatabaseUrl(undefined)).toBe(false);
  });
});

describe('assertMigrationAllowed', () => {
  it('非测试库执行 migration:run 需要显式确认', () => {
    expect(() =>
      assertMigrationAllowed({ command: 'migration:run', database: 'bombcat_dev', confirm: false })
    ).toThrow(/BOMBCAT_MIGRATION_CONFIRM=1/);
  });

  it('非测试库确认后可执行 migration:run', () => {
    expect(() =>
      assertMigrationAllowed({ command: 'migration:run', database: 'bombcat_dev', confirm: true })
    ).not.toThrow();
  });

  it('测试库执行 migration:run 不需要确认', () => {
    expect(() =>
      assertMigrationAllowed({ command: 'migration:run', database: 'bombcat_test', confirm: false })
    ).not.toThrow();
  });

  it('migration:revert 在任何库都需要确认', () => {
    expect(() =>
      assertMigrationAllowed({ command: 'migration:revert', database: 'bombcat_test', confirm: false })
    ).toThrow(/migration:revert/);
    expect(() =>
      assertMigrationAllowed({ command: 'migration:revert', database: 'bombcat_test', confirm: true })
    ).not.toThrow();
  });

  it('只读命令与非迁移命令不受限制', () => {
    expect(() =>
      assertMigrationAllowed({ command: 'migration:show', database: 'bombcat_dev', confirm: false })
    ).not.toThrow();
    expect(() =>
      assertMigrationAllowed({ command: undefined, database: 'bombcat_dev', confirm: false })
    ).not.toThrow();
  });
});
