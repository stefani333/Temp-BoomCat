import { SNAPSHOT_SCHEMA_VERSION, type ParseSnapshotOptions, type ParseSnapshotResult, type SnapshotError, type SnapshotMigration } from './types';
import { SnapshotValidationError, failValidation, validateSnapshot } from './validate';

/**
 * 已登记的快照迁移。
 * 只登记有真实依据的迁移：当前只有版本 1，没有任何历史快照格式，因此列表为空。
 * 后续新增版本时在此追加 { from, to, migrate }，migrate 只做结构改写，不猜字段。
 */
export const SNAPSHOT_MIGRATIONS: readonly SnapshotMigration[] = [];

function toError(err: unknown): SnapshotError {
  if (err instanceof SnapshotValidationError) {
    return { code: err.code, path: err.path, detail: err.detail };
  }
  return {
    code: 'invalid_input',
    path: 'snapshot',
    detail: err instanceof Error ? err.message : '未知的解析错误',
  };
}

function readSchemaVersion(input: unknown): number {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    failValidation('invalid_input', 'snapshot', '快照必须是普通对象');
  }
  const record = input as Record<string, unknown>;
  if (!('schemaVersion' in record)) {
    failValidation('missing_schema_version', 'snapshot.schemaVersion', '缺少 Schema 版本字段');
  }
  const version = record.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 0) {
    failValidation('invalid_schema_version', 'snapshot.schemaVersion', 'Schema 版本必须是非负整数');
  }
  return version;
}

function applyMigrations(
  input: unknown,
  migrations: readonly SnapshotMigration[]
): unknown {
  let current = input;
  let version = readSchemaVersion(current);
  const visited = new Set<number>([version]);

  while (version !== SNAPSHOT_SCHEMA_VERSION) {
    if (version > SNAPSHOT_SCHEMA_VERSION) {
      failValidation(
        'unsupported_schema_version',
        'snapshot.schemaVersion',
        `版本 ${version} 高于当前支持版本 ${SNAPSHOT_SCHEMA_VERSION}，拒绝降级`
      );
    }
    const migration = migrations.find((item) => item.from === version);
    if (!migration) {
      failValidation(
        'migration_missing',
        'snapshot.schemaVersion',
        `版本 ${version} 没有登记的迁移，无法升级到 ${SNAPSHOT_SCHEMA_VERSION}`
      );
    }
    try {
      current = migration.migrate(current);
    } catch (err) {
      failValidation(
        'migration_failed',
        'snapshot.schemaVersion',
        `版本 ${version} 迁移执行失败：${err instanceof Error ? err.message : '未知错误'}`
      );
    }
    const nextVersion = readSchemaVersion(current);
    if (nextVersion !== migration.to) {
      failValidation(
        'migration_failed',
        'snapshot.schemaVersion',
        `版本 ${version} 的迁移返回版本 ${nextVersion}，与登记目标 ${migration.to} 不一致`
      );
    }
    version = nextVersion;
    if (visited.has(version)) {
      failValidation('migration_failed', 'snapshot.schemaVersion', '迁移链出现循环');
    }
    visited.add(version);
    if (!Number.isInteger(version) || version < 1) {
      failValidation('migration_failed', 'snapshot.schemaVersion', '迁移目标版本号非法');
    }
  }

  return current;
}

/**
 * 解析持久化快照。输入按 unknown 处理，不使用类型断言跳过校验。
 * 校验成功后返回新构造的快照对象，输入对象不会被修改。
 */
export function parseGameSnapshot(
  input: unknown,
  options: ParseSnapshotOptions = {}
): ParseSnapshotResult {
  try {
    const migrations = options.migrations ?? SNAPSHOT_MIGRATIONS;
    const migrated = applyMigrations(input, migrations);
    const value = validateSnapshot(migrated);
    return { ok: true, value };
  } catch (err) {
    return { ok: false, error: toError(err) };
  }
}

export { SNAPSHOT_SCHEMA_VERSION };
