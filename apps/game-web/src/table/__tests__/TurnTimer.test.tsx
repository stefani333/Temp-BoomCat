import { act, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TurnTimer } from '../TurnTimer';

afterEach(() => vi.useRealTimers());

it('单机暂停保留时间，恢复后只调用最新回调一次', () => {
  vi.useFakeTimers();
  const first = vi.fn();
  const next = vi.fn();
  const { rerender } = render(<TurnTimer paused={false} offset={0} onExpire={first} />);
  act(() => vi.advanceTimersByTime(12_000));
  rerender(<TurnTimer paused offset={0} onExpire={first} />);
  act(() => vi.advanceTimersByTime(60_000));
  rerender(<TurnTimer paused={false} offset={0} onExpire={next} />);
  act(() => vi.advanceTimersByTime(17_999));
  expect(first).not.toHaveBeenCalled();
  expect(next).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(30_000));
  expect(next).toHaveBeenCalledTimes(1);
});

it('联机按服务端时间显示，不在浏览器发起抽牌', () => {
  vi.useFakeTimers();
  const onExpire = vi.fn();
  const remote = {
    gameId: 'g', playerId: 'p', stateVersion: 5, turnNumber: 1,
    remainingMs: 30_000, deadlineAt: Date.now() + 25_000,
  };
  const { getByRole } = render(<TurnTimer paused={false} remote={remote} offset={5000} onExpire={onExpire} />);
  expect(getByRole('timer').textContent).toBe('20秒');
  act(() => vi.advanceTimersByTime(31_000));
  expect(getByRole('timer').textContent).toBe('0秒');
  expect(onExpire).not.toHaveBeenCalled();
});

it('联机暂停显示服务端剩余进度，恢复后按新截止时间进入最后五秒', () => {
  vi.useFakeTimers();
  const clock = {
    gameId: 'g', playerId: 'p', stateVersion: 5, turnNumber: 1,
    remainingMs: 6_000, deadlineAt: null,
  };
  const { getByRole, rerender } = render(<TurnTimer paused remote={clock} offset={0} />);
  const timer = getByRole('timer');
  act(() => vi.advanceTimersByTime(40_000));
  expect(timer.textContent).toBe('暂停');
  expect(timer.querySelector('i')?.style.width).toBe('20%');
  const active = { ...clock, deadlineAt: Date.now() + clock.remainingMs };
  rerender(<TurnTimer paused={false} remote={active} offset={0} />);
  expect(timer.textContent).toBe('6秒');
  expect(timer.dataset.urgent).toBe('false');
  act(() => vi.advanceTimersByTime(1000));
  expect(timer.textContent).toBe('5秒');
  expect(timer.dataset.urgent).toBe('true');
});
