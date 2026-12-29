import { THEMES } from '../../visual/tokens';

// 保留主题 ID、音轨与图集索引。菜单预览与两个方向的牌桌共用材质。
export const rooftopSky = ['#543650', '#974956', '#f39859', '#ffe6a2'] as const;
export const sageFelt = ['#99ac69', '#647f50', '#395442', '#28382d'] as const;
export const tableThemes = THEMES.map(theme => theme.id === 0
  ? { ...theme, skyGradient: rooftopSky, felt: sageFelt[1] }
  : theme);
