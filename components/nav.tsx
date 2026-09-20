'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cx } from '@/components/ui/primitives';

/** Charter §13 screen inventory. Routes not built yet are marked `soon`. */
export const NAV_ITEMS = [
  { href: '/dashboard', label: 'Dashboard', short: 'Home', soon: false },
  { href: '/watchlist', label: 'Watchlist', short: 'Watch', soon: false },
  { href: '/chart', label: 'Chart', short: 'Chart', soon: false },
  { href: '/orders', label: 'Orders', short: 'Orders', soon: false },
  { href: '/positions', label: 'Positions', short: 'Pos', soon: false },
  { href: '/holdings', label: 'Holdings', short: 'Hold', soon: false },
  { href: '/funds', label: 'Funds', short: 'Funds', soon: false },
  { href: '/export', label: 'Export', short: 'Export', soon: false },
  { href: '/analytics', label: 'Analytics', short: 'Stats', soon: false },
] as const;

export function DesktopNav() {
  const pathname = usePathname();

  return (
    <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
      {NAV_ITEMS.map((item) => {
        const active = pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={cx(
              'rounded-sm px-3 py-1.5 text-sm transition-colors',
              active ? 'bg-bg-inset font-medium text-fg' : 'text-muted hover:text-fg',
            )}
          >
            {item.label}
            {item.soon ? <span className="ml-1.5 text-[10px] text-muted">·</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** Bottom tab bar under md (Charter §14 responsive spec). */
export function MobileNav() {
  const pathname = usePathname();

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-9 border-t border-line bg-bg md:hidden"
      aria-label="Primary"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {NAV_ITEMS.map((item) => {
        const active = pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={cx(
              'flex flex-col items-center justify-center py-2 text-[11px]',
              active ? 'font-medium text-fg' : 'text-muted',
            )}
          >
            {item.short}
          </Link>
        );
      })}
    </nav>
  );
}
