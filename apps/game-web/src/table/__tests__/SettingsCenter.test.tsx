import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { SettingsCenter } from '../SettingsCenter';
import { visualSettings } from '../../visual/settings';

beforeEach(() => visualSettings.update({ music: true, musicVolume: 7, effectsMuted: false, muted: false, theme: 0 }));
it('静音禁用声音控件，恢复后保留原音量和音效偏好', () => {
  render(<SettingsCenter close={() => {}} />);
  fireEvent.click(screen.getByRole('switch', { name: '全部静音' }));
  expect((screen.getByRole('switch', { name: '背景音乐' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('switch', { name: '音效' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('slider') as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('switch', { name: '全部静音' }));
  expect((screen.getByRole('slider') as HTMLInputElement).value).toBe('7');
  expect((screen.getByRole('switch', { name: '音效' }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole('switch', { name: '背景音乐' }));
  expect((screen.getByRole('slider') as HTMLInputElement).disabled).toBe(true);
});
it('主题即时切换，关闭支持遮罩与 Escape', () => {
  const close = vi.fn();
  render(<SettingsCenter close={close} />);
  fireEvent.click(screen.getByRole('button', { name: '牌桌与卡牌' }));
  fireEvent.click(screen.getByRole('button', { name: /暖灯山居/ }));
  expect(visualSettings.get().theme).toBe(2);
  expect(screen.getByText('使用中')).toBeTruthy();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(close).toHaveBeenCalledOnce();
  fireEvent.click(document.querySelector('.bc-backdrop')!);
  expect(close).toHaveBeenCalledTimes(2);
});

it('仅保留顶栏关闭，隐私页不再混放退出操作', () => {
  render(<SettingsCenter close={() => {}} />);
  expect(screen.getAllByRole('button', { name: /关闭/ })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: '完成' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '隐私与其他' }));
  expect(screen.queryByRole('button', { name: '退出对局' })).toBeNull();
});
