import { Inject, OnWSConnection, OnWSDisConnection, WSController } from '@midwayjs/core';
import { Context } from '@midwayjs/socketio';

/**
 * 本阶段只验证 Socket.IO 与 HTTP 服务共用端口、连接可建立与断开，
 * 不实现任何游戏协议事件，也不向客户端推送任何对局信息。
 */
@WSController('/')
export class ConnectionProbeController {
  @Inject()
  ctx!: Context;

  @OnWSConnection()
  async onConnection(): Promise<void> {
    // 连接能力探针，无业务处理。
  }

  @OnWSDisConnection()
  async onDisconnection(): Promise<void> {
    // 断开能力探针，无业务处理。
  }
}
