import { cx } from '@/components/ui/primitives';

/** A small candlestick glyph. Inline so it takes the current text colour. */
export function ChartIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" className={cx('shrink-0', className)} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <path d="M4 2v3M4 11v3M4 5h0" />
      <rect x="2.5" y="5" width="3" height="6" rx="0.5" fill="currentColor" stroke="none" />
      <path d="M12 1.5v2M12 8.5v5" />
      <rect x="10.5" y="3.5" width="3" height="5" rx="0.5" />
      <path d="M8 4v1M8 12v2.5" />
      <rect x="6.5" y="5" width="3" height="7" rx="0.5" fill="currentColor" stroke="none" opacity="0.55" />
    </svg>
  );
}
