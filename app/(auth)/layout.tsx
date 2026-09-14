import Link from 'next/link';

import { DevBanner } from '@/components/dev-banner';
import { ThemeToggle } from '@/components/theme-toggle';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <DevBanner />
      <header className="flex items-center justify-between border-b border-line px-4 py-3">
        <Link href="/" className="text-sm font-semibold tracking-tight">
          Trade<span className="text-buy">Vector</span>
        </Link>
        <ThemeToggle />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-8">
        <div className="w-full max-w-sm">{children}</div>
      </main>

      <footer className="border-t border-line px-4 py-3 text-center text-[11px] text-muted">
        Paper trading only. No real money, no real orders.
      </footer>
    </div>
  );
}
