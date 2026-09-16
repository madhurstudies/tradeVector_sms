import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Offline' };

/** Served by the service worker when a navigation fails. Static, no data. */
export default function OfflinePage() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-4 text-center">
      <p className="text-sm font-medium">You&apos;re offline.</p>
      <p className="max-w-sm text-xs leading-relaxed text-muted">
        Prices, orders and the ledger need a connection, and nothing here is cached — a stale price is worse than none. Your record is safe on the server; reconnect and try again.
      </p>
      <Link href="/dashboard" className="rounded-sm border border-line px-3 py-1.5 text-xs hover:bg-bg-inset">
        Try again
      </Link>
    </div>
  );
}
