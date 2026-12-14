/**
 * 多人联机 Socket 测试公共客户端：真实游客会话 + Socket.IO 连接与 ack 封装。
 * 供昵称、房主移出等用例复用，避免每个用例重复实现连接与房间事件收集。
 */
import { io, type Socket } from 'socket.io-client';
import { fetchWithRetry } from './helpers';

export interface Guest {
  guestId: string;
  sessionToken: string;
}

export interface Ack {
  ok: boolean;
  code?: string;
  message?: string;
  data?: any;
}

let sequence = 0;

export async function createGuest(baseUrl: string): Promise<Guest> {
  const response = await fetch(`${baseUrl}/api/v1/guests`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  const body = (await response.json()) as { ok: boolean; data: Guest };
  return body.data;
}

export async function waitReady(baseUrl: string): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const response = await fetchWithRetry(`${baseUrl}/readyz`);
    if (response.status === 200) return;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('服务未就绪');
}

export async function waitUntil(
  condition: () => boolean,
  timeoutMs: number,
  label: string
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (condition()) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error(`等待超时：${label}`);
}

export class RoomClient {
  room: any = null;
  removed = false;
  socket: Socket;

  constructor(baseUrl: string, public guest: Guest, private prefix = 'mp') {
    this.socket = io(baseUrl, {
      transports: ['websocket'],
      reconnection: false,
      auth: { token: guest.sessionToken },
    });
    this.socket.on('room.updated', (payload: any) => {
      if (payload?.data?.room) this.room = payload.data.room;
    });
    this.socket.on('room.dissolved', (payload: any) => {
      if (payload?.data?.room) this.room = payload.data.room;
    });
    this.socket.on('room.removed', () => {
      this.removed = true;
      this.room = null;
    });
  }

  ready(): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('连接超时')), 10_000);
      this.socket.once('session.ready', () => {
        clearTimeout(timer);
        resolve();
      });
      this.socket.once('session.error', (error: unknown) => {
        clearTimeout(timer);
        reject(new Error(JSON.stringify(error)));
      });
    });
  }

  async emit(event: string, payload: Record<string, unknown> = {}): Promise<Ack> {
    return this.socket.timeout(6_000).emitWithAck(event, {
      v: 1,
      type: event,
      reqId: `${this.prefix}-${Date.now()}-${sequence++}`,
      payload,
    });
  }

  close(): void {
    this.socket.close();
  }
}
