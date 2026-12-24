import { App, CommonJSFileDetector, Configuration, Inject } from '@midwayjs/core';
import * as koa from '@midwayjs/koa';
import * as socketio from '@midwayjs/socketio';
import { join } from 'path';
import { MultiplayerService } from './multiplayer.service';
import { RealtimeService } from './realtime/realtime.service';
import { SchedulerService } from './jobs/scheduler.service';
import { AdminRuntime } from './admin/runtime';
import { requestIdMiddleware } from './common/request-id';

@Configuration({
  imports: [koa, socketio],
  importConfigs: [join(__dirname, './config')],
  // Midway 4 通过 detector 扫描并注册提供者与控制器，默认扫描 baseDir（生产为 dist）。
  detector: new CommonJSFileDetector(),
})
export class MainConfiguration {
  @App()
  app!: koa.IMidwayKoaApplication;

  @Inject()
  multiplayerService!: MultiplayerService;

  @Inject()
  realtimeService!: RealtimeService;

  @Inject()
  schedulerService!: SchedulerService;

  @Inject()
  adminRuntime!: AdminRuntime;

  async onReady(): Promise<void> {
    // 在服务开始处理请求前注册，保证所有接口（含错误响应与 404）都带追踪 ID。
    this.app.useMiddleware(requestIdMiddleware);
  }

  async onServerReady(): Promise<void> {
    // 先输出进程已监听，供部署与冒烟脚本判断启动阶段；业务就绪以 initialized 事件为准。
    process.stdout.write(
      JSON.stringify({
        module: 'game-server',
        event: 'ready',
        pid: process.pid,
        port: Number(this.app.getPort()),
        initialized: false,
      }) + '\n'
    );
    // 启动恢复在后台执行；恢复完成前业务入口返回 503，避免旧连接被误认为在线。
    void this.initialize();
  }

  private async initialize(): Promise<void> {
    try {
      await this.multiplayerService.ensureReady();
      this.realtimeService.init();
      this.schedulerService.start();
      const recovery = this.multiplayerService.recovery;      process.stdout.write(
        JSON.stringify({
          module: 'game-server',
          event: 'initialized',
          pid: process.pid,
          port: Number(this.app.getPort()),
          store: this.multiplayerService.persistenceService.mode,
          recoveredRooms: recovery?.recoveredRooms ?? 0,
          recoveredGames: recovery?.recoveredGames ?? 0,
          isolatedRooms: recovery?.isolatedRooms.length ?? 0,
        }) + '\n'
      );
      // 后台初始化失败不阻断游戏服务，仅记录安全事件，由 /api/admin 返回 503。
      void this.adminRuntime.ensureReady().then(
        () => {
          process.stdout.write(
            JSON.stringify({
              module: 'game-server',
              event: 'admin_ready',
              pid: process.pid,
            }) + '\n'
          );
        },
        () => {
          process.stdout.write(
            JSON.stringify({
              module: 'game-server',
              event: 'admin_degraded',
              pid: process.pid,
              reason: 'admin_initialization_failed',
            }) + '\n'
          );
        }
      );
    } catch (error) {
      process.stdout.write(
        JSON.stringify({
          module: 'game-server',
          event: 'degraded',
          pid: process.pid,
          port: Number(this.app.getPort()),
          reason: 'startup_initialization_failed',
          error: error instanceof Error ? error.name : 'unknown',
        }) + '\n'
      );
    }
  }

  async onStop(): Promise<void> {
    this.schedulerService.stop();
    await this.multiplayerService.persistenceService.close().catch(() => undefined);
  }
}
