import { CommonJSFileDetector, Configuration, App } from '@midwayjs/core';
import * as koa from '@midwayjs/koa';
import * as socketio from '@midwayjs/socketio';
import { join } from 'path';

@Configuration({
  imports: [koa, socketio],
  importConfigs: [join(__dirname, './config')],
  // Midway 4 通过 detector 扫描并注册提供者与控制器，默认扫描 baseDir（生产为 dist）。
  detector: new CommonJSFileDetector(),
})
export class MainConfiguration {
  @App()
  app!: koa.IMidwayKoaApplication;

  async onServerReady(): Promise<void> {
    // 单行结构化输出，供运维与冒烟脚本判断服务已就绪。
    process.stdout.write(
      JSON.stringify({
        module: 'game-server',
        event: 'ready',
        pid: process.pid,
        port: Number(this.app.getPort()),
      }) + '\n'
    );
  }
}
