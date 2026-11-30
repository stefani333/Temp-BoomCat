import { randomBytes, randomInt, randomUUID } from 'crypto';

/** 房间号字符集：排除 I、O、0、1，降低口头与手输歧义。 */
export const ROOM_CODE_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newId(): string {
  return randomUUID();
}

export function newSeedToken(): string {
  return randomUUID();
}

/**
 * 生成六位房间号，保证至少包含一个字母和一个数字，符合数据库检查约束。
 * 唯一性最终由数据库唯一索引保证，调用方负责冲突重试。
 */
export function generateRoomCode(): string {
  while (true) {
    let code = '';
    for (let index = 0; index < 6; index += 1) {
      code += ROOM_CODE_CHARSET[randomInt(0, ROOM_CODE_CHARSET.length)];
    }
    if (/[A-Z]/.test(code) && /[0-9]/.test(code)) {
      return code;
    }
  }
}

/** 生成不透明令牌（返回给客户端一次，数据库只保存哈希）。 */
export function generateOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}
