import type { Metadata } from "next";
import Link from "next/link";

import { placeOrderAction } from "@/app/(app)/trade/actions";
import { AutoRefresh } from "@/components/auto-refresh";
import { ChartPanel } from "@/components/chart/chart-panel";
import { SplitPane } from "@/components/chart/split-pane";
import { TradeLauncher } from "@/components/trade/trade-launcher";
import { Badge, Card, EmptyState, Stat } from "@/components/ui/primitives";
import { requireUser } from "@/lib/auth/session";
import { tradeLauncherProps } from "@/lib/chart/trade-props";
import { getAccountSummary, getRecentLedger } from "@/lib/db/queries/account";
import {
  getInstrumentById,
  searchInstruments,
} from "@/lib/db/queries/instruments";
import { listWatchlistItems } from "@/lib/db/queries/watchlist";
import { getMarketClock } from "@/lib/market";
import {
  formatPaise,
  formatSignedPaise,
  fromDb,
  type Paise,
} from "@/lib/money";
import { formatIST, istParts } from "@/lib/time";
import { headline } from "@/lib/trading/headline";
import {
  getOpenPositionsView,
  type OpenPositionsView,
} from "@/lib/trading/open-positions";

export const metadata: Metadata = { title: "Dashboard" };

// Every number here is user-scoped and session-dependent, so there is nothing
// worth caching between requests.
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requireUser();
  const [summary, ledger, marketClock, mis, cnc, watchlist] = await Promise.all(
    [
      getAccountSummary(user.id),
      getRecentLedger(user.id),
      getMarketClock(),
      getOpenPositionsView(user.id, "MIS"),
      getOpenPositionsView(user.id, "CNC"),
      listWatchlistItems(user.id),
    ],
  );

  const now = marketClock.now();
  const hasFunds = summary.cashPaise > 0;
  const hasTrades = summary.tradeCount > 0;
  const five = headline(summary);

  // The split-view chart shows the first watchlist scrip, or RELIANCE for an empty watchlist.
  const chartHit = watchlist[0]
    ? await getInstrumentById(watchlist[0].instrument.id)
    : ((await searchInstruments("RELIANCE", 5)).find(
        (h) => h.exchange === "NSE",
      ) ?? null);
  const chartProps = chartHit
    ? await tradeLauncherProps(user.id, chartHit)
    : null;

  const header = (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">
          {greeting(now)}, {user.displayName ?? "Trader"}
        </h1>
        <p className="tnum text-xs text-muted">{formatIST(now)}</p>
      </div>
      <Badge tone="neutral">Trading day {marketClock.tradingDayIST()}</Badge>
    </div>
  );

  const chart =
    chartHit && chartProps ? (
      <ChartPanel
        instrumentId={chartHit.id}
        symbol={chartHit.symbol}
        exchange={chartHit.exchange}
        companyName={chartHit.companyName}
        live={chartProps.live}
        variant="compact"
        trade={
          <TradeLauncher
            instrument={chartProps.instrument}
            quote={chartProps.quote}
            rates={chartProps.rates}
            cashPaise={chartProps.cashPaise}
            held={chartProps.held}
            dpAlreadyChargedToday={chartProps.dpAlreadyChargedToday}
            acceptsOrders={chartProps.acceptsOrders}
            sessionLabel={chartProps.sessionLabel}
            nextOpen={chartProps.nextOpen}
            now={chartProps.now}
            action={placeOrderAction}
          />
        }
      />
    ) : (
      <EmptyState
        title="Nothing to chart"
        body="Add a scrip to the watchlist first."
      />
    );

  return (
    <SplitPane
      header={header}
      rightLabel={chartHit?.symbol ?? "chart"}
      right={chart}
      left={
        <div className="flex flex-col gap-5">
          <AutoRefresh live={marketClock.isLive(now)} />
          {/* ── The five numbers (Sprint §4, Week 4 Thursday): one page, no charts ── */}
          <Card
            title="The five numbers"
            action={
              <span className="tnum text-[11px] text-muted">
                cash {formatPaise(summary.cashPaise)} · {summary.openPositions}{" "}
                MIS · {summary.openHoldings} CNC open
              </span>
            }
          >
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
              <Stat
                label="Total net P&L"
                value={formatSignedPaise(five.netPnlPaise)}
                tone={toneOf(five.netPnlPaise)}
                sub="closed positions, after every charge"
              />
              <Stat
                label="Total charges paid"
                value={formatPaise(five.chargesPaise)}
                sub="brokerage, taxes, fees, DP"
              />
              <Stat
                label="Charges as % of gross"
                value={
                  five.chargesPctOfGross === null
                    ? "—"
                    : `${five.chargesPctOfGross.toFixed(1)}%`
                }
                tone={
                  five.chargesPctOfGross !== null &&
                  five.chargesPctOfGross >= 100
                    ? "loss"
                    : "neutral"
                }
                sub={five.chargesCaption}
              />
              <Stat
                label="Win rate"
                value={
                  five.winRatePct === null
                    ? "—"
                    : `${five.winRatePct.toFixed(0)}%`
                }
                sub={five.winCaption}
              />
              <Stat
                label="Trades"
                value={String(five.tradeCount)}
                sub="fills, buys and sells"
              />
            </div>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card
              title="Positions"
              action={
                <Link
                  href="/positions"
                  className="text-[11px] text-buy hover:underline"
                >
                  All
                </Link>
              }
            >
              {mis.rows.length === 0 ? (
                <EmptyState
                  title="No open positions"
                  body="Intraday (MIS) positions you open will appear here with live unrealised P&L."
                />
              ) : (
                <PositionList view={mis} />
              )}
            </Card>

            <Card
              title="Holdings"
              action={
                <Link
                  href="/holdings"
                  className="text-[11px] text-buy hover:underline"
                >
                  All
                </Link>
              }
            >
              {cnc.rows.length === 0 ? (
                <EmptyState
                  title="No holdings"
                  body="Delivery (CNC) positions you open will appear here."
                />
              ) : (
                <PositionList view={cnc} />
              )}
            </Card>
          </div>

          <Card
            title="Ledger"
            action={
              <Link
                href="/funds"
                className="text-[11px] text-buy hover:underline"
              >
                All entries
              </Link>
            }
          >
            {ledger.length === 0 ? (
              <EmptyState
                title={
                  hasFunds
                    ? "No ledger entries yet"
                    : "Add virtual funds to begin"
                }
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
                      <th className="px-4 py-2 text-right font-medium">
                        Amount
                      </th>
                      <th className="px-4 py-2 text-right font-medium">
                        Balance
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.map((entry) => {
                      const amount = fromDb(entry.amountPaise);
                      return (
                        <tr
                          key={entry.id}
                          className="border-b border-line/60 last:border-0"
                        >
                          <td className="tnum px-4 py-2 text-xs text-muted whitespace-nowrap">
                            {formatIST(entry.createdAt, { seconds: false })}
                          </td>
                          <td className="px-4 py-2 text-xs">
                            {entry.entryType}
                          </td>
                          <td className="px-4 py-2 text-xs text-muted">
                            {entry.description ?? "—"}
                          </td>
                          <td
                            className={`tnum px-4 py-2 text-right ${
                              amount < 0 ? "text-loss" : "text-profit"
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
                  <span className="text-fg">1.</span> Add virtual funds on the
                  Funds page.
                </li>
                <li>
                  <span className="text-fg">2.</span> Search an instrument and
                  add it to a watchlist.
                </li>
                <li>
                  <span className="text-fg">3.</span> Place your first order —
                  you will be asked for a thesis before it goes through.
                </li>
              </ol>
            </Card>
          ) : null}
        </div>
      }
    />
  );
}

/** The first few rows, gross and net side by side; the full table is one click away. */
function PositionList({ view }: { view: OpenPositionsView }) {
  const shown = view.rows.slice(0, 5);
  return (
    <ul className="-my-1 divide-y divide-line text-xs">
      {shown.map(({ position, instrument, mark }) => (
        <li
          key={position.id}
          className="flex items-center justify-between gap-3 py-1.5"
        >
          <span>
            <span className="font-medium text-fg">{instrument.symbol}</span>
            <span className="tnum text-muted">
              {" "}
              · {position.quantity} @{" "}
              {formatPaise(fromDb(position.avgEntryPaise))}
            </span>
          </span>
          {mark ? (
            <span className="tnum text-right">
              <span className={toneClass(mark.unrealisedGrossPaise)}>
                {formatSignedPaise(mark.unrealisedGrossPaise)}
              </span>
              <span className="text-muted">
                {" "}
                · net {formatSignedPaise(mark.netIfClosedNowPaise)}
              </span>
            </span>
          ) : (
            <span className="text-muted">no quote</span>
          )}
        </li>
      ))}
      {view.rows.length > shown.length ? (
        <li className="py-1.5 text-muted">
          +{view.rows.length - shown.length} more
        </li>
      ) : null}
      {shown.length > 1 ? (
        <li className="flex items-center justify-between gap-3 py-1.5 font-medium">
          <span className="text-muted">Total</span>
          <span className="tnum">
            <span className={toneClass(view.totals.unrealisedGrossPaise)}>
              {formatSignedPaise(view.totals.unrealisedGrossPaise)}
            </span>
            <span className="text-muted">
              {" "}
              · net {formatSignedPaise(view.totals.netIfClosedNowPaise)}
            </span>
          </span>
        </li>
      ) : null}
    </ul>
  );
}

function toneClass(p: Paise): string {
  return p > 0 ? "text-profit" : p < 0 ? "text-loss" : "text-muted";
}

function toneOf(p: Paise): "neutral" | "profit" | "loss" {
  if (p > 0) return "profit";
  if (p < 0) return "loss";
  return "neutral";
}

function greeting(now: Date): string {
  const { hour } = istParts(now);
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}
