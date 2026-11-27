import { GameEngine, type ReadonlyGameState } from './engine';
import type { GameState } from './types';

export interface SimulationOptions {
  playerCount: 2 | 3 | 4 | 5;
  seed: number;
  maxSteps?: number;
}

export interface SimulationOutcome {
  /** 模拟结束时的只读状态快照，调用方无法借此修改引擎。 */
  state: ReadonlyGameState;
  steps: number;
  winnerId: string | null;
  winnerName: string | null;
  finished: boolean;
  error?: string;
}

export function runFullSimulation(options: SimulationOptions): SimulationOutcome {
  const engine = GameEngine.createRoom({
    targetPlayerCount: options.playerCount,
    seed: options.seed,
    hostName: '模拟玩家 A',
    hostIsBot: true,
  });
  const letters = 'ABCDE';
  for (let seat = 2; seat <= options.playerCount; seat += 1) {
    engine.apply({ type: 'JOIN_ROOM', isBot: true, name: `模拟玩家 ${letters[seat - 1]}` });
  }
  const initial = engine.snapshot() as GameState;
  for (const player of initial.players) {
    engine.apply({ type: 'SET_READY', playerId: player.id, ready: true });
  }
  engine.apply({ type: 'SET_START_PLAYER', playerId: 'p1', startPlayerId: 'p1' });
  const started = engine.apply({ type: 'START_GAME', playerId: 'p1' });
  if (!started.ok) {
    return {
      state: engine.snapshot(),
      steps: 0,
      winnerId: null,
      winnerName: null,
      finished: false,
      error: started.error ?? '开局失败',
    };
  }

  const maxSteps = options.maxSteps ?? 20000;
  let steps = 0;
  while (engine.snapshot().phase === 'playing' && steps < maxSteps) {
    const step = engine.planBotStep();
    if (!step) {
      return {
        state: engine.snapshot(),
        steps,
        winnerId: null,
        winnerName: null,
        finished: false,
        error: '模拟停滞：没有可执行的自动操作',
      };
    }
    const result = engine.apply(step.action, `sim-${options.seed}-${steps}`);
    if (!result.ok) {
      return {
        state: engine.snapshot(),
        steps,
        winnerId: null,
        winnerName: null,
        finished: false,
        error: `第 ${steps + 1} 步失败：${result.error ?? '未知错误'}`,
      };
    }
    steps += 1;
  }

  const finalState = engine.snapshot() as GameState;
  const winner = finalState.players.find((p) => p.id === finalState.winnerPlayerId);
  return {
    state: engine.snapshot(),
    steps,
    winnerId: finalState.winnerPlayerId,
    winnerName: winner?.name ?? null,
    finished: finalState.phase === 'finished',
    ...(finalState.phase === 'finished' ? {} : { error: '超过最大步数，对局未结束' }),
  };
}
