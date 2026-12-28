/**
 * Game UI 线性图标。
 * 统一 24×24 视框、2px 线宽、圆端点与圆连接；使用 currentColor，不引入图标字体或图标包。
 */
import type { SVGProps } from 'react';

export type GameIconName =
  | 'back'
  | 'close'
  | 'settings'
  | 'copy'
  | 'share'
  | 'users'
  | 'crown'
  | 'check'
  | 'clock'
  | 'warn'
  | 'info'
  | 'plus'
  | 'more';

export interface GameIconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  name: GameIconName;
  size?: number;
  /** 提供 title 时图标作为有名称的图像暴露给辅助技术，否则视为装饰。 */
  title?: string;
}

export function GameIcon({ name, size = 24, title, className, ...rest }: GameIconProps) {
  const decorative = !title;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={['g-icon', className].filter(Boolean).join(' ')}
      role={decorative ? undefined : 'img'}
      aria-label={title}
      aria-hidden={decorative ? true : undefined}
      focusable="false"
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {iconContent(name)}
    </svg>
  );
}

function iconContent(name: GameIconName) {
  switch (name) {
    case 'back':
      return <path d="M14.5 5 L7.5 12 L14.5 19" />;
    case 'close':
      return <path d="M6 6 L18 18 M18 6 L6 18" />;
    case 'settings':
      return (
        <>
          <path d="M4 7 L20 7 M4 17 L20 17" />
          <circle cx="9" cy="7" r="2.5" fill="var(--g-surface, #10253a)" />
          <circle cx="15" cy="17" r="2.5" fill="var(--g-surface, #10253a)" />
        </>
      );
    case 'copy':
      return (
        <>
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M15 9 V6 A2 2 0 0 0 13 4 H6 A2 2 0 0 0 4 6 V13 A2 2 0 0 0 6 15 H9" />
        </>
      );
    case 'share':
      return (
        <>
          <circle cx="18" cy="5" r="2.5" />
          <circle cx="6" cy="12" r="2.5" />
          <circle cx="18" cy="19" r="2.5" />
          <path d="M8.2 10.8 L15.8 6.2 M8.2 13.2 L15.8 17.8" />
        </>
      );
    case 'users':
      return (
        <>
          <circle cx="9" cy="8" r="3" />
          <path d="M3.5 19 C3.5 15.5 6 14 9 14 C12 14 14.5 15.5 14.5 19" />
          <path d="M16 5.5 A3 3 0 0 1 16 11.5 M17.5 14.2 C19.3 14.8 20.5 16.3 20.5 19" />
        </>
      );
    case 'crown':
      return <path d="M4 17 L3 8 L8.5 12 L12 5 L15.5 12 L21 8 L20 17 Z M4.5 20 H19.5" />;
    case 'check':
      return <path d="M5 12.5 L10 17.5 L19.5 7" />;
    case 'clock':
      return (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5 V12 L15.5 14" />
        </>
      );
    case 'warn':
      return (
        <>
          <path d="M12 3.5 L21.5 20 H2.5 Z" />
          <path d="M12 9 V14" />
          <circle cx="12" cy="17" r="0.8" fill="currentColor" stroke="none" />
        </>
      );
    case 'info':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11 V17" />
          <circle cx="12" cy="7.5" r="0.9" fill="currentColor" stroke="none" />
        </>
      );
    case 'plus':
      return <path d="M12 5 V19 M5 12 H19" />;
    case 'more':
      return (
        <>
          <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
        </>
      );
  }
}
