import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GameIcon } from './icons';
import {
  GameAvatar,
  GameBackdrop,
  GameBadge,
  GameButton,
  GameIconButton,
  GamePanel,
  GameScreen,
  GameTopBar,
} from './primitives';

describe('Game UI 基础组件', () => {
  it('GameButton loading 保留文字、标记 aria-busy 并阻止点击', () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <GameButton loading onClick={onClick}>
        开始游戏
      </GameButton>,
    );
    const button = screen.getByRole('button', { name: '开始游戏' });
    expect(button.textContent).toContain('开始游戏');
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.className).toContain('is-loading');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();

    rerender(
      <GameButton variant="secondary" size="sm" fullWidth onClick={onClick}>
        开始游戏
      </GameButton>,
    );
    const normal = screen.getByRole('button', { name: '开始游戏' });
    expect(normal.hasAttribute('disabled')).toBe(false);
    expect(normal.className).toContain('g-btn--secondary');
    expect(normal.className).toContain('g-btn--sm');
    expect(normal.className).toContain('g-btn--block');
    fireEvent.click(normal);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('GameButton disabled 阻止点击', () => {
    const onClick = vi.fn();
    render(
      <GameButton variant="danger" disabled onClick={onClick}>
        删除
      </GameButton>,
    );
    const button = screen.getByRole('button', { name: '删除' });
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('GameIconButton 使用 aria-label，可带徽标并在禁用时阻止点击', () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <GameIconButton label="复制房间号" badge="1" onClick={onClick}>
        <GameIcon name="copy" />
      </GameIconButton>,
    );
    const button = screen.getByRole('button', { name: '复制房间号' });
    expect(button.textContent).toContain('1');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();

    rerender(
      <GameIconButton label="复制房间号" disabled onClick={onClick}>
        <GameIcon name="copy" />
      </GameIconButton>,
    );
    const disabled = screen.getByRole('button', { name: '复制房间号' });
    fireEvent.click(disabled);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('GameIcon 未提供 title 时对辅助技术隐藏，提供 title 时作为图像暴露', () => {
    const { container, rerender } = render(<GameIcon name="settings" />);
    const hidden = container.querySelector('svg');
    expect(hidden?.getAttribute('aria-hidden')).toBe('true');
    expect(hidden?.getAttribute('role')).toBeNull();

    rerender(<GameIcon name="settings" title="设置" />);
    const image = screen.getByRole('img', { name: '设置' });
    expect(image.tagName.toLowerCase()).toBe('svg');
    expect(image.getAttribute('aria-hidden')).toBeNull();
  });

  it('GameTopBar 标题可读，返回按钮位于左侧并触发回调', () => {
    const onBack = vi.fn();
    render(
      <GameTopBar
        title="创建房间"
        subtitle="邀请好友加入"
        eyebrow="多人联机"
        onBack={onBack}
        right={<GameBadge tone="mint">在线</GameBadge>}
      />,
    );
    expect(screen.getByRole('heading', { name: '创建房间' })).toBeTruthy();
    expect(screen.getByText('邀请好友加入')).toBeTruthy();
    expect(screen.getByText('在线')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('GameAvatar 使用圆形双层描边语言并按座位取精灵图', () => {
    const { rerender } = render(
      <GameAvatar name="小橘" seat={1} current ready host offline />,
    );
    const avatar = screen.getByRole('img', { name: '小橘，当前回合，房主，已准备，离线' });
    expect(avatar.className).toContain('is-current');
    expect(avatar.className).toContain('is-ready');
    const disc = avatar.querySelector<HTMLElement>('.g-avatar__disc');
    expect(disc?.style.backgroundImage).toContain('visual/art/a.jpg');
    expect(disc?.style.backgroundSize).toBe('300% 300%');

    rerender(<GameAvatar name="阿霜" seat={5} size={96} eliminated />);
    const next = screen.getByRole('img', { name: '阿霜，已淘汰' });
    expect(next.getAttribute('data-size')).toBe('96');
    expect(next.className).toContain('is-eliminated');
    expect(next.querySelector<HTMLElement>('.g-avatar__disc')?.style.backgroundImage).toContain(
      'visual/art/b.jpg',
    );
  });

  it('GameScreen、GamePanel 与 GameBadge 提供稳定变体类名', () => {
    const { container } = render(
      <>
        <GameBackdrop lowFx />
        <GameScreen variant="wide" withDock>
          <GamePanel variant="hero" padding="lg">
            <GameBadge tone="danger">已离线</GameBadge>
          </GamePanel>
        </GameScreen>
      </>,
    );
    const backdrop = container.querySelector('.g-backdrop');
    expect(backdrop?.getAttribute('aria-hidden')).toBe('true');
    expect(backdrop?.getAttribute('data-low-fx')).toBe('true');
    expect(container.querySelector('.g-screen')?.className).toContain('g-screen--wide');
    expect(container.querySelector('.g-screen')?.className).toContain('g-screen--with-dock');
    expect(container.querySelector('.g-panel')?.className).toContain('g-panel--hero');
    expect(container.querySelector('.g-panel')?.className).toContain('g-panel--pad-lg');
    expect(screen.getByText('已离线').className).toContain('g-badge--danger');
  });
});
