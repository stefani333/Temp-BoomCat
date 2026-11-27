import type { GameEngine } from '../engine';
import { internalStateOf } from '../engine-internal';
import type { GameState } from '../types';

/**
 * 测试专用：读取引擎内部可变状态，用于构造规则夹具与断言。
 * 生产代码没有该入口，只能通过 GameEngine.snapshot() 获得只读快照。
 */
export function stateOf(engine: GameEngine): GameState {
  return internalStateOf(engine);
}
