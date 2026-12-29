import { fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FullscreenButton } from '../FullscreenButton';

afterEach(() => {
  Reflect.deleteProperty(document.documentElement, 'requestFullscreen');
  Reflect.deleteProperty(document, 'exitFullscreen');
  Reflect.deleteProperty(document, 'fullscreenElement');
});

it('按浏览器全屏状态切换进入和退出按钮', () => {
  const enter = vi.fn();
  const exit = vi.fn();
  document.documentElement.requestFullscreen = enter;
  document.exitFullscreen = exit;
  const { getByRole } = render(<FullscreenButton />);
  fireEvent.click(getByRole('button', { name: '进入全屏' }));
  expect(enter).toHaveBeenCalledOnce();
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: document.documentElement });
  fireEvent(document, new Event('fullscreenchange'));
  fireEvent.click(getByRole('button', { name: '退出全屏' }));
  expect(exit).toHaveBeenCalledOnce();
});

it('浏览器拒绝全屏时提示从手机主屏幕打开', async () => {
  document.documentElement.requestFullscreen = vi.fn().mockRejectedValue(new Error('denied'));
  const { getByRole, findByRole } = render(<FullscreenButton />);
  fireEvent.click(getByRole('button', { name: '进入全屏' }));
  expect((await findByRole('status')).textContent).toContain('添加到主屏幕');
});
