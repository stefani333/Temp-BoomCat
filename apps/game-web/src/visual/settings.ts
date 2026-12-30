/**
 * 视觉本地设置：lowFx（低特效）与 flash（白闪）。
 *
 * 只保存在本机 localStorage，不上报服务端，也不进入玩家资料。
 * 读取失败、字段缺失、类型错误一律回退默认值，保证设置损坏不会让牌桌渲染报错。
 */

export interface VisualSettings {
  /** 低特效模式：降低粒子、阴影、模糊与混合模式开销，保留关键事件反馈。默认关闭。 */
  lowFx: boolean;
  /** 白闪：关闭后禁用白闪、爆闪等强闪烁。默认开启。 */
  flash: boolean;
  muted?: boolean;
  music?: boolean;
  musicVolume?: number;
  effectsMuted?: boolean;
  theme?: number;
}

export const DEFAULT_VISUAL_SETTINGS: VisualSettings = Object.freeze({
  lowFx: false,
  flash: true,
  music: true,
});

/** 独立于单机存档的键，避免续局存档结构与偏好互相影响。 */
export const VISUAL_SETTINGS_KEY = 'bombcat:visual-settings:v1';

function readStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    // 隐私模式下访问 localStorage 可能直接抛错
    return null;
  }
}

/** 校验每个偏好字段，其他类型（含缺失）沿用默认值。 */
export function normalizeVisualSettings(value: unknown): VisualSettings {
  if (!value || typeof value !== 'object') return { ...DEFAULT_VISUAL_SETTINGS };
  const source = value as Partial<Record<keyof VisualSettings, unknown>>;
  return {
    lowFx: typeof source.lowFx === 'boolean' ? source.lowFx : DEFAULT_VISUAL_SETTINGS.lowFx,
    flash: typeof source.flash === 'boolean' ? source.flash : DEFAULT_VISUAL_SETTINGS.flash,
    ...(source.muted === true && { muted: true }),
    ...(source.effectsMuted === true && { effectsMuted: true }),
    ...(typeof source.musicVolume === 'number' && Number.isInteger(source.musicVolume) &&
      source.musicVolume >= 0 && source.musicVolume <= 10 && { musicVolume: source.musicVolume }),
    music: typeof source.music === 'boolean' ? source.music : DEFAULT_VISUAL_SETTINGS.music,
    ...(typeof source.theme === 'number' && [1, 2, 3].includes(source.theme) && { theme: source.theme }),
  };
}

export function loadVisualSettings(): VisualSettings {
  const storage = readStorage();
  if (!storage) return { ...DEFAULT_VISUAL_SETTINGS };
  try {
    const raw = storage.getItem(VISUAL_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_VISUAL_SETTINGS };
    return normalizeVisualSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_VISUAL_SETTINGS };
  }
}

/** 写入设置；存储不可用时返回 false，由调用方决定是否提示，不抛错。 */
export function saveVisualSettings(settings: VisualSettings): boolean {
  const storage = readStorage();
  if (!storage) return false;
  try {
    storage.setItem(VISUAL_SETTINGS_KEY, JSON.stringify(normalizeVisualSettings(settings)));
    return true;
  } catch {
    return false;
  }
}

export interface VisualSettingsStore {
  get(): VisualSettings;
  /** 合并补丁并写回本地，返回合并后的完整设置。 */
  update(patch: Partial<VisualSettings>): VisualSettings;
  subscribe(listener: (settings: VisualSettings) => void): () => void;
}

/** 供 React 订阅的最小设置仓库；不持有任何游戏状态。 */
export function createVisualSettingsStore(initial: VisualSettings = loadVisualSettings()): VisualSettingsStore {
  let current = normalizeVisualSettings(initial);
  const listeners = new Set<(settings: VisualSettings) => void>();
  return {
    get: () => current,
    update(patch) {
      current = normalizeVisualSettings({ ...current, ...patch });
      saveVisualSettings(current);
      for (const listener of listeners) listener(current);
      return current;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** 应用内共享的视觉设置实例，供牌桌与设置菜单共同订阅。 */
export const visualSettings = createVisualSettingsStore();
