import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Card, GameView } from '@bombcat/game-core';
import { TableScreen } from '../TableScreen';
import { GUEST_ID, HOST_ID, makeGameView } from '../../multiplayer/testing/fixtures';

function viewWith(overrides: Partial<GameView>): GameView {
  return { ...makeGameView(), ...overrides };
}

const noopHandlers = {
  onPlay: () => true,
  onDraw: () => true,
  onFavorGive: () => {},
  onResolveBomb: () => {},
  onInsertBomb: () => {},
  onAckFuture: () => {},
};

const counterPending: NonNullable<GameView['pending']> = {
  id: 'pending-9',
  kind: 'attack',
  awaiting: 'counter',
  sourcePlayerId: GUEST_ID,
  sourceName: '乙',
  counterResponderId: HOST_ID,
  counterDepth: 0,
  playedCardLabels: ['攻击'],
};

describe('牌桌非阻塞响应', () => {
  it('看菜单时换回合不打断阅读，保留本人计时，遇到休想则让出操作区', () => {
    const myHand: Card[] = [{ id: 'nope-1', type: 'nope' }];
    const props = { ...noopHandlers, onCounter: () => true, meta: { onTurnTimeout: vi.fn() } };
    const { rerender } = render(
      <TableScreen {...props} view={viewWith({ myHand, currentPlayerId: GUEST_ID, isMyTurn: false, canAct: false })} />,
    );
    fireEvent.click(screen.getByRole('button', { name: '游戏菜单' }));
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    rerender(<TableScreen {...props} view={viewWith({ myHand, turnNumber: 2, isMyTurn: true, canAct: true })} />);
    expect(screen.getByRole('button', { name: '关闭设置中心' })).toBeTruthy();
    expect(screen.getByRole('timer', { name: '回合剩余时间' })).toBeTruthy();
    rerender(<TableScreen {...props} view={viewWith({ myHand, pending: counterPending, canAct: false })} />);
    expect(screen.queryByRole('button', { name: '关闭设置中心' })).toBeNull();
    expect(screen.getByRole('group', { name: '是否使用休想' })).toBeTruthy();
  });

  it('手里有休想时弹出牌桌提示条而不是阻塞弹窗，倒计时结束自动放弃', () => {
    vi.useFakeTimers();
    const onCounter = vi.fn(() => true);
    const myHand: Card[] = [
      { id: 'nope-1', type: 'nope' },
      { id: 'defuse-1', type: 'defuse' },
    ];
    render(
      <TableScreen
        {...noopHandlers}
        view={viewWith({ myHand, pending: counterPending, canAct: false })}
        onCounter={onCounter}
      />,
    );

    const bar = screen.getByRole('group', { name: '是否使用休想' });
    expect(bar.textContent).toContain('乙 打出攻击');
    expect(bar.textContent).toContain('8');
    expect(document.querySelector('.bc-backdrop')).toBeNull();
    expect(onCounter).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(bar.textContent).toContain('6');

    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(onCounter).toHaveBeenCalledTimes(1);
    expect(onCounter).toHaveBeenCalledWith(false);
    expect(screen.queryByRole('group', { name: '是否使用休想' })).toBeNull();
  });

  it('提示条上可以直接使用休想或放弃', () => {
    const onCounter = vi.fn(() => true);
    const myHand: Card[] = [{ id: 'nope-1', type: 'nope' }];
    render(
      <TableScreen
        {...noopHandlers}
        view={viewWith({ myHand, pending: counterPending, canAct: false })}
        onCounter={onCounter}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '使用休想' }));
    expect(onCounter).toHaveBeenCalledTimes(1);
    expect(onCounter).toHaveBeenCalledWith(true);
    expect(screen.queryByRole('group', { name: '是否使用休想' })).toBeNull();
  });

  it('手里没有休想时直接放弃，不出现任何响应弹窗', () => {
    const onCounter = vi.fn(() => true);
    render(
      <TableScreen
        {...noopHandlers}
        view={viewWith({ myHand: [{ id: 'defuse-1', type: 'defuse' }], pending: counterPending, canAct: false })}
        onCounter={onCounter}
      />,
    );

    expect(screen.queryByRole('group', { name: '是否使用休想' })).toBeNull();
    expect(document.querySelector('.bc-backdrop')).toBeNull();
    expect(onCounter).toHaveBeenCalledTimes(1);
    expect(onCounter).toHaveBeenCalledWith(false);
  });
});

describe('牌桌选牌与选目标', () => {
  it('等待别人行动时可以查看和收起手牌，但不能出牌或抽牌', () => {
    const onPlay = vi.fn(() => true);
    const onDraw = vi.fn(() => true);
    const view = viewWith({
      currentPlayerId: GUEST_ID, isMyTurn: false, canAct: false, pending: null,
      myHand: [{ id: 'skip-1', type: 'skip' }],
    });
    render(<TableScreen {...noopHandlers} view={view} onCounter={() => true}
      onPlay={onPlay} onDraw={onDraw} />);
    const card = screen.getByRole('button', { name: /跳过/ });
    fireEvent.click(card);
    expect(card.getAttribute('aria-pressed')).toBe('true');
    for (const name of ['出牌', '抽牌并结束回合']) {
      const button = screen.getByRole('button', { name }) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      fireEvent.click(button);
    }
    expect(onPlay).not.toHaveBeenCalled();
    expect(onDraw).not.toHaveBeenCalled();
    fireEvent.click(card);
    expect(card.getAttribute('aria-pressed')).toBe('false');
  });

  it('非法组合直接禁用出牌按钮并贴出原因', () => {
    const myHand: Card[] = [
      { id: 'cat-1', type: 'cat', cat: 'burger' },
      { id: 'nope-1', type: 'nope' },
    ];
    render(
      <TableScreen
        {...noopHandlers}
        view={viewWith({ myHand, canAct: true, isMyTurn: true, pending: null })}
        onCounter={() => true}
      />,
    );

    const play = screen.getByRole('button', { name: '出牌' }) as HTMLButtonElement;
    expect(play.disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /汉堡猫咪/ }));
    expect(play.disabled).toBe(true);
    expect(screen.getAllByText(/再点同款/).length).toBeGreaterThan(0);

    // 追加一张不能主动打出的休想后，原因更新为组合只能由猫咪构成
    fireEvent.click(screen.getByRole('button', { name: /休想/ }));
    expect(play.disabled).toBe(true);
    expect(screen.getAllByText(/只有猫咪能一起出/).length).toBeGreaterThan(0);
  });

  it('打出恩惠后不弹目标列表，改为牌桌提示条并保留隐藏目标按钮', () => {
    const onPlay = vi.fn(() => true);
    const myHand: Card[] = [
      { id: 'favor-1', type: 'favor' },
      { id: 'defuse-1', type: 'defuse' },
    ];
    render(
      <TableScreen
        {...noopHandlers}
        view={viewWith({ myHand, canAct: true, isMyTurn: true, pending: null })}
        onPlay={onPlay}
        onCounter={() => true}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /恩惠/ }));
    fireEvent.click(screen.getByRole('button', { name: '出牌' }));

    expect(document.querySelector('.bc-backdrop')).toBeNull();
    const bar = screen.getByRole('group', { name: '选择目标玩家' });
    expect(bar.textContent).toContain('恩惠：点击对手');
    // 出牌按钮进入等待选目标状态，不能重复触发
    expect((screen.getByRole('button', { name: '请点击对手' }) as HTMLButtonElement).disabled).toBe(true);

    const targetButton = screen.getByRole('button', { name: /乙（手牌 \d+ 张）/ });
    fireEvent.click(targetButton);
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onPlay).toHaveBeenCalledWith(['favor-1'], { targetPlayerId: GUEST_ID });
    expect(screen.queryByRole('group', { name: '选择目标玩家' })).toBeNull();
  });
});

describe('局内菜单分层', () => {
  it('房间和两类记录独立可达，空状态明确', () => {
    render(<TableScreen {...noopHandlers} onCounter={() => true} view={viewWith({ events: [] })} />);
    fireEvent.click(screen.getByRole('button', { name: '游戏菜单' }));
    expect(screen.queryByRole('switch')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '房间信息' }));
    fireEvent.click(screen.getByRole('button', { name: '查看出牌记录' }));
    expect(screen.getByText(/还没有出牌记录/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '谁拿了谁的牌' }));
    expect(screen.getByText('还没有牌被其他玩家拿走')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /我拿到的/ }));
    expect(screen.getByText('还没有收到其他玩家的牌')).toBeTruthy();
  });
  it('退出必须确认，危险弹窗不能被遮罩或 Escape 关闭', () => {
    const onLeave = vi.fn();
    render(<TableScreen {...noopHandlers} onCounter={() => true} meta={{ onLeave }} view={viewWith({})} />);
    fireEvent.click(screen.getByRole('button', { name: '游戏菜单' }));
    fireEvent.click(screen.getByRole('button', { name: '退出对局' }));
    expect(onLeave).not.toHaveBeenCalled();
    fireEvent.click(document.querySelector('.bc-backdrop')!);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('button', { name: '确认离开' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '确认离开' }));
    expect(onLeave).toHaveBeenCalledOnce();
  });
});
