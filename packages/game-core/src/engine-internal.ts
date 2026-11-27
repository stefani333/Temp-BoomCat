import type { GameState } from './types';

/**
 * 引擎内部状态的登记表，仅供包内测试构造与断言夹具使用。
 *
 * 该模块不从包入口导出，生产代码只能通过 GameEngine.snapshot() 读取状态、
 * 通过 GameEngine.apply() 修改状态。引擎实例的状态字段本身为 ECMAScript 私有字段，
 * 无法通过类型断言或属性访问绕过。
 */
const internalStates = new WeakMap<object, GameState>();

export function registerInternalState(owner: object, state: GameState): void {
  internalStates.set(owner, state);
}

export function internalStateOf(owner: object): GameState {
  const state = internalStates.get(owner);
  if (!state) {
    throw new Error('对象不是 GameEngine 实例或未登记内部状态');
  }
  return state;
}
