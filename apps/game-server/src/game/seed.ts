import { randomBytes } from 'crypto';
import { MAX_SEED } from '@bombcat/game-core';

export type RandomBytes = (size: number) => Buffer;

/**
 * 生成完整无符号 32 位权威种子。
 * 使用 Node 密码学安全随机源直接读取 4 字节，覆盖 0～4294967295 全范围；
 * 不接受客户端提交的种子，也不从时间或 Math.random 派生。
 */
export function generateAuthoritativeSeed(random: RandomBytes = randomBytes): number {
  const buffer = random(4);
  if (!Buffer.isBuffer(buffer) || buffer.length !== 4) {
    throw new Error('随机源必须返回 4 字节缓冲区');
  }
  const seed = buffer.readUInt32BE(0);
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) {
    throw new Error('生成的种子超出无符号 32 位范围');
  }
  return seed;
}
