/** 浏览器安全随机源的最小接口，便于在测试中注入替代实现。 */
export interface SecureRandomSource {
  getRandomValues<T extends ArrayBufferView>(array: T): T;
}

/**
 * 从给定随机源生成 32 位无符号种子。
 * 随机源缺失或返回值非法时直接报错，不降级到 Math.random，避免可预测的种子。
 */
export function createSeedFrom(source: SecureRandomSource | undefined): number {
  if (!source || typeof source.getRandomValues !== 'function') {
    throw new Error('当前环境不支持安全随机源，无法创建对局');
  }
  const buffer = new Uint32Array(1);
  source.getRandomValues(buffer);
  const seed = buffer[0];
  if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new Error('安全随机源返回了非法种子');
  }
  return seed;
}

/**
 * 单机对局的权威种子。
 *
 * 单机由浏览器安全随机源生成 32 位种子；联机由服务端生成并下发，客户端不得提交或覆盖。
 */
export function createSecureSeed(): number {
  const source = typeof globalThis !== 'undefined'
    ? (globalThis.crypto as SecureRandomSource | undefined)
    : undefined;
  return createSeedFrom(source);
}
