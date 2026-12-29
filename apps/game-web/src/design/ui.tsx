/*
 * 纸箱工坊共用组件。
 * 所有组件只消费 tokens.css / design.css 中的变量与类名，不内联颜色值，
 * 保证 /design 规范页与四个目标页面使用同一套视觉来源。
 */
import {
  useLayoutEffect,
  useRef,
  useId,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { assetUrl } from '../visual/assets';
import { AVATAR_BY_SEAT_INDEX } from '../table/canvas/atlas';
import { createPortal } from 'react-dom';
import { cardDisplayName, type Card, type CardType, type CatName } from '@bombcat/game-core';

/* ============ 品牌与插画 ============ */

export function BrandMark({ size = 40 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="炸弹猫咪品牌标识"
      style={{ flex: '0 0 auto' }}
    >
      <rect x="3" y="3" width="58" height="58" rx="16" fill="var(--bc-kraft)" stroke="var(--bc-ink)" strokeWidth="3" />
      <path d="M15 27 L13 10 L30 18 Z" fill="var(--bc-paper-white)" stroke="var(--bc-ink)" strokeWidth="3" strokeLinejoin="round" />
      <path d="M49 27 L51 10 L34 18 Z" fill="var(--bc-paper-white)" stroke="var(--bc-ink)" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="32" cy="36" r="18" fill="var(--bc-paper-white)" stroke="var(--bc-ink)" strokeWidth="3" />
      <circle cx="25" cy="33" r="2.6" fill="var(--bc-ink)" />
      <circle cx="39" cy="33" r="2.6" fill="var(--bc-ink)" />
      <path d="M28 42 Q32 46 36 42" fill="none" stroke="var(--bc-ink)" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M46 14 Q56 10 54 20" fill="none" stroke="var(--bc-orange)" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="54" cy="21" r="3.4" fill="var(--bc-orange)" stroke="var(--bc-ink)" strokeWidth="2" />
    </svg>
  );
}

/** 五种特殊猫咪使用不同耳形与配饰剪影，全部为原创几何图形。 */
export function CatArt({ cat, size = 40 }: { cat?: CatName; size?: number }) {
  const ear = (() => {
    switch (cat) {
      case 'fries':
        return <path d="M14 24 L12 8 L24 16 Z M50 24 L52 8 L40 16 Z" />;
      case 'burger':
        return <path d="M12 26 Q16 10 24 20 Z M52 26 Q48 10 40 20 Z" />;
      case 'burrito':
        return <path d="M14 26 L10 12 L26 18 Z M50 26 L54 12 L38 18 Z" />;
      case 'friedChicken':
        return <path d="M16 24 L14 6 L28 16 Z M48 24 L50 6 L36 16 Z" />;
      default:
        return <path d="M12 26 L10 8 L26 17 Z M52 26 L54 8 L38 17 Z" />;
    }
  })();
  const accessory = (() => {
    switch (cat) {
      case 'iceCream':
        return <path d="M32 54 L28 62 L36 62 Z" />;
      case 'fries':
        return <path d="M26 58 L26 48 M32 58 L32 46 M38 58 L38 48" />;
      case 'burger':
        return <path d="M26 56 Q32 62 38 56" />;
      case 'burrito':
        return <path d="M26 54 Q32 60 38 54 M26 58 Q32 64 38 58" />;
      case 'friedChicken':
        return <path d="M28 54 Q32 60 36 54" />;
      default:
        return null;
    }
  })();
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="cat-face">
      {ear}
      <circle cx="32" cy="36" r="17" />
      <circle cx="25" cy="33" r="2.4" className="cat-face__eye" />
      <circle cx="39" cy="33" r="2.4" className="cat-face__eye" />
      <path d="M28 42 Q32 45 36 42" className="cat-face__mouth" />
      {accessory}
    </svg>
  );
}

const TYPE_CODE: Record<CardType, string> = {
  bomb: 'BOMB',
  defuse: 'DEFUSE',
  nope: 'NOPE',
  favor: 'FAVOR',
  attack: 'ATTACK',
  skip: 'SKIP',
  shuffle: 'SHUFFLE',
  seeFuture: 'FUTURE',
  cat: 'CAT',
};

const TYPE_HINT: Record<CardType, string> = {
  bomb: '抽到必须拆除',
  defuse: '避免淘汰',
  nope: '取消卡牌效果',
  favor: '索要一张手牌',
  attack: '下家两个回合',
  skip: '不抽牌结束回合',
  shuffle: '洗乱抽牌堆',
  seeFuture: '查看顶部三张',
  cat: '组合出牌',
};

export function CardArt({ card }: { card: Card }) {
  if (card.type === 'cat') return <CatArt cat={card.cat} size={46} />;
  switch (card.type) {
    case 'bomb':
      return (
        <svg width="46" height="46" viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="22" cy="28" r="13" fill="none" stroke="currentColor" strokeWidth="4" />
          <path d="M32 18 Q38 10 42 14" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
          <path d="M40 10 L44 6 M42 16 L47 15" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    case 'defuse':
      return (
        <svg width="46" height="46" viewBox="0 0 48 48" aria-hidden="true">
          <path d="M24 6 C34 18 40 25 40 31 A16 16 0 0 1 8 31 C8 25 14 18 24 6 Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
          <path d="M18 31 Q24 37 30 31" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    case 'nope':
      return (
        <svg width="46" height="46" viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="16" fill="none" stroke="currentColor" strokeWidth="4" />
          <path d="M13 13 L35 35" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
        </svg>
      );
    case 'favor':
      return (
        <svg width="46" height="46" viewBox="0 0 48 48" aria-hidden="true">
          <rect x="8" y="16" width="20" height="16" rx="3" fill="none" stroke="currentColor" strokeWidth="3.5" />
          <path d="M30 24 L42 24 M36 18 L42 24 L36 30" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'attack':
      return (
        <svg width="46" height="46" viewBox="0 0 48 48" aria-hidden="true">
          <path d="M8 34 L20 10 M18 36 L28 12 M28 38 L36 14" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
          <path d="M8 40 L40 40" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
        </svg>
      );
    case 'skip':
      return (
        <svg width="46" height="46" viewBox="0 0 48 48" aria-hidden="true">
          <path d="M12 12 L24 24 L12 36 Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
          <path d="M26 12 L38 24 L26 36 Z" fill="currentColor" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
        </svg>
      );
    case 'shuffle':
      return (
        <svg width="46" height="46" viewBox="0 0 48 48" aria-hidden="true">
          <path d="M8 16 L40 32 M8 32 L40 16" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
          <path d="M34 10 L42 16 L34 21 M34 27 L42 32 L34 38" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinejoin="round" />
        </svg>
      );
    case 'seeFuture':
      return (
        <svg width="46" height="46" viewBox="0 0 48 48" aria-hidden="true">
          <path d="M6 24 Q24 8 42 24 Q24 40 6 24 Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
          <circle cx="24" cy="24" r="6" fill="currentColor" />
        </svg>
      );
    default:
      return null;
  }
}

export interface GameCardProps {
  card: Card;
  selected?: boolean;
  disabled?: boolean;
  compact?: boolean;
  onClick?: () => void;
  title?: string;
}

export function GameCard({ card, selected, disabled, compact, onClick, title }: GameCardProps) {
  const className = [
    'card',
    `card--${card.type}`,
    card.cat ? `card--cat-${card.cat}` : '',
    selected ? 'is-selected' : '',
    compact ? 'card--compact' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      type="button"
      className={className}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      title={title ?? `${cardDisplayName(card)}：${TYPE_HINT[card.type]}`}
    >
      <span className="card__code">{TYPE_CODE[card.type]}</span>
      <span className="card__art" aria-hidden="true">
        <CardArt card={card} />
      </span>
      <span className="card__name">{cardDisplayName(card)}</span>
      <span className="card__hint">{TYPE_HINT[card.type]}</span>
    </button>
  );
}

export function FaceDownCard({ compact }: { compact?: boolean }) {
  return <span className={`bc-card-back${compact ? ' card--compact' : ''}`} aria-hidden="true" />;
}

/* ============ 按钮 ============ */

type Variant = 'primary' | 'secondary' | 'accent' | 'ghost' | 'danger' | 'muted';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'sm' | 'md' | 'tiny';
  block?: boolean;
  loading?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  block,
  loading,
  className,
  children,
  disabled,
  ...rest
}: ButtonProps) {
  const classes = [
    'btn',
    variant !== 'secondary' ? `btn--${variant}` : '',
    size === 'sm' ? 'btn--sm' : size === 'tiny' ? 'btn--tiny' : '',
    block ? 'btn--block' : '',
    loading ? 'btn--loading' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button type="button" className={classes} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {children}
    </button>
  );
}

/* ============ 表单 ============ */

export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <label className={`field${error ? ' field--error' : ''}`} htmlFor={htmlFor}>
      <span>{label}</span>
      {children}
      {error ? <span className="field__error" role="alert" id={htmlFor ? htmlFor + "-error" : undefined}>{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </label>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} />;
}

/** 从粘贴内容中识别邀请链接或房间号，统一转大写并过滤易混淆字符。 */
export function normalizeRoomCode(raw: string): string {
  const trimmed = raw.trim();
  const fromPath = trimmed.match(/\/room\/([A-Za-z0-9]{1,12})(?:[/?#]|$)/i);
  const fromQuery = trimmed.match(/[?&]room=([A-Za-z0-9]{1,12})(?:[&#]|$)/i);
  const linkCode = fromPath?.[1] ?? fromQuery?.[1];
  if (!linkCode && trimmed.includes('://')) return '';
  const candidate = linkCode ?? trimmed;
  return candidate.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, '').slice(0, 6);
}

export function RoomCodeInput({
  value,
  onChange,
  disabled,
  onEnter,
  autoFocus,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  onEnter?: () => void;
  autoFocus?: boolean;
  error?: string;
}) {
  const id = useId();
  return (
    <Field label="六位房间号" htmlFor={id} error={error} hint="不含 I、O、0、1；不区分大小写，自动转大写">
      <input
        id={id}
        className="bc-code-input"
        value={value}
        disabled={disabled}
        autoFocus={autoFocus}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        inputMode="text"
        placeholder="请输入6位房间号"
        aria-label="六位房间号"
        aria-invalid={!!error}
        aria-describedby={error ? id + "-error" : undefined}
        onPaste={event => {
          const pasted = event.clipboardData.getData('text');
          if (/\/room\/|[?&]room=/i.test(pasted)) {
            event.preventDefault();
            onChange(normalizeRoomCode(pasted));
          }
        }}
        onChange={event => onChange(normalizeRoomCode(event.target.value))}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && !event.repeat) onEnter?.();
        }}
      />
    </Field>
  );
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  disabled,
  ariaLabel,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={ariaLabel}>
      {options.map(option => (
        <button
          key={String(option.value)}
          type="button"
          className={option.value === value ? 'is-active' : ''}
          aria-pressed={option.value === value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/* ============ 状态元素 ============ */

type PillTone = 'default' | 'host' | 'me' | 'ready' | 'wait' | 'offline' | 'out' | 'turn' | 'attack' | 'demo';

const PILL_CLASS: Record<PillTone, string> = {
  default: '',
  host: 'bc-pill--host',
  me: 'bc-pill--me',
  ready: 'bc-pill--ready',
  wait: 'bc-pill--wait',
  offline: 'bc-pill--offline',
  out: 'bc-pill--out',
  turn: 'bc-pill--turn',
  attack: 'bc-pill--attack',
  demo: 'bc-pill--demo',
};

export function Pill({ tone = 'default', children }: { tone?: PillTone; children: ReactNode }) {
  return <span className={['bc-pill', PILL_CLASS[tone]].filter(Boolean).join(' ')}>{children}</span>;
}

export function OnlineDot({ online }: { online: boolean }) {
  return <span className={`bc-online-dot${online ? '' : ' bc-online-dot--off'}`} aria-label={online ? '在线' : '离线'} />;
}

export function spriteStyle(index: number) {
  return {
    backgroundImage: 'url("' + assetUrl(index < 9 ? 'visual/art/a.jpg' : 'visual/art/b.jpg') + '")',
    backgroundSize: '300% 300%',
    backgroundPosition: (index % 3) * 50 + '% ' + Math.floor((index % 9) / 3) * 50 + '%',
  };
}

export function Avatar({
  name,
  seat,
  size = 'md',
  eliminated,
}: {
  name: string;
  seat?: number;
  size?: 'sm' | 'md' | 'lg';
  eliminated?: boolean;
}) {
  const sprite = AVATAR_BY_SEAT_INDEX[(seat ?? 1) - 1] ?? 16;
  return (
    <span
      className={[
        'bc-avatar',
        size === 'sm' ? 'bc-avatar--sm' : size === 'lg' ? 'bc-avatar--lg' : '',
        eliminated ? 'bc-avatar--out' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={spriteStyle(sprite)}
      title={seat ? `座位 ${seat} · ${name}` : name}
      aria-hidden="true"
    />
  );
}

export function Banner({
  tone = 'info',
  children,
  actions,
  role = 'status',
}: {
  tone?: 'info' | 'warn' | 'error' | 'demo' | 'default';
  children: ReactNode;
  actions?: ReactNode;
  role?: 'status' | 'alert';
}) {
  return (
    <div className={`clay banner banner--${tone}`} role={role}>
      <span>{children}</span>
      {actions ? <div className="banner__actions">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="bc-empty">
      <div aria-hidden="true">
        <svg width="44" height="44" viewBox="0 0 64 64">
          <rect x="6" y="18" width="52" height="36" rx="6" fill="none" stroke="var(--bc-line-strong)" strokeWidth="3" />
          <path d="M6 26 L58 26" stroke="var(--bc-line-strong)" strokeWidth="3" />
          <path d="M22 18 L22 10 L42 10 L42 18" fill="none" stroke="var(--bc-line-strong)" strokeWidth="3" />
        </svg>
      </div>
      <strong>{title}</strong>
      {description ? <p>{description}</p> : null}
      {action}
    </div>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="bc-loading" role="status">
      <span className="bc-spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function Skeleton({ height = 16, width = '100%' }: { height?: number | string; width?: number | string }) {
  return <div className="bc-skeleton" style={{ height, width }} aria-hidden="true" />;
}

/* ============ 浮层 ============ */

export function Modal({
  title,
  description,
  children,
  actions,
  onClose,
  sheet,
  narrow,
  dismissOnBackdrop,
  stage,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  onClose?: () => void;
  sheet?: boolean;
  narrow?: boolean;
  dismissOnBackdrop?: boolean;
  stage?: string;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const descriptionId = useId();
  const close = useRef(onClose);
  useLayoutEffect(() => { close.current = onClose; });

  useLayoutEffect(() => {
    const panel = dialog.current!;
    const trigger = document.activeElement;
    const top = () => Array.from(document.querySelectorAll('.bc-backdrop > .modal')).slice(-1)[0];
    panel.focus();
    const handler = (event: KeyboardEvent) => {
      if (top() !== panel || event.isComposing || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!event.repeat) close.current?.();
      }
      if (event.key !== 'Tab') return;
      const controls = Array.from(panel.querySelectorAll<HTMLElement>(
        'button:enabled, input:enabled, select:enabled, textarea:enabled, summary, a[href], [tabindex="0"]',
      )).filter(node => (node.tabIndex >= 0 || node.tagName === 'SUMMARY') && !node.closest('[hidden], [inert]'));
      const first = controls[0] ?? panel;
      const last = controls[controls.length - 1] ?? panel;
      const active = document.activeElement;
      if (!panel.contains(active) || active === panel || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => {
      window.removeEventListener('keydown', handler);
      if (top() === panel && trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);

  return createPortal(
    <div onClick={event => {
      if (dismissOnBackdrop && event.target === event.currentTarget) onClose?.();
    }} className={`bc-backdrop${stage ? ' bc-backdrop--stage' : ''}${sheet ? ' bc-backdrop--sheet' : ''}`}>
      <div
        className={`modal${stage ? ` bc-game-stage ${stage}` : ' clay'}${sheet ? ' bc-sheet' : ''}${narrow ? ' bc-modal--narrow' : ''}`}
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-describedby={description ? descriptionId : undefined}
        aria-modal="true"
        aria-label={title}
      >
        <h3 className={stage ? 'bc-stage-label' : undefined}>{title}</h3>
        {description ? <div id={descriptionId} className="modal__desc">{description}</div> : null}
        {children}
        {actions ? <div className="modal__actions">{actions}</div> : null}
      </div>
    </div>,
    document.body,
  );
}
