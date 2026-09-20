import Link from 'next/link';

import { ChartFab } from '@/components/chart/chart-fab';
import { CheckOnLoad } from '@/components/check-on-load';
import { DevBanner } from '@/components/dev-banner';
import { Disclaimer } from '@/components/disclaimer';
import { MarketStatus } from '@/components/market-status';
import { DesktopNav, MobileNav } from '@/components/nav';
import { SessionMenu } from '@/components/session-menu';
import { ThemeToggle } from '@/components/theme-toggle';
import { TradeWindowHost } from '@/components/trade/trade-window-host';
import { requireUser } from '@/lib/auth/session';
import { getMarketClock } from '@/lib/market';
import { formatISTTime } from '@/lib/time';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const marketClock = await getMarketClock();
  const now = marketClock.now();

  return (
    <div className="flex min-h-dvh flex-col">
      <DevBanner />
      <CheckOnLoad live={marketClock.isLive(now)} />

      <header className="sticky top-0 z-10 border-b border-line bg-bg">
        <div className="mx-auto flex max-w-[1400px] items-center gap-3 px-4 py-2.5 md:gap-4">
          <Link href="/dashboard" className="whitespace-nowrap text-sm font-semibold tracking-tight">
            Trade<span className="text-buy">Vector</span>
          </Link>

          <DesktopNav />

          <div className="ml-auto flex items-center gap-2 md:gap-3">
            <MarketStatus
              session={marketClock.session(now)}
              timeIST={formatISTTime(now, { seconds: false })}
            />
            {/* Under md the toggle lives on the Settings page; the header has no room for three controls. */}
            <div className="hidden md:block">
              <ThemeToggle />
            </div>
            <SessionMenu name={user.displayName ?? 'Trader'} email={user.email} />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-5 pb-20 md:pb-5">
        <TradeWindowHost>{children}</TradeWindowHost>
      </main>

      {/* Above the mobile tab bar, so it is never covered. */}
      <Disclaimer className="mb-16 md:mb-0" />

      <ChartFab />

      <MobileNav />
    </div>
  );
}
