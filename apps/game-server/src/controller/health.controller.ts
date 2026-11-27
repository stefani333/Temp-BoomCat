import { Controller, Get, Inject } from '@midwayjs/core';
import { Context } from '@midwayjs/koa';
import { DatabaseService } from '../service/database.service';

@Controller('/')
export class HealthController {
  @Inject()
  ctx!: Context;

  @Inject()
  databaseService!: DatabaseService;

  /**
   * 存活探针：只表示进程可响应，不检查数据库。
   */
  @Get('/healthz')
  async health(): Promise<{ status: 'ok'; uptimeSeconds: number }> {
    return { status: 'ok', uptimeSeconds: Math.round(process.uptime()) };
  }

  /**
   * 就绪探针：数据库连通且迁移状态一致时返回 200，否则返回 503。
   * 响应包含三方比对细节，便于运维定位是待执行还是未登记不一致。
   */
  @Get('/readyz')
  async ready(): Promise<void> {
    const result = await this.databaseService.check();
    this.ctx.status = result.ready ? 200 : 503;
    this.ctx.body = {
      status: result.ready ? 'ready' : 'not_ready',
      checks: result.checks,
      reason: result.reason ?? null,
      migrations: result.details ?? null,
    };
  }
}
