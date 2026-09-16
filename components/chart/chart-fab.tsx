'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { ChartIcon } from './chart-icon';

/** Bottom-right shortcut to the Chart page, on every page but the chart itself. Sits above the mobile tab bar. */
export function ChartFab() {
  const pathname = usePathname();
  if (pathname.startsWith('/chart')) return null;
  return (
    <Link
      href="/chart"
      aria-label="Open the chart"
      title="Chart"
      className="fixed right-4 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-line bg-bg text-fg shadow-sm transition-[transform,background-color] hover:-translate-y-px hover:bg-bg-inset active:scale-95 bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:bottom-5"
      data-testid="chart-fab"
    >
      <ChartIcon className="h-5 w-5" />
    </Link>
  );
}
