/*
 * MultiplayerApp 的 ACK 超时恢复测试。
 * 使用真实组件与真实 ACK 处理链路（emit / handleAck / recoverFromTimeout / applyRoomAck / runOnce），
 * 只把 socket.io-client 替换为可控假 Socket，以便精确控制 ACK 的延迟、丢失与超时。
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MultiplayerApp } from './MultiplayerApp';
import { fakeSocket, resetFakeSocket, type FakeSocket } from './testing/fakeSocket';
import { makeGameView, makeMembers, makeRoom, seedSession } from './testing/fixtures';
import type { RoomView } from './types';

vi.mock('socket.io-client', async () => {
  const { createFakeSocket } = await import('./testing/fakeSocket');
  return { io: (options?: unknown) => createFakeSocket(options) };
});

/** 让 React 处理完已排队的微任务（例如 ACK 回调触发的状态更新）。 */
async function flush(): Promise<void> {
  await act(async () => {});
}

/** 推进假定时器并刷新随后的状态更新，不使用随机等待。 */
async function advance(ms: number): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await flush();
}

/** 挂载组件并进入指定房间（等价于连上服务端、收到 session.ready 与 room.updated 广播）。 */
async function mountInRoom(room: RoomView): Promise<FakeSocket> {
  seedSession();
  render(<MultiplayerApp onExit={() => {}} />);
  await flush();
  const socket = fakeSocket();
  act(() => {
    socket.open();
  });
  act(() => {
    socket.serverEmit('session.ready');
  });
  act(() => {
    socket.serverEmit('room.updated', { data: { room } });
  });
  return socket;
}

function clickReady(): void {
  fireEvent.click(screen.getByRole('button', { name: '准备' }));
}

function clickStart(): void {
  fireEvent.click(screen.getByRole('button', { name: '开始游戏' }));
}

function expectTableHand(count: number): void {
  expect(screen.getByRole('heading', { name: `我的手牌（${count}）` })).toBeTruthy();
}

beforeEach(() => {
  vi.useFakeTimers();
  resetFakeSocket();
});

describe('连接传输兼容', () => {
  it('先走 HTTPS 轮询并允许回退，避免仅放行 HTTPS 的网络误报联机不可用', async () => {
    seedSession();
    render(<MultiplayerApp onExit={() => {}} />);
    await flush();
    const options = fakeSocket().ioOptions[0] as { transports?: string[]; tryAllTransports?: boolean };
    expect(options.transports).toEqual(['polling', 'websocket']);
    expect(options.tryAllTransports).toBe(true);
  });
});

describe('开局（room.start）ACK 异常恢复', () => {
  it('场景 3：ACK 延迟超过 8 秒时先同步权威状态并进入对局', async () => {
    const socket = await mountInRoom(makeRoom({ roomVersion: 5 }));

    await act(async () => {
      clickStart();
    });
    expect(socket.count('room.start')).toBe(1);
    expect(socket.last('room.start').timeoutMs).toBe(8000);

    // 未到超时阈值不应触发同步。
    await advance(7999);
    expect(socket.count('room.sync')).toBe(0);

    await advance(1);
    expect(socket.count('room.sync')).toBe(1);
    expect(socket.last('room.sync').timeoutMs).toBe(4000);
    expect(screen.getByText('网络有点慢，正在查看房间…')).toBeTruthy();

    // 服务端的 room.sync 正常返回：携带已抽过一张牌的权威对局视图（手牌 6、第 2 回合）。
    const authoritative = makeGameView({ gameId: 'game-1', progressed: true });
    await act(async () => {
      socket.last('room.sync').respond({
        ok: true,
        data: { room: makeRoom({ status: 'playing', roomVersion: 6 }), game: authoritative },
      });
    });

    expectTableHand(6);
    expect(screen.getByText(/第 2 回合/)).toBeTruthy();
    expect(screen.queryByText(/操作失败/)).toBeNull();
    expect(screen.queryByText('连接异常，正在重新连接')).toBeNull();

    // 延迟的 room.start ACK 在超时之后到达，被传输层忽略；广播通道仍然可用。
    await advance(1000);
    await act(async () => {
      socket.last('room.start').respond({
        ok: true,
        data: { room: makeRoom({ roomVersion: 5 }), game: makeGameView({ gameId: 'game-1' }) },
      });
      socket.serverEmit('room.updated', {
        data: { room: makeRoom({ status: 'playing', roomVersion: 7 }) },
      });
      socket.serverEmit('game.view', { data: makeGameView({ gameId: 'game-1', progressed: true }) });
    });

    // 只存在一个对局：开局命令只发一次，牌桌只渲染一份权威视图。
    expect(socket.count('room.start')).toBe(1);
    expectTableHand(6);
    expect(screen.getAllByRole('heading', { name: /我的手牌/ })).toHaveLength(1);
  });

  it('场景 4：ACK 完全丢失时同步权威状态并进入对局，开局命令只发一次', async () => {
    const socket = await mountInRoom(makeRoom({ roomVersion: 5 }));

    await act(async () => {
      clickStart();
    });
    expect(socket.count('room.start')).toBe(1);

    // 服务端已执行开局并通过广播下发，但该请求的 ACK 永不回调。
    await act(async () => {
      socket.serverEmit('room.updated', {
        data: { room: makeRoom({ status: 'playing', roomVersion: 6 }) },
      });
    });

    await advance(8000);

    // 8 秒超时后本端主动同步权威状态（超时上限 4000）。
    // 房间进入 playing 但还没有对局视图时，组件另外会自发一次兜底 room.sync（超时上限 8000），
    // 两者都是只读请求，服务端返回同一权威状态，因此允许同时存在。
    const syncCommands = socket.commands.filter(command => command.event === 'room.sync');
    expect(syncCommands.length).toBeGreaterThanOrEqual(1);
    expect(syncCommands.some(command => command.timeoutMs === 4000)).toBe(true);

    const authoritative = makeGameView({ gameId: 'game-1', progressed: true });
    await act(async () => {
      for (const command of socket.commands.filter(item => item.event === 'room.sync' && !item.settled)) {
        command.respond({
          ok: true,
          data: { room: makeRoom({ status: 'playing', roomVersion: 6 }), game: authoritative },
        });
      }
    });

    expectTableHand(6);
    // room.start 只发出一次；「同一房间重复开局返回同一 gameId」的幂等由 game-server 现有测试保证。
    expect(socket.count('room.start')).toBe(1);
    expect(screen.queryByText(/操作失败/)).toBeNull();
  });

  it('场景 5：延迟 ACK 期间重复触发起局，room.start 只发出一次', async () => {
    const socket = await mountInRoom(makeRoom({ roomVersion: 5 }));
    const startButton = screen.getByRole('button', { name: '开始游戏' }) as HTMLButtonElement;

    await act(async () => {
      startButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      startButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(socket.count('room.start')).toBe(1);
    expect(startButton.disabled).toBe(true);

    await advance(8000);
    expect(socket.count('room.sync')).toBe(1);
    await act(async () => {
      socket.last('room.sync').respond({
        ok: true,
        data: {
          room: makeRoom({ status: 'playing', roomVersion: 6 }),
          game: makeGameView({ gameId: 'game-1', progressed: true }),
        },
      });
    });

    expectTableHand(6);
    expect(socket.count('room.start')).toBe(1);
  });

  it('失败分支：room.sync 同样超时时提示连接异常并重连', async () => {
    const socket = await mountInRoom(makeRoom({ roomVersion: 5 }));

    await act(async () => {
      clickStart();
    });

    await advance(8000);
    expect(socket.count('room.sync')).toBe(1);
    expect(socket.last('room.sync').timeoutMs).toBe(4000);

    await advance(4000);
    expect(screen.getByText('连接异常，正在重新连接')).toBeTruthy();
    expect(socket.disconnectCalls).toBe(1);
    expect(socket.connectCalls).toBe(1);
  });
});

describe('准备（room.ready）ACK 异常恢复回归', () => {
  it('场景 1：准备 ACK 延迟 9 秒时 8 秒超时同步准备状态，且不反转', async () => {
    const socket = await mountInRoom(
      makeRoom({ roomVersion: 4, members: makeMembers({ hostReady: false, guestReady: true }) }),
    );

    await act(async () => {
      clickReady();
    });
    expect(socket.count('room.ready')).toBe(1);

    await advance(8000);
    expect(socket.count('room.sync')).toBe(1);
    expect(screen.getByText('网络有点慢，正在查看房间…')).toBeTruthy();

    // 权威状态确认准备已生效。
    await act(async () => {
      socket.last('room.sync').respond({
        ok: true,
        data: { room: makeRoom({ roomVersion: 5 }) },
      });
    });
    expect(screen.getByRole('button', { name: '取消准备' })).toBeTruthy();
    expect(screen.getAllByText('已准备')).toHaveLength(2);

    // 延迟到第 9 秒的旧 ACK 不得把界面反转回未准备。
    await advance(1000);
    expect(screen.getByRole('button', { name: '取消准备' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '准备' })).toBeNull();
  });

  it('场景 2：准备 ACK 丢失时同步准备状态，room.ready 只发出一次', async () => {
    const socket = await mountInRoom(
      makeRoom({ roomVersion: 4, members: makeMembers({ hostReady: false, guestReady: true }) }),
    );

    await act(async () => {
      clickReady();
    });
    expect(socket.count('room.ready')).toBe(1);

    await advance(8000);
    expect(socket.count('room.sync')).toBe(1);
    await act(async () => {
      socket.last('room.sync').respond({
        ok: true,
        data: { room: makeRoom({ roomVersion: 5 }) },
      });
    });

    expect(screen.getByRole('button', { name: '取消准备' })).toBeTruthy();
    expect(socket.count('room.ready')).toBe(1);
    expect(screen.queryByText(/操作失败/)).toBeNull();
  });

  it('场景 5（准备侧）：延迟 ACK 期间重复点击准备，room.ready 只发出一次', async () => {
    const socket = await mountInRoom(
      makeRoom({ roomVersion: 4, members: makeMembers({ hostReady: false, guestReady: true }) }),
    );
    const readyButton = screen.getByRole('button', { name: '准备' }) as HTMLButtonElement;

    await act(async () => {
      readyButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      readyButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(socket.count('room.ready')).toBe(1);
    expect(readyButton.disabled).toBe(true);
  });
});

describe('旧 ACK 保护', () => {
  it('较旧 roomVersion 的 ACK 不覆盖较新的权威房间状态', async () => {
    const socket = await mountInRoom(
      makeRoom({ roomVersion: 4, members: makeMembers({ hostReady: false, guestReady: true }) }),
    );

    await act(async () => {
      clickReady();
    });
    const readyCommand = socket.last('room.ready');

    // 房间广播先到：双方都已准备，房间版本 7。
    await act(async () => {
      socket.serverEmit('room.updated', { data: { room: makeRoom({ roomVersion: 7 }) } });
    });
    expect(screen.getByRole('button', { name: '取消准备' })).toBeTruthy();
    expect(screen.getAllByText('已准备')).toHaveLength(2);

    // 随后迟到的 ACK 携带较旧版本 5 且自己未准备：必须被 applyRoomAck 丢弃。
    await act(async () => {
      readyCommand.respond({
        ok: true,
        data: {
          room: makeRoom({
            roomVersion: 5,
            members: makeMembers({ hostReady: false, guestReady: true }),
          }),
        },
      });
    });

    expect(screen.getByRole('button', { name: '取消准备' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '准备' })).toBeNull();
    expect(screen.getAllByText('已准备')).toHaveLength(2);
  });
});

describe('多人牌桌的权威视图与操作', () => {
  async function mountTable() {
    const room = makeRoom({ status: 'playing', roomVersion: 6 });
    const socket = await mountInRoom(room);
    const view = makeGameView();
    act(() => socket.serverEmit('game.view', { data: view }));
    const draw = screen.getByRole('button', { name: '抽牌并结束回合' }) as HTMLButtonElement;
    return { socket, view, draw, room };
  }

  it('同版本双击只发一次，拒绝后恢复操作并提示，ACK 本身不推进牌桌', async () => {
    const { socket, view, draw, room } = await mountTable();
    act(() => {
      draw.click();
      draw.click();
    });
    expect(socket.count('game.action')).toBe(1);
    expect(socket.last('game.action').envelope.payload).toEqual({
      baseStateVersion: view.stateVersion, action: { type: 'DRAW_CARD' },
    });
    expect(draw.disabled).toBe(true);
    await act(async () => socket.last('game.action').respond({ ok: false, message: '动作不合法' }));
    expect(screen.getByText('动作不合法')).toBeTruthy();
    expect(draw.disabled).toBe(false);
    fireEvent.click(draw);
    await act(async () => socket.last('game.action').respond({ ok: true, stateVersion: view.stateVersion + 1 }));
    expectTableHand(5);
    expect(draw.disabled).toBe(true);
    const game = makeGameView({ progressed: true });
    await act(async () => socket.last('room.sync').respond({ ok: true, data: { room, game } }));
    expectTableHand(6);
    act(() => {
      socket.serverEmit('game.view', { data: game });
      socket.serverEmit('game.view', { data: view });
      socket.serverEmit('game.view', { data: { ...view, myPlayerId: 'other', stateVersion: 100 } });
      socket.serverEmit('game.view', { data: { ...view, roomId: 'other', stateVersion: 100 } });
    });
    expectTableHand(6);
  });

  it('游戏动作超时后同步，断线清空牌桌，忽略上条连接的回执', async () => {
    const { socket, view, draw, room } = await mountTable();
    fireEvent.click(draw);
    await advance(8001);
    const sync = socket.last('room.sync');
    expect(sync.timeoutMs).toBe(4000);
    expect(draw.disabled).toBe(true);
    act(() => socket.disconnect());
    expect(document.querySelector('canvas')).toBeNull();
    act(() => {
      socket.connect();
      socket.serverEmit('session.ready');
      socket.serverEmit('game.view', { data: view });
    });
    await act(async () => sync.respond({ ok: true, data: { room, game: makeGameView({ progressed: true }) } }));
    expectTableHand(5);
    expect(socket.count('game.action')).toBe(1);
  });
});
