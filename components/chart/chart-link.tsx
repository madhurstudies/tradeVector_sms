import Link from 'next/link';

import { cx } from '@/components/ui/primitives';
import { ChartIcon } from './chart-icon';

/** The chart-symbol button next to a scrip: watchlist rows, search hits, position rows. */
export function ChartLink({ instrumentId, symbol, className }: { instrumentId: number; symbol: string; className?: string }) {
  return (
    <Link
      href={`/chart?instrument=${instrumentId}`}
      aria-label={`Chart ${symbol}`}
      title={`Chart ${symbol}`}
      className={cx('inline-flex h-7 w-7 items-center justify-center rounded-sm border border-line text-muted transition-colors hover:border-fg hover:text-fg', className)}
    >
      <ChartIcon />
    </Link>
  );
}
