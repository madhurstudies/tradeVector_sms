import Link from 'next/link';
import { notFound } from 'next/navigation';

import { devToolsEnabled } from '@/lib/dev/guards';

/**
 * Dev tools chrome. No auth — you use this page to CHOOSE a user.
 *
 * `notFound()` here 404s every route under /dev outside development. It is a
 * real 404 (not a 200 with a not-found body) because nothing above this layout
 * streams: there is deliberately no loading.tsx under app/dev/.
 */
export default function DevLayout({ children }: { children: React.ReactNode }) {
  if (!devToolsEnabled()) notFound();

  return (
    <div className="min-h-dvh border-t-4 border-sell bg-bg">
      <header className="border-b border-line px-4 py-2.5">
        <div className="mx-auto flex max-w-[1200px] items-center gap-4">
          <span className="text-sm font-semibold tracking-tight">
            <span className="text-sell">DEV</span> TOOLS
          </span>
          <span className="text-[11px] text-muted">
            Only exists under <code className="rounded-sm bg-bg-inset px-1">next dev</code>.
            404 everywhere else.
          </span>
          <nav className="ml-auto flex items-center gap-3 text-xs">
            <Link href="/dashboard" className="text-muted hover:text-fg">
              Dashboard
            </Link>
            <Link href="/login" className="text-muted hover:text-fg">
              Login
            </Link>
            <a href="/dev/api" className="text-muted hover:text-fg">
              JSON
            </a>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-[1200px] px-4 py-5">{children}</main>
    </div>
  );
}
