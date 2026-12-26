/**
 * V8 精灵图集读取。
 *
 * V8 用两张 3×3 图集承载卡面与头像：id 0-8 在 a.jpg，9-17 在 b.jpg。
 * 这里保持同样的取图规则，避免重新切图导致视觉偏差。
 */

import { assetUrl } from '../../visual/assets';

/** V8 cards 表中的精灵索引。 */
export const CARD_SPRITE_INDEX = {
  burger: 0,
  seeFuture: 1,
  defuse: 2,
  bomb: 3,
  skip: 4,
  shuffle: 5,
  iceCream: 9,
  fries: 10,
  burrito: 11,
  friedChicken: 12,
  attack: 13,
  favor: 14,
  nope: 15,
} as const;

/** 对手头像按座位顺序取用，与 V8 board() 的 [6,7,8,17] 一致，第五席复用主题头像。 */
export const AVATAR_BY_SEAT_INDEX = [6, 7, 8, 17, 16] as const;

export interface AtlasImages {
  a: HTMLImageElement | null;
  b: HTMLImageElement | null;
}

/**
 * 创建图集加载器。加载失败时返回 null 图集，绘制方退回纯色占位，不影响对局。
 */
export function loadAtlas(onLoad?: () => void): AtlasImages {
  const images: AtlasImages = { a: null, b: null };
  if (typeof Image === 'undefined') return images;
  for (const key of ['a', 'b'] as const) {
    try {
      const image = new Image();
      image.src = assetUrl(`visual/art/${key}.jpg`);
      image.onload = () => {
        images[key] = image;
        onLoad?.();
      };
      image.onerror = () => {
        images[key] = null;
      };
    } catch {
      images[key] = null;
    }
  }
  return images;
}

/** 卡牌 key → 精灵索引；未知 key 返回 null，由调用方画占位。 */
export function spriteIndexOf(cardKey: string): number | null {
  if (cardKey in CARD_SPRITE_INDEX) {
    return CARD_SPRITE_INDEX[cardKey as keyof typeof CARD_SPRITE_INDEX];
  }
  return null;
}
