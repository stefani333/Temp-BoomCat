export interface RngHolder {
  rngState: number;
}

/** 32 位无符号整数种子的合法上界。 */
export const MAX_SEED = 0xffffffff;

/**
 * 校验权威种子：必须是 0 到 0xffffffff 之间的整数。
 * 缺省、浮点、负数、超出范围、非数字一律拒绝，不做隐式转换。
 */
export function requireSeed(seed: unknown): number {
  if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) {
    throw new RangeError(`seed 必须是 0 到 ${MAX_SEED} 之间的整数`);
  }
  return seed;
}

/**
 * FNV-1a 32 位散列，用于从稳定标识派生独立的随机流初始值。
 * 纯函数、跨环境一致，不依赖任何宿主随机源。
 */
export function deriveSeed(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function createRngState(seed: number): number {
  const normalized = seed >>> 0;
  return normalized === 0 ? 0x9e3779b9 : normalized;
}

export function nextRandom(holder: RngHolder): number {
  let t = (holder.rngState += 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1) >>> 0;
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  holder.rngState = t >>> 0;
  return value;
}

export function randomInt(holder: RngHolder, maxExclusive: number): number {
  if (maxExclusive <= 0) return 0;
  return Math.floor(nextRandom(holder) * maxExclusive);
}

export function shuffleInPlace<T>(items: T[], holder: RngHolder): void {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = randomInt(holder, i + 1);
    const a = items[i];
    const b = items[j];
    if (a === undefined || b === undefined) continue;
    items[i] = b;
    items[j] = a;
  }
}
