import { Controller, Get, Inject } from '@midwayjs/core';
import { Context } from '@midwayjs/koa';
import { DatabaseService } from '../service/database.service';
import { MultiplayerService } from '../multiplayer.service';

@Controller('/')
export class HealthController {
  @Inject()
  ctx!: Context;

  @Inject()
  databaseService!: DatabaseService;

  @Inject()
  multiplayerService!: MultiplayerService;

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
    if (this.multiplayerService.persistenceService.mode === 'memory') {
      this.ctx.status = this.multiplayerService.ready ? 200 : 503;
      this.ctx.body = {
        status: this.multiplayerService.ready ? 'ready' : 'not_ready',
        checks: {
          database: 'memory',
          migrations: 'skipped',
          recovery: this.multiplayerService.ready ? 'ok' : 'pending',
        },
        reason: this.multiplayerService.ready ? null : 'recovery_incomplete',
        migrations: null,
      };
      return;
    }
    const result = await this.databaseService.check();
    if (result.ready && !this.multiplayerService.ready) {
      this.ctx.status = 503;
      this.ctx.body = {
        status: 'not_ready',
        checks: { ...result.checks, recovery: 'pending' },
        reason: 'recovery_incomplete',
        migrations: result.details ?? null,
      };
      return;
    }
    this.ctx.status = result.ready ? 200 : 503;
    this.ctx.body = {
      status: result.ready ? 'ready' : 'not_ready',
      checks: { ...result.checks, recovery: this.multiplayerService.ready ? 'ok' : 'pending' },
      reason: result.reason ?? null,
      migrations: result.details ?? null,
    };
  }
}
