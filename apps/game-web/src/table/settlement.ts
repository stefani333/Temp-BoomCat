import type { GameView, PlayerView } from '@bombcat/game-core';

// 现有 elimination 事件只有 seq 与公开文案。只接受完整且唯一的匹配，重名时不猜。
export function eliminationOrder(players: PlayerView[], events: GameView['events']): PlayerView[] {
  const out = players.filter(player => !player.alive);
  const records = events.filter(event => event.kind === 'elimination').sort((a, b) => a.seq - b.seq);
  if (records.length !== out.length) return [];
  if (out.length === 1) return out;
  const ordered: PlayerView[] = [];
  for (const record of records) {
    const matches = out.filter(player =>
      record.message === player.name + ' 没有拆除卡，被炸弹猫淘汰，全部卡牌移出本局');
    const [player] = matches;
    if (!player || matches.length !== 1 || ordered.includes(player)) return [];
    ordered.push(player);
  }
  return ordered;
}

export function resultRanks(view: GameView): Map<string, number> {
  const ranks = new Map<string, number>();
  if (view.phase !== 'finished' || !view.winnerPlayerId) return ranks;
  ranks.set(view.winnerPlayerId, 1);
  const eliminated = eliminationOrder(view.players, view.events);
  if (eliminated.length === view.players.length - 1) {
    eliminated.forEach((player, index) => ranks.set(player.id, view.players.length - index));
  }
  return ranks;
}
