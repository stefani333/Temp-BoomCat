import { DataSource } from 'typeorm';
import { createDataSourceOptions } from './data-source-options';
import { loadLocalEnv } from '../env/local-env';

/**
 * TypeORM CLI 专用入口，仅由迁移命令加载，不参与服务启动。
 * 用法：typeorm migration:run -d dist/db/data-source.cli.js
 */
loadLocalEnv();

export default new DataSource(createDataSourceOptions());
