import { runFullSimulation } from '@bombcat/game-core';
import { expect, it } from 'vitest';
import { demoTimeline, nextHighlight } from '../demoTimeline';

it.each([2, 3, 4, 5] as const)('%i 人演示的手牌、炸弹事件与获胜者和规则引擎一致', count => {
  const frames = demoTimeline(count, 42);
  const reference = runFullSimulation({ playerCount: count, seed: 42 });
  const opening = frames[0]!;
  expect(opening.players).toHaveLength(count);
  expect(opening.players.every(player => player.handCount === 5 && !('hand' in player))).toBe(true);
  expect(frames.at(-1)?.winner).toBe(reference.winnerId);
  expect(frames.at(-1)?.deck).toBe(reference.state.drawPile.length);
  expect(frames.filter(f => f.kind === 'bomb')).toHaveLength(reference.state.eventLog.filter(e => e.kind === 'bomb').length);
  const bomb = nextHighlight(frames, 0);
  expect(frames[bomb]?.kind).toBe('bomb');
  expect(nextHighlight(frames, bomb)).toBeGreaterThan(bomb);
  for (const [i, frame] of frames.entries()) {
    if (frame.kind === 'draw') {
      expect(frames[i + 1]?.turn).toBe(frame.turn + 1);
    }
    if (frame.kind === 'bomb' && frame.message.includes('抽到')) {
      expect(nextHighlight(frames, i - 1)).toBe(i);
      expect(frame.players.find(p => p.id === frame.actor)?.alive).toBe(true);
    }
    if (frame.kind === 'elimination') {
      expect(frame.players.find(p => p.id === frame.actor)?.alive).toBe(false);
    }
  }
  expect(frames.at(-2)?.kind).toBe('elimination');
  expect(nextHighlight(frames, frames.length - 2)).toEqual(frames.length - 1);
});
