import type { Metadata } from 'next';
import Link from 'next/link';

import { Badge, Card, EmptyState, Stat } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';
import { getAccountSummary, getRecentLedger } from '@/lib/db/queries/account';
import { getMarketClock } from '@/lib/market';
import { ZERO, formatPaise, formatSignedPaise, fromDb, type Paise } from '@/lib/money';
import { formatIST, istParts } from '@/lib/time';

export const metadata: Metadata = { title: 'Dashboard' };

// Every number here is user-scoped and session-dependent, so there is nothing
// worth caching between requests.
export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const user = await requireUser();
  const [summary, ledger, marketClock] = await Promise.all([
    getAccountSummary(user.id),
    getRecentLedger(user.id),
    getMarketClock(),
  ]);

  const now = marketClock.now();
  const hasFunds = summary.cashPaise > 0;
  const hasTrades = summary.tradeCount > 0;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">
            {greeting(now)}, {user.displayName ?? 'Trader'}
          </h1>
          <p className="tnum text-xs text-muted">{formatIST(now)}</p>
        </div>
        <Badge tone="neutral">Trading day {marketClock.tradingDayIST()}</Badge>
      </div>

      {/* ── Headline numbers (Sprint §4, Week 4 Thursday: five numbers, no charts) ── */}
      <Card title="Account">
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
          <Stat label="Available cash" value={formatPaise(summary.cashPaise)} />
          <Stat
            label="Net realised P&L"
            value={formatSignedPaise(summary.realisedPnlPaise)}
            tone={toneOf(summary.realisedPnlPaise)}
            sub="after all charges"
          />
          <Stat
            label="Charges paid"
            value={formatPaise(summary.totalChargesPaise)}
            sub={chargeShare(summary.realisedPnlPaise, summary.totalChargesPaise, hasTrades)}
          />
          <Stat label="Open positions" value={String(summary.openPositions)} sub="MIS" />
          <Stat label="Holdings" value={String(summary.openHoldings)} sub="CNC" />
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Positions">
          {summary.openPositions === 0 ? (
            <EmptyState
              title="No open positions"
              body="Intraday (MIS) positions you open will appear here with live unrealised P&L."
            />
          ) : null}
        </Card>

        <Card title="Holdings">
          {summary.openHoldings === 0 ? (
            <EmptyState
              title="No holdings"
              body="Delivery (CNC) positions you open will appear here."
            />
          ) : null}
        </Card>
      </div>

      <Card
        title="Ledger"
        action={
          <Link href="/funds" className="text-[11px] text-buy hover:underline">
            All entries
          </Link>
        }
      >
        {ledger.length === 0 ? (
          <EmptyState
            title={hasFunds ? 'No ledger entries yet' : 'Add virtual funds to begin'}
            body="Every deposit, trade debit and charge is recorded here as an append-only entry. Nothing is ever edited — corrections are new reversal rows."
          />
        ) : (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-[11px] text-muted uppercase">
                  <th className="px-4 py-2 font-medium">When</th>
                  <th className="px-4 py-2 font-medium">Type</th>
                  <th className="px-4 py-2 font-medium">Description</th>
                  <th className="px-4 py-2 text-right font-medium">Amount</th>
                  <th className="px-4 py-2 text-right font-medium">Balance</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((entry) => {
                  const amount = fromDb(entry.amountPaise);
                  return (
                    <tr key={entry.id} className="border-b border-line/60 last:border-0">
                      <td className="tnum px-4 py-2 text-xs text-muted whitespace-nowrap">
                        {formatIST(entry.createdAt, { seconds: false })}
                      </td>
                      <td className="px-4 py-2 text-xs">{entry.entryType}</td>
                      <td className="px-4 py-2 text-xs text-muted">{entry.description ?? '—'}</td>
                      <td
                        className={`tnum px-4 py-2 text-right ${
                          amount < 0 ? 'text-loss' : 'text-profit'
                        }`}
                      >
                        {formatSignedPaise(amount)}
                      </td>
                      <td className="tnum px-4 py-2 text-right text-muted">
                        {formatPaise(fromDb(entry.balanceAfter))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {!hasTrades ? (
        <Card title="Next">
          <ol className="flex flex-col gap-2 text-xs text-muted">
            <li>
              <span className="text-fg">1.</span> Add virtual funds on the Funds page.
            </li>
            <li>
              <span className="text-fg">2.</span> Search an instrument and add it to a watchlist.
            </li>
            <li>
              <span className="text-fg">3.</span> Place your first order — you will be asked for a
              thesis before it goes through.
            </li>
          </ol>
          <p className="mt-3 border-t border-line pt-3 text-[11px] text-muted">
            Trading is not wired up yet. This build covers accounts, sessions and the dashboard
            shell.
          </p>
        </Card>
      ) : null}
    </div>
  );
}

function toneOf(p: Paise): 'neutral' | 'profit' | 'loss' {
  if (p > 0) return 'profit';
  if (p < 0) return 'loss';
  return 'neutral';
}

/**
 * Charges as a share of gross P&L — the number this whole project exists to
 * surface. Undefined until there is a gross figure to divide into.
 */
function chargeShare(netPnl: Paise, charges: Paise, hasTrades: boolean): string {
  if (charges === ZERO) return hasTrades ? 'on closed positions; open ones count when they close' : 'no trades yet';
  const gross = netPnl + charges;
  if (gross <= 0) return 'gross P&L not positive';
  return `${((charges / gross) * 100).toFixed(1)}% of gross P&L`;
}

function greeting(now: Date): string {
  const { hour } = istParts(now);
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}
