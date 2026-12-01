import { DataSource } from 'typeorm';
import { createDataSourceOptions } from './data-source-options';
import { assertMigrationAllowed } from './database-guard';
import { loadLocalEnv } from '../env/local-env';

/**
 * TypeORM CLI 专用入口，仅由迁移命令加载，不参与服务启动。
 * 用法：typeorm migration:run -d dist/db/data-source.cli.js
 * 迁移前先做环境保护：非测试库需显式确认，回滚任何时候都需要确认。
 */
loadLocalEnv();

assertMigrationAllowed({
  command: process.argv.find(arg => arg.startsWith('migration:')),
  database: process.env.BOMBCAT_DB_NAME ?? 'bombcat',
  confirm: process.env.BOMBCAT_MIGRATION_CONFIRM === '1',
});

export default new DataSource(createDataSourceOptions());
