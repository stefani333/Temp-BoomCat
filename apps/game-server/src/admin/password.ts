import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'crypto';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SALT_BYTES = 16;
const KEY_BYTES = 64;

/** promisify 无法保留 scrypt 的 options 重载，这里显式封装。 */
function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number }
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keylen, options, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey as Buffer);
    });
  });
}

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export interface PasswordPolicyResult {
  ok: boolean;
  errors: string[];
}

/**
 * 强密码策略：长度、字符类别与账号名分离。
 * 不在错误信息中回显密码本身。
 */
export function validatePasswordPolicy(password: unknown, username?: string): PasswordPolicyResult {
  const errors: string[] = [];
  if (typeof password !== 'string') {
    return { ok: false, errors: ['密码必须是字符串'] };
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    errors.push(`密码长度不能少于 ${PASSWORD_MIN_LENGTH} 位`);
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    errors.push(`密码长度不能超过 ${PASSWORD_MAX_LENGTH} 位`);
  }
  if (!/[a-z]/.test(password)) errors.push('密码必须包含小写字母');
  if (!/[A-Z]/.test(password)) errors.push('密码必须包含大写字母');
  if (!/[0-9]/.test(password)) errors.push('密码必须包含数字');
  if (!/[^A-Za-z0-9]/.test(password)) errors.push('密码必须包含符号');
  if (/\s/.test(password)) errors.push('密码不能包含空白字符');
  if (username && password.toLowerCase().includes(username.trim().toLowerCase())) {
    errors.push('密码不能包含账号名');
  }
  return { ok: errors.length === 0, errors };
}

/** 生成 `scrypt$N$r$p$saltHex$hashHex` 格式的哈希，盐随机生成。 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const derived = await scryptAsync(password, salt, KEY_BYTES, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024,
  });
  return [
    'scrypt',
    String(SCRYPT_N),
    String(SCRYPT_R),
    String(SCRYPT_P),
    salt.toString('hex'),
    derived.toString('hex'),
  ].join('$');
}

/** 常量时间比较，格式非法时返回 false，不抛错也不泄露内部细节。 */
export async function verifyPassword(stored: unknown, password: unknown): Promise<boolean> {
  if (typeof stored !== 'string' || typeof password !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  const salt = Buffer.from(parts[4] as string, 'hex');
  const expected = Buffer.from(parts[5] as string, 'hex');
  if (salt.length === 0 || expected.length === 0) return false;
  try {
    const derived = await scryptAsync(password, salt, expected.length, {
      N: n,
      r,
      p,
      maxmem: 64 * 1024 * 1024,
    });
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
