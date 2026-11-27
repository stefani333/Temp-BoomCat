import { MidwayConfig } from '@midwayjs/core';
import { join } from 'path';

export default {
  // koa 组件要求必须配置 keys。生产环境必须通过环境变量提供，仓库内不保存真实密钥。
  keys: (process.env.BOMBCAT_APP_KEYS ?? 'bombcat-dev-only-key').split(','),
  koa: {
    port: Number(process.env.BOMBCAT_SERVER_PORT ?? 7001),
    hostname: process.env.BOMBCAT_SERVER_HOST ?? '127.0.0.1',
  },
  // 不配置端口时，Socket.IO 组件会附加到 koa 的 HTTP 服务，共用同一端口。
  socketIO: {},
  midwayLogger: {
    default: {
      // 默认日志目录位于用户主目录，可能不可写；这里固定到应用目录内，生产可用环境变量覆盖。
      dir: process.env.BOMBCAT_LOG_DIR ?? join(__dirname, '../../logs'),
    },
  },
} as MidwayConfig;
