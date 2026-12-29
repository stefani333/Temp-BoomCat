import { GameEngine, getGameView, type GameAction, type GameView } from '@bombcat/game-core';
import { soloBots, type SoloCount } from '../soloSetup';

export interface DemoFrame {
  players: GameView['players'];
  actor: string | null;
  deck: number;
  discard: GameView['discardPile'][number] | undefined;
  kind: string;
  message: string;
  turn: number;
  winner: string | null;
}

// 用观战视图记录每次动作后的公开变化，跳转时不需要重新模拟或读取任何隐藏牌。
export function demoTimeline(count: SoloCount, seed: number): DemoFrame[] {
  const names = soloBots(count, '小橘');
  const engine = GameEngine.createRoom({ targetPlayerCount: count, seed, hostName: '小橘', hostIsBot: true });
  const frames: DemoFrame[] = [];
  let cursor = 0;
  let lastActor: string | undefined;
  let actionTurn = 1;
  let previousPlayers: GameView['players'] | undefined;
  function apply(action: GameAction) {
    const result = engine.apply(action);
    if (!result.ok) throw new Error(result.error ?? '演示失败');
  }
  for (const name of names) {
    apply({ type: 'JOIN_ROOM', isBot: true, name });
  }
  apply({ type: 'SET_READY', playerId: 'p1', ready: true });
  apply({ type: 'START_GAME', playerId: 'p1' });

  for (let step = 0; step < 20000; step++) {
    const view = getGameView(engine, 'demo-spectator');
    const events = view.events.slice(cursor).filter(event => event.kind !== 'room');
    cursor = view.events.length;
    for (const event of events) {
      if (event.kind === 'game' && frames.length) continue;
      const actor = view.players.find(player => event.message.startsWith(player.name));
      frames.push({
        // 无拆除时引擎同一步给出抽中和淘汰，先展示抽中，再将座位标成出局。
        players: isBombDraw(event) && previousPlayers ? previousPlayers : view.players,
        actor: actor?.id ?? lastActor ?? view.currentPlayerId,
        deck: view.drawPileCount,
        discard: view.discardPile.at(-1),
        kind: event.kind,
        message: event.kind === 'game' ? '每只猫起手 5 张牌，含 1 张拆除。最后存活的猫获胜。'
          : event.message.replaceAll(/（[^）]+）/g, ''),
        turn: actionTurn,
        winner: event.kind === 'finish' ? view.winnerPlayerId : null,
      });
    }
    if (view.phase === 'finished') return frames;
    const next = engine.planBotStep();
    if (!next) throw new Error('演示暂停，请重新选择一局');
    // 抽牌、跳过等操作执行后，视图已经切到下一回合。
    actionTurn = view.turnNumber;
    previousPlayers = view.players;
    lastActor = next.action.playerId;
    apply(next.action);
  }
  throw new Error('这局演示太长了，请换一个编号');
}

export function isBombDraw(frame: Pick<DemoFrame, 'kind' | 'message'>) {
  return frame.kind === 'bomb' && frame.message.includes('抽到');
}

export function nextHighlight(frames: DemoFrame[], index: number) {
  const next = frames.findIndex((frame, i) => i > index &&
    (frame.kind === 'elimination' || frame.kind === 'finish' || isBombDraw(frame)));
  return next < 0 ? frames.length - 1 : next;
}
