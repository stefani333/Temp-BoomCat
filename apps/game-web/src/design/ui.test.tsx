import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Button, Modal, RoomCodeInput } from './ui';

it('弹层接管焦点、双向循环，关闭后返回触发按钮', () => {
  const close = vi.fn();
  const { rerender } = render(<Button>入口</Button>);
  const trigger = screen.getByText('入口');
  trigger.focus();
  rerender(<><Button>入口</Button><Modal title="规则" onClose={close}>
    <details><summary>回合</summary></details>
    <Button disabled>不可用</Button>
    <Button>关闭</Button>
  </Modal></>);
  expect(document.activeElement).toBe(screen.getByRole('dialog'));
  fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(screen.getByText('关闭'));
  fireEvent.keyDown(window, { key: 'Tab' });
  expect(document.activeElement).toBe(screen.getByText('回合'));
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(close).toHaveBeenCalledOnce();
  rerender(<><Button>入口</Button></>);
  expect(document.activeElement).toBe(trigger);
});

it('必须处理的顶层操作不会让 Escape 关闭下层', () => {
  const close = vi.fn();
  render(<><Modal title="菜单" onClose={close}>操作</Modal><Modal title="拆除">确认</Modal></>);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(close).not.toHaveBeenCalled();
});

it('房间号错误可读，长按回车不会重复提交，加载按钮禁止点击', () => {
  const submit = vi.fn();
  render(<><RoomCodeInput value="ABC" error="未填完整" onChange={vi.fn()} onEnter={submit} />
    <Button loading onClick={submit}>加入</Button></>);
  const input = screen.getByRole('textbox');
  expect(input.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
  fireEvent.keyDown(input, { key: 'Enter', repeat: true });
  fireEvent.click(screen.getByRole('button'));
  expect(submit).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(submit).toHaveBeenCalledOnce();
});
