import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HomeScreen } from '../HomeScreen';

function openHome() {
  const actions = {
    onCreate: vi.fn(), onContinue: vi.fn(), onForgetSave: vi.fn(),
    onJoinCode: vi.fn(), onMultiplayer: vi.fn(), onRulesPage: vi.fn(), onDemo: vi.fn(),
  };
  render(<HomeScreen {...actions} savedGame={{
    playerCount: 3, turnNumber: 7, savedAt: '2026-01-01T00:00:00Z',
  }} />);
  return actions;
}

afterEach(() => localStorage.removeItem('bombcat.mp.nickname.v1'));

it('默认四人，修改昵称不触发开局，开始时使用所选人数和新昵称', () => {
  const { onCreate } = openHome();
  expect(screen.getByText('4 人').getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByText('游客'));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: ' 奶糖 ' } });
  fireEvent.click(screen.getByText('确认'));
  expect(screen.getByText('奶糖')).toBeTruthy();
  expect(onCreate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('5 人'));
  fireEvent.click(screen.getByText('开始单机'));
  expect(onCreate).toHaveBeenCalledWith(5, '奶糖', undefined);
});

it('单机配置入口携带主菜单人数与昵称进入等待页，不直接开局', () => {
  const onCreate = vi.fn();
  const onConfigure = vi.fn();
  render(<HomeScreen
    savedGame={null}
    onCreate={onCreate}
    onConfigure={onConfigure}
    onContinue={vi.fn()}
    onForgetSave={vi.fn()}
    onJoinCode={vi.fn()}
    onMultiplayer={vi.fn()}
    onRulesPage={vi.fn()}
    onDemo={vi.fn()}
  />);

  fireEvent.click(screen.getByText('3 人'));
  fireEvent.click(screen.getByLabelText('单机配置'));
  expect(onConfigure).toHaveBeenCalledWith(3, '我');
  expect(onCreate).not.toHaveBeenCalled();
});

it('加入房间在弹窗内过滤号码，仅允许六位有效字符提交', () => {
  const { onJoinCode } = openHome();
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByText('加入房间'));
  const form = within(screen.getByRole('dialog'));
  const input = form.getByPlaceholderText('请输入6位房间号');
  const join = form.getByRole('button', { name: '加入房间' });
  fireEvent.change(input, { target: { value: 'ioa01bc2' } });
  expect((join as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(input, { target: { value: 'ioa01bc2-34d' } });
  fireEvent.click(join);
  expect(onJoinCode).toHaveBeenCalledWith('ABC234');
});

it('存档详情中的删除需要再确认，取消后仍可继续', () => {
  const { onForgetSave, onContinue } = openHome();
  expect(screen.queryByText('删除存档')).toBeNull();
  fireEvent.click(screen.getByLabelText('存档详情'));
  fireEvent.click(screen.getByText('删除存档'));
  expect(screen.getByText('确定删除该存档？')).toBeTruthy();
  fireEvent.click(screen.getByText('取消'));
  expect(onForgetSave).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('继续上局'));
  expect(onContinue).toHaveBeenCalledOnce();
});
