/*
 * 测试专用假 Socket。
 * 只实现 MultiplayerApp 实际使用的 socket.io-client 子集：
 * connected / id / on / off / timeout(ms).emit(event, envelope, cb) / connect / disconnect / close。
 * 目的是让真实组件走真实调用链（包括超时机制本身），由测试精确控制 ACK 的到达时机、延迟与丢失，
 * 不在测试中复制任何 ACK 处理或恢复逻辑。
 */
import type { SocketAck } from '../types';

export interface SocketEnvelope {
  v: number;
  type: string;
  reqId: string;
  payload: Record<string, unknown>;
}

export interface RecordedCommand {
  event: string;
  envelope: SocketEnvelope;
  /** 组件为该命令声明的 ACK 超时上限（毫秒）。 */
  timeoutMs: number;
  /** 发出时刻（假定时器下的 Date.now()）。 */
  at: number;
  /** 是否已有结果；重复回执会被忽略，与真实 socket.io 一致。 */
  settled: boolean;
  /** 结果是否来自超时而非服务端回执。 */
  timeoutFired: boolean;
  /** 模拟服务端回执：触发组件注册的 ACK 回调。 */
  respond(ack: SocketAck): void;
}

type Listener = (...args: never[]) => void;

export class FakeSocket {
  connected = false;
  id = 'fake-socket';
  closed = false;
  /** 组件显式调用 connect() 的次数；初始连接由 io() 自动建立，不计入。 */
  connectCalls = 0;
  disconnectCalls = 0;
  readonly commands: RecordedCommand[] = [];
  readonly ioOptions: unknown[] = [];

  #listeners = new Map<string, Set<Listener>>();

  on(event: string, listener: Listener): this {
    const bucket = this.#listeners.get(event) ?? new Set<Listener>();
    bucket.add(listener);
    this.#listeners.set(event, bucket);
    return this;
  }

  off(event: string, listener?: Listener): this {
    if (!listener) {
      this.#listeners.delete(event);
      return this;
    }
    this.#listeners.get(event)?.delete(listener);
    return this;
  }

  /** 与真实 socket 一致：close() 之后不再派发任何事件。 */
  close(): void {
    this.closed = true;
    this.connected = false;
    this.#listeners.clear();
  }

  connect(): this {
    this.connectCalls += 1;
    this.connected = true;
    this.#dispatch('connect');
    return this;
  }

  disconnect(): this {
    this.disconnectCalls += 1;
    this.connected = false;
    this.#dispatch('disconnect');
    return this;
  }

  /** socket.io 的 ACK 超时机制：超时后以 err 回调，等价于服务端未回执。 */
  timeout(ms: number): { emit: (event: string, envelope: SocketEnvelope, callback: AckCallback) => void } {
    return {
      emit: (event, envelope, callback) => {
        this.#record(ms, event, envelope, callback);
      },
    };
  }

  // ---- 测试控制面 ----

  /** 模拟 io() 自动连接成功（服务端尚未推送 session.ready）。 */
  open(): void {
    this.connected = true;
    this.#dispatch('connect');
  }

  /** 模拟服务端主动推送（room.updated / game.view 等广播）。 */
  serverEmit(event: string, payload?: unknown): void {
    this.#dispatch(event, payload);
  }

  count(event: string): number {
    return this.commands.filter(command => command.event === event).length;
  }

  last(event: string): RecordedCommand {
    const commands = this.commands.filter(command => command.event === event);
    const latest = commands[commands.length - 1];
    if (!latest) throw new Error(`客户端没有发出 ${event}`);
    return latest;
  }

  #record(ms: number, event: string, envelope: SocketEnvelope, callback: AckCallback): RecordedCommand {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const command = {
      event,
      envelope,
      timeoutMs: ms,
      at: Date.now(),
      settled: false,
      timeoutFired: false,
      respond: () => {},
    } as RecordedCommand;

    command.respond = (ack: SocketAck) => {
      if (command.settled) return;
      command.settled = true;
      if (timer !== null) clearTimeout(timer);
      callback(null, ack);
    };

    timer = setTimeout(() => {
      if (command.settled) return;
      command.settled = true;
      command.timeoutFired = true;
      callback(new Error(`operation has timed out after ${ms}ms`), undefined);
    }, ms);

    this.commands.push(command);
    return command;
  }

  #dispatch(event: string, payload?: unknown): void {
    const listeners = this.#listeners.get(event);
    if (!listeners) return;
    for (const listener of [...listeners]) {
      (listener as (payload?: unknown) => void)(payload);
    }
  }
}

type AckCallback = (err: unknown, ack?: SocketAck) => void;

let current: FakeSocket | null = null;

/** io() 的替身：每次调用生成一个新的假 Socket，并记录传入的连接参数。 */
export function createFakeSocket(ioOptions?: unknown): FakeSocket {
  current = new FakeSocket();
  current.ioOptions.push(ioOptions);
  return current;
}

export function fakeSocket(): FakeSocket {
  if (!current) throw new Error('假 Socket 尚未创建：组件可能还没有调用 io()');
  return current;
}

export function resetFakeSocket(): void {
  current = null;
}
