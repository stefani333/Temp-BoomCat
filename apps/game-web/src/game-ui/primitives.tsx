/**
 * BOMB CAT Game UI 基础组件。
 * 仅消费 game-ui/tokens.css 中的 --g-* 变量与 .g-* 类名，不修改旧组件与牌桌样式。
 */
import type {
  ButtonHTMLAttributes,
  CSSProperties,
  HTMLAttributes,
  ReactNode,
} from 'react';
import { assetUrl } from '../visual/assets';
import { AVATAR_BY_SEAT_INDEX } from '../table/canvas/atlas';
import { GameIcon } from './icons';

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

/* ============ 场景与页面骨架 ============ */

export interface GameBackdropProps {
  /** 低特效模式：关闭背景星光闪烁，只保留静态场景。 */
  lowFx?: boolean;
  className?: string;
}

/** 固定全屏主题场景；所有装饰层不接收指针事件。 */
export function GameBackdrop({ lowFx, className }: GameBackdropProps) {
  return (
    <div
      className={cx('g-backdrop', className)}
      data-low-fx={lowFx ? 'true' : undefined}
      aria-hidden="true"
    >
      <span className="g-backdrop__stars" />
      <span className="g-backdrop__orb" />
      <span className="g-backdrop__ridge g-backdrop__ridge--far" />
      <span className="g-backdrop__ridge g-backdrop__ridge--near" />
      <span className="g-backdrop__glow" />
    </div>
  );
}

export type GameScreenVariant = 'default' | 'narrow' | 'wide';

export interface GameScreenProps extends HTMLAttributes<HTMLDivElement> {
  variant?: GameScreenVariant;
  /** 页面存在固定底部操作栏时，为内容区预留 Dock 与安全区高度。 */
  withDock?: boolean;
}

/** 页面内容承载层：统一最大宽度、水平安全区、底部留白与入场过渡。 */
export function GameScreen({
  variant = 'default',
  withDock = false,
  className,
  children,
  ...rest
}: GameScreenProps) {
  return (
    <div
      className={cx(
        'g-screen',
        `g-screen--${variant}`,
        withDock && 'g-screen--with-dock',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface GameTopBarProps {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  onBack?: () => void;
  backLabel?: string;
  leading?: ReactNode;
  right?: ReactNode;
  className?: string;
}

/** 顶部栏：处理顶部安全区，返回固定在最左，标题单行省略。 */
export function GameTopBar({
  title,
  subtitle,
  eyebrow,
  onBack,
  backLabel = '返回',
  leading,
  right,
  className,
}: GameTopBarProps) {
  return (
    <header className={cx('g-topbar', className)}>
      <div className="g-topbar__inner">
        <div className="g-topbar__lead">
          {onBack ? (
            <GameIconButton label={backLabel} onClick={onBack}>
              <GameIcon name="back" />
            </GameIconButton>
          ) : (
            leading
          )}
        </div>
        <div className="g-topbar__heading">
          {eyebrow ? <p className="g-topbar__eyebrow">{eyebrow}</p> : null}
          <h1 className="g-topbar__title">{title}</h1>
          {subtitle ? <p className="g-topbar__subtitle">{subtitle}</p> : null}
        </div>
        <div className="g-topbar__right">{right}</div>
      </div>
    </header>
  );
}

/* ============ 面板 ============ */

export type GamePanelVariant = 'panel' | 'hero' | 'inset' | 'plain';
export type GamePanelPadding = 'none' | 'sm' | 'md' | 'lg';

export interface GamePanelProps extends HTMLAttributes<HTMLDivElement> {
  variant?: GamePanelVariant;
  padding?: GamePanelPadding;
}

/** 牌桌同源面板：深蓝底、金色描边、大圆角与内高光。 */
export function GamePanel({
  variant = 'panel',
  padding = 'md',
  className,
  children,
  ...rest
}: GamePanelProps) {
  return (
    <div
      className={cx(
        'g-panel',
        `g-panel--${variant}`,
        `g-panel--pad-${padding}`,
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

/* ============ 按钮 ============ */

export type GameButtonVariant = 'primary' | 'secondary' | 'mint' | 'ghost' | 'danger';
export type GameButtonSize = 'sm' | 'md' | 'lg';

export interface GameButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  variant?: GameButtonVariant;
  /** sm=44px，md=48px，lg=52px；默认 52px，保证主操作达到触控基准。 */
  size?: GameButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
  icon?: ReactNode;
  children: ReactNode;
}

export function GameButton({
  variant = 'primary',
  size = 'lg',
  loading = false,
  fullWidth = false,
  icon,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: GameButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        'g-btn',
        `g-btn--${variant}`,
        `g-btn--${size}`,
        loading && 'is-loading',
        fullWidth && 'g-btn--block',
        className,
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? (
        <span className="g-btn__spinner" aria-hidden="true" />
      ) : icon ? (
        <span className="g-btn__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span className="g-btn__label">{children}</span>
    </button>
  );
}

export type GameIconButtonTone = 'default' | 'primary' | 'ghost' | 'danger';

export interface GameIconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  /** 必填，作为按钮的无障碍名称。 */
  label: string;
  tone?: GameIconButtonTone;
  badge?: ReactNode;
}

/** 44×44 图标按钮；图标通过 children 传入 GameIcon 或任意 SVG。 */
export function GameIconButton({
  label,
  tone = 'default',
  badge,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: GameIconButtonProps) {
  return (
    <button
      type={type}
      className={cx('g-icon-btn', `g-icon-btn--${tone}`, className)}
      aria-label={label}
      disabled={disabled}
      {...rest}
    >
      <span className="g-icon-btn__icon" aria-hidden="true">
        {children}
      </span>
      {badge !== undefined && badge !== null ? (
        <span className="g-icon-btn__badge" aria-hidden="true">
          {badge}
        </span>
      ) : null}
    </button>
  );
}

/* ============ 徽标 ============ */

export type GameBadgeTone = 'neutral' | 'gold' | 'mint' | 'danger' | 'offline' | 'demo';

export interface GameBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: GameBadgeTone;
}

export function GameBadge({
  tone = 'neutral',
  className,
  children,
  ...rest
}: GameBadgeProps) {
  return (
    <span className={cx('g-badge', `g-badge--${tone}`, className)} {...rest}>
      {children}
    </span>
  );
}

/* ============ 圆形头像 ============ */

export type GameAvatarSize = 40 | 56 | 72 | 96;

export interface GameAvatarProps {
  name: string;
  /** 座位序号（1 起）；未提供时使用主题头像。 */
  seat?: number;
  /** 显式指定精灵索引 0–17，优先级高于 seat。 */
  spriteIndex?: number;
  size?: GameAvatarSize;
  current?: boolean;
  ready?: boolean;
  host?: boolean;
  offline?: boolean;
  eliminated?: boolean;
  className?: string;
}

function normalizeSpriteIndex(index: number) {
  const value = Number.isFinite(index) ? Math.trunc(index) : 16;
  return value >= 0 && value <= 17 ? value : 16;
}

function avatarSpriteStyle(index: number): CSSProperties {
  const sprite = normalizeSpriteIndex(index);
  return {
    backgroundImage: `url("${assetUrl(sprite < 9 ? 'visual/art/a.jpg' : 'visual/art/b.jpg')}")`,
    backgroundSize: '300% 300%',
    backgroundPosition: `${(sprite % 3) * 50}% ${Math.floor((sprite % 9) / 3) * 50}%`,
  };
}

/** 圆形玩家头像：统一墨色外环 + 奶油白/金色内环，可叠加房主、准备、离线、淘汰状态。 */
export function GameAvatar({
  name,
  seat,
  spriteIndex,
  size = 56,
  current = false,
  ready = false,
  host = false,
  offline = false,
  eliminated = false,
  className,
}: GameAvatarProps) {
  const seatIndex = seat ? AVATAR_BY_SEAT_INDEX[seat - 1] : undefined;
  const sprite = spriteIndex ?? seatIndex ?? 16;
  const status = [
    current && '当前回合',
    host && '房主',
    ready && '已准备',
    offline && '离线',
    eliminated && '已淘汰',
  ].filter(Boolean);
  const label = status.length ? `${name}，${status.join('，')}` : name;
  const style = { '--g-avatar-size': `${size}px` } as CSSProperties;

  return (
    <span
      className={cx(
        'g-avatar',
        current && 'is-current',
        ready && 'is-ready',
        host && 'is-host',
        offline && 'is-offline',
        eliminated && 'is-eliminated',
        className,
      )}
      style={style}
      data-size={size}
      role="img"
      aria-label={label}
      title={seat ? `座位 ${seat} · ${name}` : name}
    >
      <span className="g-avatar__disc" style={avatarSpriteStyle(sprite)} aria-hidden="true" />
      {host ? (
        <span className="g-avatar__stamp g-avatar__stamp--host" aria-hidden="true">
          <GameIcon name="crown" size={14} />
        </span>
      ) : null}
      {ready ? (
        <span className="g-avatar__stamp g-avatar__stamp--ready" aria-hidden="true">
          <GameIcon name="check" size={14} />
        </span>
      ) : null}
      {offline ? <span className="g-avatar__offline" aria-hidden="true" /> : null}
    </span>
  );
}
