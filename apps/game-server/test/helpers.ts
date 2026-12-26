import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import { io, type Socket } from 'socket.io-client';

export const serverDir = process.cwd();
export const READY_TIMEOUT_MS = 20_000;

export interface RunningServer {
  child: ChildProcessWithoutNullStreams;
  baseUrl: string;
  port: number;
  stdout: () => string;
}

export interface SocketProbe {
  id: string;
  connected: boolean;
  disconnect: () => Promise<boolean>;
}

export function startServer(extraEnv: Record<string, string>): Promise<RunningServer> {
  let buffer = '';
  // Windows 的 child.kill('SIGTERM') 会强制终止进程，无法运行 Midway 的退出钩子。
  // 仅在测试子进程中桥接信号，仍由实际的退出处理器决定退出码。
  const windows = process.platform === 'win32';
  const args = windows
    ? ['-e', "process.once('message', signal => process.emit(signal)); require('./bootstrap.js')"]
    : ['bootstrap.js'];
  const child = spawn(process.execPath, args, {
    cwd: serverDir,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      BOMBCAT_SERVER_PORT: '0',
      ...extraEnv,
    },
    stdio: windows ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'],
  });

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`服务未在 ${READY_TIMEOUT_MS}ms 内输出 ready 行，已收集输出：${buffer}`));
    }, READY_TIMEOUT_MS);

    const onData = (chunk: Buffer) => {
      buffer += chunk.toString();
      for (const line of buffer.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
          continue;
        }
        try {
          const event = JSON.parse(trimmed) as { event?: string; port?: number };
          if (event.event === 'ready' && typeof event.port === 'number') {
            clearTimeout(timer);
            child.stdout.off('data', onData);
            resolve({
              child,
              baseUrl: `http://127.0.0.1:${event.port}`,
              port: event.port,
              stdout: () => buffer,
            });
          }
        } catch {
          // 非结构化日志行，忽略。
        }
      }
    };

    child.stdout.on('data', onData);
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`服务在就绪前退出，退出码 ${code}，输出：${buffer}`));
    });
  });
}

export async function stopServer(
  server: RunningServer,
  signal: NodeJS.Signals = 'SIGTERM'
): Promise<number | null> {
  if (server.child.exitCode !== null) {
    return server.child.exitCode;
  }
  if (server.child.connected && signal === 'SIGTERM') server.child.send(signal);
  else server.child.kill(signal);
  return Promise.race([
    waitForExit(server.child),
    new Promise<number>(resolve => setTimeout(() => resolve(-1), 15_000)),
  ]);
}

export async function fetchWithRetry(url: string): Promise<Response> {
  const deadline = Date.now() + 10_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      return await fetch(url);
    } catch (err) {
      lastError = err;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  throw lastError;
}

export function waitForExit(process: ChildProcessWithoutNullStreams): Promise<number | null> {
  if (process.exitCode !== null) {
    return Promise.resolve(process.exitCode);
  }
  return new Promise(resolve => {
    process.once('exit', code => resolve(code));
  });
}

export async function isPortClosed(port: number): Promise<boolean> {
  try {
    await fetch(`http://127.0.0.1:${port}/healthz`);
    return false;
  } catch {
    return true;
  }
}

/**
 * 通过真实 HTTP 端口建立 Socket.IO 连接。
 * 返回的 disconnect 会等待客户端真正断开后再结束，避免测试残留连接。
 */
export function connectSocket(baseUrl: string): Promise<SocketProbe> {
  const socket: Socket = io(baseUrl, {
    transports: ['websocket'],
    timeout: 5_000,
    reconnection: false,
  });

  return new Promise<SocketProbe>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Socket.IO 连接超时')), 6_000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve({
        id: socket.id ?? '',
        connected: socket.connected,
        disconnect: () =>
          new Promise<boolean>(resolveDisconnect => {
            const closeTimer = setTimeout(() => resolveDisconnect(false), 5_000);
            socket.once('disconnect', () => {
              clearTimeout(closeTimer);
              resolveDisconnect(true);
            });
            socket.close();
          }),
      });
    });
    socket.once('connect_error', err => {
      clearTimeout(timer);
      socket.close();
      reject(err);
    });
  });
}
