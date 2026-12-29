import type { SnapshotConfig } from './storage';

export type SoloCount = SnapshotConfig['count'];
export const SOLO_COUNTS = ([2, 3, 4, 5] as const).map(value => ({ value, label: `${value} 人` }));

export function soloBots(count: SoloCount, name: string) {
  return ['小橘', '奶盖', '芝麻', '豆包', '布丁'].filter(bot => bot !== name).slice(0, count - 1);
}

export interface SoloSetup {
  count: SoloCount;
  name: string;
  bots: string[];
  startSeat: number;
}
