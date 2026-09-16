'use client';

import Link from 'next/link';

/**
 * Inside the app shell: the header and nav stay, only the page body reports.
 * A failed request cannot have changed the record — every write is one
 * transaction — so "try again" is always safe.
 */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-sm border border-line px-4 py-12 text-center">
      <p className="text-sm font-medium">This page hit an error.</p>
      <p className="max-w-md text-xs leading-relaxed text-muted">
        Nothing was written — every order, fill and ledger row lands in one transaction or not at all. Try again; if it keeps happening, the message below is what to report.
      </p>
      <code className="max-w-full overflow-x-auto rounded-sm bg-bg-inset px-2 py-1 text-[11px] text-muted">{error.message || 'Unknown error'}{error.digest ? ` · ${error.digest}` : ''}</code>
      <div className="flex gap-2">
        <button type="button" onClick={reset} className="rounded-sm border border-line px-3 py-1.5 text-xs hover:bg-bg-inset">Try again</button>
        <Link href="/dashboard" className="rounded-sm border border-line px-3 py-1.5 text-xs hover:bg-bg-inset">Dashboard</Link>
      </div>
    </div>
  );
}
