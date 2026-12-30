import { GameEngine, getGameView, type GameAction } from '@bombcat/game-core';

export function createPractice() {
  // 固定洗牌种子让首局能练习预见、拆除和放回，所有操作仍由单人引擎判定。
  const engine = GameEngine.createRoom({ targetPlayerCount: 2, hostName: '你', seed: 27101 });
  let sequence = 0;
  function apply(action: GameAction) {
    return engine.apply(action, 'practice-' + ++sequence);
  }
  for (const action of [
    { type: 'JOIN_ROOM', isBot: true, name: '橘子' },
    { type: 'SET_READY', playerId: 'p1', ready: true },
    { type: 'START_GAME', playerId: 'p1' },
  ] as const) {
    const result = apply(action);
    if (!result.ok) throw new Error(result.error);
  }
  return { apply, view: () => getGameView(engine, 'p1'), bot: () => engine.planBotStep() };
}
