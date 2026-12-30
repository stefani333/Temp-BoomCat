import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { makeRoom, HOST_ID, GUEST_ID, makeMembers } from '../multiplayer/testing/fixtures';
import { WaitingRoomView } from './roomViews';
import { normalizeRoomCode } from './ui';
import { ROOM_CODE_PATTERN } from '../router';
import { roomCodeFromLocation, joinCodeFromPath } from '../multiplayer/api';

it('识别路径和旧邀请参数，普通网址不会误填为房间号', () => {
  expect(normalizeRoomCode('https://game.example/game/room/abc234?test=1')).toBe('ABC234');
  expect(normalizeRoomCode('https://game.example/?room=abc234')).toBe('ABC234');
  expect(normalizeRoomCode('https://game.example/')).toBe('');
  expect(normalizeRoomCode('iO01 aB23cd')).toBe('IO01AB');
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

it('中间玩家离开后原位留空，新成员补位时其他座号和卡片位置不变', () => {
  const [host, guest] = makeMembers();
  const third = { ...guest!, playerId: 'player-c', nickname: '丙', seat: 3 };
  const props = { busy: false, connected: true, me: HOST_ID, onToggleReady: vi.fn(),
    onStart: vi.fn(), onRemove: vi.fn(), onLeave: vi.fn() };
  const renderSeats = (members: ReturnType<typeof makeMembers>) =>
    <WaitingRoomView {...props} room={makeRoom({ targetPlayerCount: 5, members })} />;
  const { rerender } = render(renderSeats([host!, third]));
  const seats = () => document.querySelectorAll('.bc-seat-card');
  expect(seats()).toHaveLength(5);
  expect(seats()[1]?.textContent).toBe('座位 2等待加入');
  expect(seats()[2]?.textContent).toContain('丙座位 3');
  rerender(renderSeats([host!, third, guest!]));
  expect(seats()[1]?.textContent).toContain('乙座位 2');
  expect(seats()[2]?.textContent).toContain('丙座位 3');
});

it('含 I、O、0、1 的房间号可用于手输和邀请链接，统一为大写', () => {
  expect(normalizeRoomCode('io01ab')).toBe('IO01AB');
  expect(normalizeRoomCode('https://game.example/room/io01ab')).toBe('IO01AB');
  expect(normalizeRoomCode('https://game.example/?room=io01ab')).toBe('IO01AB');
  expect(ROOM_CODE_PATTERN.test('IO01AB')).toBe(true);
  expect(ROOM_CODE_PATTERN.test('IO01A!')).toBe(false);
  const original = window.location.href;
  try {
    window.history.replaceState({}, '', '/room/io01ab?room=io01ab');
    expect(roomCodeFromLocation()).toBe('IO01AB');
    expect(joinCodeFromPath()).toBe('IO01AB');
  } finally {
    window.history.replaceState({}, '', original);
  }
});
