import { useEffect, type ReactNode } from 'react';

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="page-header__actions">{actions}</div> : null}
    </header>
  );
}

export function Panel({
  title,
  extra,
  children,
  className,
}: {
  title?: string;
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel${className ? ` ${className}` : ''}`}>
      {title || extra ? (
        <div className="panel__head">
          {title ? <h2>{title}</h2> : <span />}
          {extra}
        </div>
      ) : null}
      {children}
    </section>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  children,
  variant = 'secondary',
  type = 'button',
  disabled,
  loading,
  onClick,
  title,
}: {
  children: ReactNode;
  variant?: ButtonVariant;
  type?: 'button' | 'submit';
  disabled?: boolean;
  loading?: boolean;
  onClick?: () => void;
  title?: string;
}) {
  return (
    <button
      type={type}
      className={`btn btn--${variant}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      onClick={onClick}
      title={title}
    >
      {loading ? '处理中…' : children}
    </button>
  );
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      {children}
      {hint ? <span className="field__hint">{hint}</span> : null}
    </label>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`input${props.className ? ` ${props.className}` : ''}`} />;
}

export function Select({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  ariaLabel: string;
}) {
  return (
    <select
      className="input"
      value={value}
      aria-label={ariaLabel}
      onChange={event => onChange(event.target.value)}
    >
      {options.map(option => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export function FilterBar({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <form
      className="filter-bar"
      onSubmit={event => {
        event.preventDefault();
        event.currentTarget.querySelector<HTMLButtonElement>('.filter-bar__actions .btn--primary')?.click();
      }}
    >
      <div className="filter-bar__fields">{children}</div>
      {actions ? <div className="filter-bar__actions">{actions}</div> : null}
    </form>
  );
}

export type Tone = 'ok' | 'warn' | 'danger' | 'muted' | 'brand';

export function Badge({ tone = 'muted', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge badge--${tone}`}>{children}</span>;
}

export interface Column<T> {
  key: string;
  title: string;
  width?: string;
  align?: 'left' | 'right';
  render: (row: T) => ReactNode;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty = '暂无记录',
  loading,
  onRowClick,
}: {
  columns: Array<Column<T>>;
  rows: T[];
  rowKey: (row: T) => string;
  empty?: string;
  loading?: boolean;
  onRowClick?: (row: T) => void;
}) {
  if (loading) return <Loading label="加载中" />;
  if (rows.length === 0) return <EmptyState title={empty} description="调整筛选条件后重试。" />;
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            {columns.map(column => (
              <th
                key={column.key}
                style={column.width ? { width: column.width } : undefined}
                className={column.align === 'right' ? 'is-right' : undefined}
              >
                {column.title}
              </th>
            ))}
            {onRowClick && <th>操作</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={onRowClick ? 'is-clickable' : undefined}
            >
              {columns.map(column => (
                <td key={column.key} className={column.align === 'right' ? 'is-right' : undefined}>
                  {column.render(row)}
                </td>
              ))}
              {onRowClick && <td><button type="button" className="trace" onClick={e => {
                e.stopPropagation();
                onRowClick(row);
              }}>查看详情</button></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pagination">
      <span>
        共 {total} 条 · 第 {page} / {pages} 页
      </span>
      <div className="pagination__actions">
        <Button disabled={page <= 1} onClick={() => onChange(page - 1)}>
          上一页
        </Button>
        <Button disabled={page >= pages} onClick={() => onChange(page + 1)}>
          下一页
        </Button>
      </div>
    </div>
  );
}

export function Drawer({
  title,
  open,
  onClose,
  children,
  footer,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="drawer-backdrop" onClick={onClose} role="presentation">
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={event => event.stopPropagation()}
      >
        <header className="drawer__head">
          <h2>{title}</h2>
          <Button variant="ghost" onClick={onClose}>
            关闭
          </Button>
        </header>
        <div className="drawer__body">{children}</div>
        {footer ? <footer className="drawer__foot">{footer}</footer> : null}
      </aside>
    </div>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="state state--loading" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({ title, description }: { title: string; description?: string }) {
  return (
    <div className="state state--empty">
      <strong>{title}</strong>
      {description ? <p>{description}</p> : null}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state state--error" role="alert">
      <strong>加载失败</strong>
      <p>{message}</p>
      {onRetry ? <Button onClick={onRetry}>重试</Button> : null}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  onClick,
}: {
  label: string;
  value: string;
  hint?: string;
  onClick?: () => void;
}) {
  return (
    <button type="button" className="stat-card" onClick={onClick} disabled={!onClick}>
      <span className="stat-card__label">{label}</span>
      <strong>{value}</strong>
      {hint ? <span className="stat-card__hint">{hint}</span> : null}
    </button>
  );
}

export function SectionNote({ children }: { children: ReactNode }) {
  return <p className="section-note">{children}</p>;
}

interface ChartPoint {
  label: string;
  value: number | null;
}

/** 轻量 SVG 折线图：不引入图表依赖，空数据时显示占位。 */
export function LineChart({
  points,
  height = 200,
  unit = '',
  title,
}: {
  points: ChartPoint[];
  height?: number;
  unit?: string;
  title: string;
}) {
  const width = 720;
  const padding = { top: 16, right: 16, bottom: 28, left: 48 };
  const usableWidth = width - padding.left - padding.right;
  const usableHeight = height - padding.top - padding.bottom;
  const values = points.map(point => point.value).filter((value): value is number => value !== null);
  const max = values.length > 0 ? Math.max(...values) : 0;
  const min = 0;
  const scaleY = (value: number) =>
    padding.top + usableHeight - ((value - min) / (max - min || 1)) * usableHeight;
  const scaleX = (index: number) =>
    padding.left + (points.length <= 1 ? usableWidth / 2 : (index / (points.length - 1)) * usableWidth);
  const path = points
    .map((point, index) =>
      point.value === null ? null : `${scaleX(index)},${scaleY(point.value)}`
    )
    .filter((item): item is string => item !== null)
    .join(' ');
  const labels = points.length <= 8 ? points : points.filter((_, index) => index % Math.ceil(points.length / 8) === 0);
  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      {values.length === 0 ? (
        <EmptyState title="暂无数据" description="所选时间范围内没有可统计的记录。" />
      ) : (
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
          <line x1={padding.left} y1={padding.top} x2={padding.left} y2={padding.top + usableHeight} className="chart__axis" />
          <line
            x1={padding.left}
            y1={padding.top + usableHeight}
            x2={padding.left + usableWidth}
            y2={padding.top + usableHeight}
            className="chart__axis"
          />
          <text x={8} y={padding.top + 4} className="chart__label">
            {Math.round(max)}
            {unit}
          </text>
          <text x={8} y={padding.top + usableHeight} className="chart__label">
            0
          </text>
          <polyline points={path} className="chart__line" />
          {points.map((point, index) =>
            point.value === null ? null : (
              <circle key={`${point.label}-${index}`} cx={scaleX(index)} cy={scaleY(point.value)} r={3} className="chart__dot">
                <title>{`${point.label}：${point.value}${unit}`}</title>
              </circle>
            )
          )}
          {labels.map(point => {
            const index = points.indexOf(point);
            return (
              <text
                key={point.label}
                x={scaleX(index)}
                y={height - 8}
                textAnchor="middle"
                className="chart__label"
              >
                {point.label.slice(5)}
              </text>
            );
          })}
        </svg>
      )}
    </figure>
  );
}

/** 轻量 SVG 柱状图，用于分布类指标。 */
export function BarChart({
  items,
  title,
  unit = '',
}: {
  items: Array<{ label: string; value: number }>;
  title: string;
  unit?: string;
}) {
  const max = items.reduce((current, item) => Math.max(current, item.value), 0);
  if (items.length === 0 || max === 0) {
    return (
      <figure className="chart">
        <figcaption>{title}</figcaption>
        <EmptyState title="暂无数据" />
      </figure>
    );
  }
  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      <div className="bar-chart">
        {items.map(item => (
          <div className="bar-chart__row" key={item.label}>
            <span className="bar-chart__label">{item.label}</span>
            <span className="bar-chart__track">
              <span className="bar-chart__fill" style={{ width: `${(item.value / max) * 100}%` }} />
            </span>
            <span className="bar-chart__value">
              {item.value}
              {unit}
            </span>
          </div>
        ))}
      </div>
    </figure>
  );
}

export function ForbiddenState({ message }: { message?: string }) {
  return (
    <div className="state state--error" role="alert">
      <strong>没有访问权限</strong>
      <p>{message ?? '当前管理员角色无权访问该页面。'}</p>
    </div>
  );
}
