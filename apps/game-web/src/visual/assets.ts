/**
 * V8 视觉资源清单。
 *
 * 资源从 BombCat-V8.html 内嵌的 data URI 逐字节解码得到，未做转码、压缩或重命名内容；
 * 数量、字节数与 SHA-256 与迁移文档记录一致（19 个音效 + 4 首 BGM + 2 张图集，共 3,982,926 字节）。
 * 文件放在 apps/game-web/public/visual 下，构建时原样复制，不进入打包器。
 */

export type AssetKind = 'image' | 'sfx' | 'bgm';

export interface VisualAsset {
  /** V8 assets / tracks 中的名称。 */
  name: string;
  /** 相对 public 根目录的路径，运行时用 assetUrl() 拼接 base。 */
  path: string;
  kind: AssetKind;
  mime: string;
  bytes: number;
  sha256: string;
}

export const VISUAL_ASSETS: readonly VisualAsset[] = [
  { name: 'defuse', path: 'visual/audio/sfx/defuse.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 7532, sha256: '1a19d3f2110951319009c33d54d5b4b663a97fdf5c9ccca1308dec5fb91fda93' },
  { name: 'a', path: 'visual/art/a.jpg', kind: 'image', mime: 'image/jpeg', bytes: 715244, sha256: 'ebfaa9346ef27f91b86adfbc32313c28daee29b8827176861c971ac29490cb17' },
  { name: 'shuffle', path: 'visual/audio/sfx/shuffle.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 6572, sha256: '03af29ea4b06c377fca642d822ab62ef99b7b723cd63ae5d4798dd7eb8b6fae3' },
  { name: 'turn', path: 'visual/audio/sfx/turn.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 5036, sha256: '3b720142806659f37fb09a0038011dd8d5b41a745dd9bfbb1717636d6b3e91e5' },
  { name: 'fries', path: 'visual/audio/sfx/fries.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 5804, sha256: '3b8bf47429b6a50622b88fd5ca3a569798ce41623d9213696ae46f60172d88d0' },
  { name: 'iceCream', path: 'visual/audio/sfx/iceCream.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 5804, sha256: '8763afa7fb63049d5ed2dfbdd55bef2571e45e43d8dc5481b972308d4a53c572' },
  { name: 'boom', path: 'visual/audio/sfx/boom.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 9452, sha256: '74f4f6e4161a208ae0f30870b61728c0ac7ab101602cb381b2006ca7955d58fd' },
  { name: 'burger', path: 'visual/audio/sfx/burger.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 8684, sha256: '6ac04256ed50404b7da3a91ff2f29d3f3cc20cea55a23af10c568355d2bbf6ea' },
  { name: 'draw', path: 'visual/audio/sfx/draw.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 4652, sha256: '70154236d6511dc12641054b9973112cf948a009c3d637dea76f77f416f7e332' },
  { name: 'attack', path: 'visual/audio/sfx/attack.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 7532, sha256: '5cba7f00114f48ec60e0f4692c95a5be4cf4caa67349961d789a1d4ad65ba650' },
  { name: 'favor', path: 'visual/audio/sfx/favor.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 6380, sha256: '844b3a684a08af9ba1c001ee6c0227a4ff42740055a751898637fbd72628ffbd' },
  { name: 'tap', path: 'visual/audio/sfx/tap.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 3500, sha256: 'f5047afb61bfe748143b13faa471afd457f5256ac22f4a2f1f5b868180a65492' },
  { name: 'burrito', path: 'visual/audio/sfx/burrito.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 6572, sha256: '5c687c69127eec2c4433579ec3181d2c71be0c6ed8beda67d18915871359edf6' },
  { name: 'nope', path: 'visual/audio/sfx/nope.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 4268, sha256: '94c80cbfaf07652496c02806943b6c50e93bd0cc275e74f6ef847aa1eaffbd67' },
  { name: 'clear', path: 'visual/audio/sfx/clear.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 5036, sha256: '03325bdbb3f041366534622383a622bfa8bc40667eb08d6b9c5daee7191f9123' },
  { name: 'skip', path: 'visual/audio/sfx/skip.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 5420, sha256: 'e9c5934f2a23cbb55f7a8138b6a7b357583b7c93f7f9eb3d6571bf0d7a64241f' },
  { name: 'ready', path: 'visual/audio/sfx/ready.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 5036, sha256: 'f8eeafc2aafc84d053c634bd4a46ef73939a00784695ca403cc06ff0b2eb790c' },
  { name: 'bomb', path: 'visual/audio/sfx/bomb.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 12332, sha256: '38d7db79376dee732ee148ebb5055d7c6092159c7c267cd983dc22e0d7c493ad' },
  { name: 'b', path: 'visual/art/b.jpg', kind: 'image', mime: 'image/jpeg', bytes: 698127, sha256: 'a90d2ff4b6bef195ba89d0cebc2cd7e24b0506dce8a3d2adee0d5735f1d4ee04' },
  { name: 'seeFuture', path: 'visual/audio/sfx/seeFuture.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 6572, sha256: 'ca72e43342009daa15afd6535ae2c7c18aa9b4ac1a61f014908a2de8bbd52ebf' },
  { name: 'friedChicken', path: 'visual/audio/sfx/friedChicken.mp3', kind: 'sfx', mime: 'audio/mpeg', bytes: 5804, sha256: '7ea481658d336b2a5af604da829bfadff1f82032ebf64d5044e34bf0c1455c25' },
  { name: 'bgm-0', path: 'visual/audio/bgm/theme-0.ogg', kind: 'bgm', mime: 'audio/ogg', bytes: 621248, sha256: 'e71c16342f1640519d60a30ad8ce6e78c622341d4d1cdc722f12819cf1e3aea2' },
  { name: 'bgm-1', path: 'visual/audio/bgm/theme-1.ogg', kind: 'bgm', mime: 'audio/ogg', bytes: 563482, sha256: 'ea211054b2cfcabff97aa371d00cf7d6184dc69f581af5d246813c1f38b279fc' },
  { name: 'bgm-2', path: 'visual/audio/bgm/theme-2.ogg', kind: 'bgm', mime: 'audio/ogg', bytes: 592380, sha256: '874bc48fd306a5852263fbb53ab609dba534cf7e381dc1a0b0181a9862fc93e0' },
  { name: 'bgm-3', path: 'visual/audio/bgm/theme-3.ogg', kind: 'bgm', mime: 'audio/ogg', bytes: 670457, sha256: '7b584bed3921009a93bf46f633f02957c59ccc89b8591c1252f88d5a1cf93b4b' },
] as const;

/** V8 资源总量，用于测试与文档核对。 */
export const VISUAL_ASSET_TOTAL_BYTES = 3_982_926;

/** 音效名与 V8 sound() 的键一致，19 个。 */
export const SFX_NAMES = VISUAL_ASSETS.filter((asset) => asset.kind === 'sfx').map((asset) => asset.name);

/** BGM 名，四个主题各一首，索引与主题 id 对齐。 */
export const BGM_NAMES = VISUAL_ASSETS.filter((asset) => asset.kind === 'bgm').map((asset) => asset.name);

const BASE = import.meta.env.BASE_URL;

/** 拼接资源地址；以 BASE_URL 为前缀，兼容子路径部署。 */
export function assetUrl(path: string): string {
  // Vitest runs in development mode and resolves assets from the package root;
  // production builds retain the GitHub Pages sub-path configured by Vite.
  const runtimeBase = import.meta.env.PROD ? BASE : '/';
  const base = runtimeBase.endsWith('/') ? runtimeBase : `${runtimeBase}/`;
  return `${base}${path}`;
}

/** 按名称取资源，未知名称返回 null，避免调用方拿到 undefined 后直接解构。 */
export function getAsset(name: string): VisualAsset | null {
  return VISUAL_ASSETS.find((asset) => asset.name === name) ?? null;
}

/** 主题对应的 BGM 地址；主题越界回退到第一首。 */
export function bgmUrl(themeId: number): string {
  const index = themeId >= 0 && themeId < BGM_NAMES.length ? themeId : 0;
  return assetUrl(`visual/audio/bgm/theme-${index}.ogg`);
}
