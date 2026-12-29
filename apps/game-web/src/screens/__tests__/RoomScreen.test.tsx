import { fireEvent, render, screen } from '@testing-library/react';
import { GameEngine, getGameView } from '@bombcat/game-core';
import { describe, expect, it, vi } from 'vitest';
import { RoomScreen } from '../RoomScreen';
import { soloBots, type SoloCount } from '../../soloSetup';

function soloView(count: SoloCount, name = '我', botCount = count - 1) {
  const engine = GameEngine.createRoom({ targetPlayerCount: count, hostName: name, seed: 20260101 });
  for (const bot of soloBots(count, name).slice(0, botCount)) {
    engine.apply({ type: 'JOIN_ROOM', isBot: true, name: bot });
  }
  return getGameView(engine, 'p1');
}

function renderRoom(count: SoloCount = 4, name = '我', options: { hasSavedGame?: boolean } = {}) {
  const onStart = vi.fn();
  const onConfigure = vi.fn();
  const onBack = vi.fn();
  render(
    <RoomScreen
      view={soloView(count, name)}
      onStart={onStart}
      onConfigure={onConfigure}
      onBack={onBack}
      hasSavedGame={options.hasSavedGame}
    />,
  );
  return { onStart, onConfigure, onBack };
}

describe('单机等待开局', () => {
  it('进入页面按人数自动补齐电脑，不出现房主和准备流程', () => {
    renderRoom(4);

    expect(screen.getByText('我')).toBeTruthy();
    expect(screen.getByText('玩家 · 已就绪')).toBeTruthy();
    expect(screen.getAllByText(/^电脑·/)).toHaveLength(3);
    expect(screen.getAllByText('AI · 已就绪')).toHaveLength(3);
    expect(screen.queryByText(/房主|未准备|我准备/)).toBeNull();
    expect(screen.getByText('4人局 · 炸弹猫 3 张')).toBeTruthy();
    expect(screen.getByText('每人 5 张手牌（含 1 张拆除）')).toBeTruthy();
    expect(screen.getByText('发牌后放入剩余拆除')).toBeTruthy();
    expect((screen.getByRole('button', { name: /开始游戏/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('电脑使用可区分的猫头像，玩家卡不显示移除标记', () => {
    renderRoom(4);

    const cats = [...document.querySelectorAll('[data-cat]')].map(el => el.getAttribute('data-cat'));
    expect(cats).toHaveLength(3);
    expect(new Set(cats).size).toBe(3);
    expect(document.querySelectorAll('.solo-avatar--me')).toHaveLength(1);
    expect(screen.getByLabelText('修改昵称，我').textContent).not.toContain('−');
  });

  it('切换人数时自动增删电脑槽位并更新配置摘要', () => {
    const { onConfigure } = renderRoom(4);

    fireEvent.click(screen.getByText('5 人'));
    expect(screen.getAllByText(/^电脑·/)).toHaveLength(4);
    expect(screen.getByText('5人局 · 炸弹猫 4 张')).toBeTruthy();
    expect(onConfigure).toHaveBeenLastCalledWith({
      count: 5,
      name: '我',
      bots: ['小橘', '奶盖', '芝麻', '豆包'],
      startSeat: 1,
    });

    fireEvent.click(screen.getByText('2 人'));
    expect(screen.getAllByText(/^电脑·/)).toHaveLength(1);
    expect(screen.getByText('2人局 · 炸弹猫 2 张')).toBeTruthy();
    expect(screen.getByText('发牌后放入 2 张拆除')).toBeTruthy();
    expect(screen.getByText('我')).toBeTruthy();
  });

  it('点击电脑变成空位，点击空位补回电脑，一键补齐恢复全部槽位', () => {
    const { onConfigure } = renderRoom(4);

    fireEvent.click(screen.getByLabelText('移除电脑·小橘'));
    expect(screen.getByText('＋ 空位')).toBeTruthy();
    expect(screen.getByText('点击添加电脑')).toBeTruthy();
    expect(screen.getByText('3人局 · 炸弹猫 2 张')).toBeTruthy();
    expect((screen.getByRole('button', { name: /开始游戏/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(onConfigure).toHaveBeenLastCalledWith({
      count: 4,
      name: '我',
      bots: ['奶盖', '芝麻'],
      startSeat: 1,
    });

    fireEvent.click(screen.getByLabelText('添加电脑到第2座'));
    expect(screen.queryByText('＋ 空位')).toBeNull();
    expect(screen.getAllByText(/^电脑·/)).toHaveLength(3);

    fireEvent.click(screen.getByLabelText('移除电脑·奶盖'));
    fireEvent.click(screen.getByText('一键补齐电脑'));
    expect(screen.queryByText('＋ 空位')).toBeNull();
    expect(screen.getAllByText(/^电脑·/)).toHaveLength(3);
  });

  it('只剩玩家一人时禁用开始游戏并提示，一键补齐后恢复可用', () => {
    renderRoom(2);
    fireEvent.click(screen.getByLabelText('移除电脑·小橘'));

    expect(screen.getByText('至少需要 2 人，请添加电脑或一键补齐')).toBeTruthy();
    expect(screen.queryByText(/人局 · 炸弹猫/)).toBeNull();
    const start = screen.getByRole('button', { name: /开始游戏/ }) as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    fireEvent.click(start);
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByText('一键补齐电脑'));
    expect(screen.queryByText('至少需要 2 人，请添加电脑或一键补齐')).toBeNull();
    expect(screen.getByText('2人局 · 炸弹猫 2 张')).toBeTruthy();
    expect(screen.getAllByText(/^电脑·/)).toHaveLength(1);
    expect((screen.getByRole('button', { name: /开始游戏/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('重置配置保留玩家与当前人数，并重新补满电脑', () => {
    renderRoom(4);
    fireEvent.click(screen.getByText('5 人'));
    fireEvent.click(screen.getByLabelText('移除电脑·小橘'));

    fireEvent.click(screen.getByLabelText('修改昵称，我'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '奶糖' } });
    fireEvent.click(screen.getByText('确认'));
    fireEvent.click(screen.getByText('重置配置'));

    expect(screen.getByText('奶糖')).toBeTruthy();
    expect(screen.getByText('5人局 · 炸弹猫 4 张')).toBeTruthy();
    expect(screen.getAllByText(/^电脑·/)).toHaveLength(4);
    expect(screen.queryByText('＋ 空位')).toBeNull();
    expect(screen.queryByText('电脑·奶糖')).toBeNull();
  });

  it('返回首页时把当前选中人数回传给主界面', () => {
    const { onBack } = renderRoom(4);
    fireEvent.click(screen.getByText('5 人'));
    fireEvent.click(screen.getByText('返回首页'));
    expect(onBack).toHaveBeenCalledWith(5);
  });

  it('点击玩家卡修改昵称，开局时按实际入座名单提交', () => {
    const { onStart } = renderRoom(4);

    fireEvent.click(screen.getByLabelText('修改昵称，我'));
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '奶糖' } });
    fireEvent.click(screen.getByText('确认'));

    expect(screen.getByText('奶糖')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('移除电脑·芝麻'));
    fireEvent.click(screen.getByRole('button', { name: /开始游戏/ }));

    expect(onStart).toHaveBeenCalledWith({
      count: 3,
      name: '奶糖',
      bots: ['小橘', '奶盖'],
      startSeat: 1,
    });
  });

  it('存在旧自动存档时，开始新局前需要确认覆盖', () => {
    const { onStart } = renderRoom(4, '我', { hasSavedGame: true });

    fireEvent.click(screen.getByRole('button', { name: /开始游戏/ }));
    expect(onStart).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '开始新局将覆盖当前自动存档，是否继续？' })).toBeTruthy();

    fireEvent.click(screen.getByText('取消'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onStart).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /开始游戏/ }));
    fireEvent.click(screen.getByText('覆盖并开始'));
    expect(onStart).toHaveBeenCalledWith({
      count: 4,
      name: '我',
      bots: ['小橘', '奶盖', '芝麻'],
      startSeat: 1,
    });
  });

  it('查看完整规则在弹窗中展示五条开局说明', () => {
    renderRoom(4);

    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByText('查看完整规则'));

    const dialog = screen.getByRole('dialog', { name: '开局说明' });
    expect(dialog.querySelectorAll('li')).toHaveLength(5);
    expect(dialog.textContent).toContain('每位玩家初始 5 张手牌，其中 1 张拆除（消火）。');
    expect(dialog.textContent).toContain('第一局由你先出牌，之后由上局赢家先出。');
    fireEvent.click(screen.getByText('知道了'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
