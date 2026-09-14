/**
 * Base UI primitives. Kite-flavoured: tight, monochrome, no decoration.
 */

import { type ComponentProps, type ReactNode } from 'react';

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export { cx };

export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-xs font-medium text-muted">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} className="text-xs text-loss">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      {...props}
      className={cx(
        'h-10 w-full rounded-sm border border-line bg-bg px-3 text-sm text-fg',
        'placeholder:text-muted/70 disabled:opacity-50',
        'focus:border-buy focus:outline-none',
        className,
      )}
    />
  );
}

export function Button({
  className,
  variant = 'primary',
  ...props
}: ComponentProps<'button'> & { variant?: 'primary' | 'ghost' | 'danger' }) {
  const variants = {
    primary: 'bg-buy text-white hover:opacity-90',
    ghost: 'border border-line bg-transparent text-fg hover:bg-bg-inset',
    danger: 'bg-sell text-white hover:opacity-90',
  } as const;

  return (
    <button
      {...props}
      className={cx(
        'inline-flex h-10 items-center justify-center rounded-sm px-4 text-sm font-medium',
        'transition-opacity disabled:cursor-not-allowed disabled:opacity-60',
        variants[variant],
        className,
      )}
    />
  );
}

export function Card({
  title,
  action,
  children,
  className,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx('rounded-sm border border-line bg-bg-subtle', className)}>
      {title ? (
        <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">
            {title}
          </h2>
          {action}
        </header>
      ) : null}
      <div className="p-4">{children}</div>
    </section>
  );
}

/**
 * A headline number. `tone` controls P&L colouring — the only place green and
 * red are allowed (Charter §13).
 */
export function Stat({
  label,
  value,
  sub,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'neutral' | 'profit' | 'loss';
}) {
  const toneClass =
    tone === 'profit' ? 'text-profit' : tone === 'loss' ? 'text-loss' : 'text-fg';

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
      <span className={cx('tnum text-xl font-semibold', toneClass)}>{value}</span>
      {sub ? <span className="tnum text-xs text-muted">{sub}</span> : null}
    </div>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      <p className="text-sm font-medium text-fg">{title}</p>
      <p className="max-w-sm text-xs leading-relaxed text-muted">{body}</p>
      {action ? <div className="pt-2">{action}</div> : null}
    </div>
  );
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'open' | 'closed' | 'warn';
}) {
  const tones = {
    neutral: 'border-line text-muted',
    open: 'border-profit/40 text-profit',
    closed: 'border-line text-muted',
    warn: 'border-sell/50 text-sell',
  } as const;

  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-[11px] font-medium',
        tones[tone],
      )}
    >
      {children}
    </span>
  );
}
