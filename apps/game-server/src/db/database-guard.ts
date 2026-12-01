/**
 * 测试库识别与迁移环境保护。
 *
 * 库名必须把 test 作为独立词元：test、bombcat_test、test_ci、bombcat-test 视为测试库；
 * contest、latest、bombcat_dev 不是测试库，避免子串匹配把测试写进非测试库。
 */
export function isTestDatabaseName(name: string | undefined): boolean {
  if (!name) {
    return false;
  }
  return /(^|[_-])test([_-]|$)/.test(name.trim().toLowerCase());
}

/** 连接串中的库名同样按词元判断；解析失败一律视为非测试库。 */
export function isTestDatabaseUrl(url: string | undefined): boolean {
  if (!url) {
    return false;
  }
  try {
    const { pathname } = new URL(url);
    const name = decodeURIComponent(pathname.replace(/^\//, ''));
    return isTestDatabaseName(name);
  } catch {
    return false;
  }
}

export const MIGRATION_CONFIRM_ENV = 'BOMBCAT_MIGRATION_CONFIRM';

export interface MigrationGuardInput {
  /** TypeORM 子命令，例如 migration:run、migration:revert、migration:show。 */
  command: string | undefined;
  /** 本次迁移的目标数据库名。 */
  database: string;
  /** 是否显式设置了 BOMBCAT_MIGRATION_CONFIRM=1。 */
  confirm: boolean;
}

/**
 * 迁移环境保护：
 * - migration:run 对非测试库必须显式确认，测试库可直接执行；
 * - migration:revert 会删表，任何库都必须显式确认；
 * - migration:show 等只读命令不受限制。
 */
export function assertMigrationAllowed(input: MigrationGuardInput): void {
  if (input.command === 'migration:run') {
    if (isTestDatabaseName(input.database) || input.confirm) {
      return;
    }
    throw new Error(
      `拒绝对非测试库 ${input.database} 执行迁移；确认目标库无误后设置 ${MIGRATION_CONFIRM_ENV}=1 重试`
    );
  }
  if (input.command === 'migration:revert') {
    if (input.confirm) {
      return;
    }
    throw new Error(
      `migration:revert 会删除业务表，必须显式设置 ${MIGRATION_CONFIRM_ENV}=1（目标库 ${input.database}）`
    );
  }
}
