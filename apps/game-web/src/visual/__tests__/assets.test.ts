import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BGM_NAMES,
  SFX_NAMES,
  VISUAL_ASSETS,
  VISUAL_ASSET_TOTAL_BYTES,
  assetUrl,
  bgmUrl,
  getAsset,
} from '../assets';

// vitest 的 root 是 apps/game-web，直接以包目录定位 public，避免依赖 import.meta.url 的 scheme。
const PUBLIC_DIR = `${path.resolve(process.cwd(), 'public')}${path.sep}`;

describe('V8 视觉资源', () => {
  it('数量为 25：19 个音效 + 4 首 BGM + 2 张图集', () => {
    expect(VISUAL_ASSETS).toHaveLength(25);
    expect(SFX_NAMES).toHaveLength(19);
    expect(BGM_NAMES).toHaveLength(4);
    expect(VISUAL_ASSETS.filter((asset) => asset.kind === 'image')).toHaveLength(2);
  });

  it('总字节数与 V8 一致', () => {
    const total = VISUAL_ASSETS.reduce((sum, asset) => sum + asset.bytes, 0);
    expect(total).toBe(3_982_926);
    expect(total).toBe(VISUAL_ASSET_TOTAL_BYTES);
  });

  it('每个文件实际存在、字节数与 SHA-256 与清单一致', () => {
    for (const asset of VISUAL_ASSETS) {
      const file = `${PUBLIC_DIR}${asset.path}`;
      const stat = statSync(file);
      expect(stat.size, asset.path).toBe(asset.bytes);
      const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
      expect(hash, asset.path).toBe(asset.sha256);
    }
  });

  it('资源名不重复，路径唯一', () => {
    expect(new Set(VISUAL_ASSETS.map((asset) => asset.name)).size).toBe(VISUAL_ASSETS.length);
    expect(new Set(VISUAL_ASSETS.map((asset) => asset.path)).size).toBe(VISUAL_ASSETS.length);
  });

  it('资源地址以 BASE_URL 为前缀，未知名称安全返回 null', () => {
    expect(assetUrl('visual/art/a.jpg')).toBe('/visual/art/a.jpg');
    expect(getAsset('b')?.kind).toBe('image');
    expect(getAsset('不存在')).toBeNull();
    expect(bgmUrl(2)).toBe('/visual/audio/bgm/theme-2.ogg');
    expect(bgmUrl(99)).toBe('/visual/audio/bgm/theme-0.ogg');
  });
});
