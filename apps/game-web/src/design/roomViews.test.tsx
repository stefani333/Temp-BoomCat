import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { makeRoom, HOST_ID, GUEST_ID, makeMembers } from '../multiplayer/testing/fixtures';
import { WaitingRoomView } from './roomViews';
import { normalizeRoomCode } from './ui';

it('识别路径和旧邀请参数，普通网址不会误填为房间号', () => {
  expect(normalizeRoomCode('https://game.example/game/room/abc234?test=1')).toBe('ABC234');
  expect(normalizeRoomCode('https://game.example/?room=abc234')).toBe('ABC234');
  expect(normalizeRoomCode('https://game.example/')).toBe('');
  expect(normalizeRoomCode('iO01 aB23cd')).toBe('AB23CD');
});

it('等待中只显示一次房间号和缺员人数，满员且准备后仅房主能开始', () => {
  const props = { busy: false, connected: true, me: HOST_ID, onToggleReady: vi.fn(),
    onStart: vi.fn(), onRemove: vi.fn(), onLeave: vi.fn() };
  const { rerender } = render(<WaitingRoomView {...props} room={makeRoom({ targetPlayerCount: 5 })} />);
  expect(document.body.textContent?.match(/ABC234/g)).toHaveLength(1);
  expect(document.body.textContent?.match(/还差/g)).toHaveLength(1);
  const start = () => screen.getByRole('button', { name: '开始游戏' }) as HTMLButtonElement;
  expect(start().disabled).toBe(true);
  rerender(<WaitingRoomView {...props} room={makeRoom({ members: makeMembers({ guestReady: false }) })} />);
  expect(start().disabled).toBe(true);
  rerender(<WaitingRoomView {...props} room={makeRoom()} />);
  fireEvent.click(start());
  expect(props.onStart).toHaveBeenCalledOnce();
  rerender(<WaitingRoomView {...props} room={makeRoom()} me={GUEST_ID} />);
  expect(screen.queryByText('开始游戏')).toBeNull();
  fireEvent.click(screen.getByText('离开房间'));
  expect(props.onLeave).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('确认离开'));
  expect(props.onLeave).toHaveBeenCalledOnce();
});
