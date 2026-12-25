import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// vitest 的 root 是 apps/game-web，用包目录定位源码，避免 import.meta.url 在 jsdom 下不是 file scheme。
const VISUAL_DIR = `${path.resolve(process.cwd(), 'src/visual')}${path.sep}`;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === '__tests__') return [];
    const full = `${dir}${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(`${full}/`);
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

const FILES = sourceFiles(VISUAL_DIR).map((file) => ({
  name: file.slice(VISUAL_DIR.length),
  text: readFileSync(file, 'utf8'),
}));

describe('视觉基础层边界', () => {
  it('包含预期的视觉模块', () => {
    expect(FILES.map((file) => file.name).sort()).toEqual([
      'anim/audio.ts',
      'anim/lifecycle.ts',
      'anim/meta.ts',
      'animation.ts',
      'assets.ts',
      'particles.ts',
      'settings.ts',
      'tokens.ts',
    ]);
  });

  it('不引用 React、服务端协议与游戏引擎', () => {
    for (const file of FILES) {
      expect(file.text, file.name).not.toMatch(/from ['"]react['"]/);
      expect(file.text, file.name).not.toMatch(/socket\.io-client/);
      expect(file.text, file.name).not.toMatch(/@bombcat\/game-core/);
      expect(file.text, file.name).not.toMatch(/@bombcat\/room-core/);
      expect(file.text, file.name).not.toMatch(/snapshot\s*\(/);
      expect(file.text, file.name).not.toMatch(/['"]p1['"]/);
    }
  });

  it('不直接使用宿主随机数与系统时间，保证可测试与可复现', () => {
    for (const file of FILES) {
      expect(file.text, file.name).not.toMatch(/Math\.random/);
      expect(file.text, file.name).not.toMatch(/Date\.now/);
    }
  });
});
