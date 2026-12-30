import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_VISUAL_SETTINGS,
  VISUAL_SETTINGS_KEY,
  createVisualSettingsStore,
  loadVisualSettings,
  normalizeVisualSettings,
  saveVisualSettings,
} from '../settings';

describe('视觉本地设置', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('独立保存音效开关和十格音量，丢弃越界或非整数音量', () => {
    saveVisualSettings({ ...DEFAULT_VISUAL_SETTINGS, musicVolume: 0, effectsMuted: true });
    expect(loadVisualSettings()).toMatchObject({ musicVolume: 0, effectsMuted: true });
    for (const musicVolume of [-1, 11, 3.5, NaN, '4']) {
      expect(normalizeVisualSettings({ musicVolume })).not.toHaveProperty('musicVolume');
    }
  });

  it('主动关闭音乐后刷新仍保留关闭偏好', () => {
    const store = createVisualSettingsStore();
    store.update({ music: false });
    expect(loadVisualSettings().music).toBe(false);
  });

  it('默认值：lowFx 关闭，flash 开启', () => {
    expect(DEFAULT_VISUAL_SETTINGS).toEqual({ lowFx: false, flash: true , music: true});
    expect(loadVisualSettings()).toEqual({ lowFx: false, flash: true , music: true});
  });

  it('保存后可以读回，只写本地键，不触碰单机存档键', () => {
    const saved = saveVisualSettings({ lowFx: true, flash: false });
    expect(saved).toBe(true);
    expect(localStorage.getItem(VISUAL_SETTINGS_KEY)).toBe('{"lowFx":true,"flash":false,"music":true}');
    expect(loadVisualSettings()).toEqual({ lowFx: true, flash: false , music: true});
    expect(localStorage.getItem('bombcat:game-snapshot:v1')).toBeNull();
  });

  it('缺失、损坏、类型错误的设置回退默认值，不抛错', () => {
    localStorage.setItem(VISUAL_SETTINGS_KEY, '{不是 JSON');
    expect(loadVisualSettings()).toEqual({ lowFx: false, flash: true , music: true});
    localStorage.setItem(VISUAL_SETTINGS_KEY, '{"lowFx":"yes","flash":0}');
    expect(loadVisualSettings()).toEqual({ lowFx: false, flash: true , music: true});
    localStorage.setItem(VISUAL_SETTINGS_KEY, 'null');
    expect(loadVisualSettings()).toEqual({ lowFx: false, flash: true , music: true});
    expect(normalizeVisualSettings(undefined)).toEqual({ lowFx: false, flash: true , music: true});
    expect(normalizeVisualSettings({ flash: false })).toEqual({ lowFx: false, flash: false , music: true});
  });

  it('localStorage 不可用时读取返回默认值、写入返回 false', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(loadVisualSettings()).toEqual({ lowFx: false, flash: true , music: true});
    expect(saveVisualSettings({ lowFx: true, flash: true })).toBe(false);
    getItem.mockRestore();
    setItem.mockRestore();
  });

  it('设置仓库支持订阅与取消订阅，更新会写回本地', () => {
    const store = createVisualSettingsStore({ lowFx: false, flash: true });
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    const next = store.update({ lowFx: true });
    expect(next).toEqual({ lowFx: true, flash: true , music: true});
    expect(store.get()).toEqual({ lowFx: true, flash: true , music: true});
    expect(listener).toHaveBeenCalledWith({ lowFx: true, flash: true , music: true});
    expect(loadVisualSettings()).toEqual({ lowFx: true, flash: true , music: true});
    unsubscribe();
    store.update({ flash: false });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
