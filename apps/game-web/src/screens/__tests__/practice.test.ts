import { createElement } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { DemoScreen } from '../DemoScreen';
import { expect, it } from 'vitest';
import { createPractice } from '../practice';

it('练习局可通过预见、抽牌、拆除并放回牌顶获胜', () => {
  const game = createPractice();
  const playerId = 'p1';
  function bots() {
    for (let i = 0; i < 20; i++) {
      const step = game.bot();
      if (!step) return;
      expect(game.apply(step.action).ok).toBe(true);
    }
    throw new Error('电脑回合未结束');
  }
  for (const expected of ['defuse', 'bomb']) {
    const card = game.view().myHand.find(c => c.type === 'seeFuture')!;
    expect(game.apply({ type: 'PLAY_CARD', playerId, cardIds: [card.id] }).ok).toBe(true);
    bots();
    expect(game.view().pending?.seenCards?.[0]?.type).toBe(expected);
    expect(game.apply({ type: 'ACK_SEE_FUTURE', playerId }).ok).toBe(true);
    expect(game.apply({ type: 'DRAW_CARD', playerId }).ok).toBe(true);
    bots();
  }
  expect(game.apply({ type: 'RESOLVE_BOMB', playerId, useDefuse: true }).ok).toBe(true);
  expect(game.apply({ type: 'CHOOSE_BOMB_INSERT', playerId, index: 0 }).ok).toBe(true);
  bots();
  expect(game.view().winnerPlayerId).toBe(playerId);
});

it('进入指引直接上桌，退出练习时说明不保留进度', () => {
  render(createElement(DemoScreen, { onBack: () => {} }));
  expect(screen.getByText(/活到最后就赢了/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText('游戏菜单'));
  fireEvent.click(screen.getByText('退出练习'));
  expect(screen.getByText(/本次练习不会保存/)).toBeTruthy();
});
