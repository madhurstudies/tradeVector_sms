import type { Metadata } from 'next';
import Link from 'next/link';

import { AutoRefresh } from '@/components/auto-refresh';
import { QueuedOrders } from '@/components/orders/queued-orders';
import { Badge, Button, Card, EmptyState, Input } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';
import { listOrders, type OrderRow } from '@/lib/db/queries/orders';
import { getMarketClock } from '@/lib/market';
import { listQueuedOrders } from '@/lib/trading/queue-order';
import { ZERO, add, formatPaise, formatSignedPaise, fromDb, ratioBps, sub, type Paise } from '@/lib/money';
import { formatIST } from '@/lib/time';
import { hasFilters, parseHistoryFilters, type HistoryFilters } from '@/lib/trading/history-filters';

export const metadata: Metadata = { title: 'Orders & trades' };

const LIMIT = 200;

function StatusBadge({ status }: { status: string }) {
  const tone = status === 'FILLED' ? 'open' : status === 'REJECTED' ? 'warn' : 'neutral';
  return <Badge tone={tone}>{status}</Badge>;
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const filters = parseHistoryFilters(await searchParams);
  const [rows, queued, marketClock] = await Promise.all([listOrders(user.id, filters, LIMIT), listQueuedOrders(user.id, { status: 'all', limit: 30 }), getMarketClock()]);
  const now = marketClock.now();
  const filled = rows.filter((r) => r.trade && r.charges);
  const totalCharges = filled.reduce<Paise>((n, r) => add(n, fromDb(r.charges!.totalPaise)), ZERO);
  const totalTurnover = filled.reduce<Paise>((n, r) => add(n, fromDb(r.trade!.turnoverPaise)), ZERO);

  return (
    <div className="flex flex-col gap-4">
      <AutoRefresh live={marketClock.isLive(now)} />
      <QueuedOrders rows={queued} acceptsOrders={marketClock.acceptsOrders(now)} tradingDay={marketClock.tradingDayIST()} />

      <Card title="Filter">
        <Filters filters={filters} />
      </Card>

      <Card
        title={`Orders & trades · ${rows.length}${rows.length === LIMIT ? '+' : ''}`}
        action={
          filled.length > 0 ? (
            <span className="tnum text-[11px] text-muted">
              {filled.length} fill{filled.length === 1 ? '' : 's'} · turnover {formatPaise(totalTurnover)} · charges {formatPaise(totalCharges)}
              {totalTurnover > 0 ? ` (${(ratioBps(totalCharges, totalTurnover) / 100).toFixed(3)}%)` : ''}
            </span>
          ) : null
        }
      >
        {rows.length === 0 ? (
          hasFilters(filters) ? (
            <EmptyState title="Nothing matches" body="No orders in this window. Clear the filter to see the whole record." action={<Link href="/orders" className="text-xs text-buy underline">Clear filter</Link>} />
          ) : (
            <EmptyState title="No orders yet" body="Use B or S on a watchlist row. Every attempt is kept — including the ones the account could not afford." action={<Link href="/watchlist" className="text-xs text-buy underline">Go to watchlist</Link>} />
          )
        ) : (
          <div className="-mx-4 -my-4 overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-[11px] text-muted uppercase">
                  <th className="px-4 py-2 font-medium">Placed (IST)</th>
                  <th className="px-4 py-2 font-medium">Instrument</th>
                  <th className="px-4 py-2 font-medium">Order</th>
                  <th className="px-4 py-2 text-right font-medium">Qty</th>
                  <th className="px-4 py-2 text-right font-medium">Fill</th>
                  <th className="px-4 py-2 text-right font-medium">Value</th>
                  <th className="px-4 py-2 text-right font-medium">Charges</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                </tr>
              </thead>
              {rows.map((row) => (
                <OrderRows key={row.order.id} row={row} />
              ))}
            </table>
          </div>
        )}
        <p className="mt-4 border-t border-line pt-3 text-[11px] text-muted">
          Newest first, up to {LIMIT} rows. Open a row for the full charge breakdown as it was snapshotted at the fill, and the journal you wrote at the time. Download everything from <Link href="/export" className="underline">Export</Link>.
        </p>
      </Card>
    </div>
  );
}

function Filters({ filters }: { filters: HistoryFilters }) {
  const select = 'h-9 rounded-sm border border-line bg-bg px-2 text-sm text-fg';
  return (
    <form method="get" className="grid grid-cols-2 gap-3 md:grid-cols-7" role="search">
      <label className="flex flex-col gap-1 text-xs text-muted">
        From (IST)
        <Input type="date" name="from" defaultValue={filters.from ?? ''} className="h-9" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted">
        To (IST)
        <Input type="date" name="to" defaultValue={filters.to ?? ''} className="h-9" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted">
        Symbol
        <Input name="symbol" defaultValue={filters.symbol ?? ''} placeholder="RELIANCE" autoComplete="off" spellCheck={false} className="h-9 uppercase" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted">
        Product
        <select name="product" defaultValue={filters.product ?? ''} className={select}>
          <option value="">All</option>
          <option value="CNC">CNC</option>
          <option value="MIS">MIS</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted">
        Side
        <select name="side" defaultValue={filters.side ?? ''} className={select}>
          <option value="">All</option>
          <option value="BUY">BUY</option>
          <option value="SELL">SELL</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted">
        Status
        <select name="status" defaultValue={filters.status ?? ''} className={select}>
          <option value="">All</option>
          <option value="FILLED">FILLED</option>
          <option value="REJECTED">REJECTED</option>
        </select>
      </label>
      <div className="flex items-end gap-2">
        <Button type="submit" variant="ghost" className="h-9 flex-1 px-3 text-xs">Apply</Button>
        {hasFilters(filters) ? (
          <Link href="/orders" className="inline-flex h-9 items-center rounded-sm border border-line px-3 text-xs text-muted hover:text-fg">Clear</Link>
        ) : null}
      </div>
    </form>
  );
}

/** How the fill price was decided — the honest word for each `fill_method`. */
function fillMethodLabel(fillMethod: string, orderType: string): string {
  if (fillMethod === 'amo_open') return 'queued after hours, filled at the open';
  if (fillMethod === 'candle_reconstruct') {
    if (orderType === 'SL_M') return 'stop loss hit — decided on the bar, filled like a market order';
    if (orderType === 'LIMIT') return 'decided on the bar, filled at the limit with no slippage';
    return 'decided on the bar (auto square-off at 15:20)';
  }
  return 'filled at the delayed LTP';
}

function Line({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className={muted ? 'text-muted' : ''}>{label}</span>
      <span className="tnum">{value}</span>
    </div>
  );
}

/** The visible row, then a hidden row that opens to the snapshot. Each order is its own tbody so the pair stays together. */
function OrderRows({ row }: { row: OrderRow }) {
  const { order, instrument, trade, charges, journal } = row;
  const slip = trade?.referenceLtpPaise !== null && trade?.referenceLtpPaise !== undefined ? sub(fromDb(trade.fillPricePaise), fromDb(trade.referenceLtpPaise)) : null;
  return (
    <tbody className="border-b border-line last:border-0">
      <tr className="align-top">
        <td className="tnum whitespace-nowrap px-4 py-2 text-xs text-muted">{formatIST(order.placedAt, { seconds: false })}</td>
        <td className="px-4 py-2">
          <div className="flex items-center gap-2">
            <span className="font-medium">{instrument.symbol}</span>
            <Badge tone={instrument.exchange === 'NSE' ? 'neutral' : 'closed'}>{instrument.exchange}</Badge>
          </div>
          {order.rejectionReason ? <p className="mt-0.5 max-w-[22rem] text-[11px] text-loss">{order.rejectionReason}</p> : null}
        </td>
        <td className="whitespace-nowrap px-4 py-2 text-xs">
          <span className={order.side === 'BUY' ? 'text-buy' : 'text-sell'}>{order.side}</span> · {order.product} · {order.orderType}
          {order.limitPricePaise !== null ? <div className="tnum text-[10px] text-muted">at {formatPaise(fromDb(order.limitPricePaise))}</div> : null}
          {order.triggerPricePaise !== null ? <div className="tnum text-[10px] text-muted">trigger {formatPaise(fromDb(order.triggerPricePaise))}</div> : null}
        </td>
        <td className="tnum px-4 py-2 text-right">{order.quantity}</td>
        <td className="tnum px-4 py-2 text-right">{trade ? formatPaise(fromDb(trade.fillPricePaise)) : '—'}</td>
        <td className="tnum px-4 py-2 text-right">{trade ? formatPaise(fromDb(trade.turnoverPaise)) : '—'}</td>
        <td className="tnum px-4 py-2 text-right">{charges ? formatPaise(fromDb(charges.totalPaise)) : '—'}</td>
        <td className="px-4 py-2"><StatusBadge status={order.status} /></td>
      </tr>
      <tr>
        <td colSpan={8} className="px-4 pb-2 pt-0">
          <details className="group text-xs">
            <summary className="inline-flex cursor-pointer select-none items-center gap-1 text-[11px] text-muted hover:text-fg">
              <span className="transition-transform group-open:rotate-90">▸</span>
              {charges ? 'Charge breakdown & journal' : 'Journal'}
            </summary>
            <div className="mt-2 grid gap-4 rounded-sm border border-line bg-bg p-3 md:grid-cols-2">
              {trade && charges ? (
                <div className="flex flex-col gap-1">
                  <p className="mb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">Charges at the fill · profile v{charges.profileVersion}</p>
                  <Line label={trade.fillMethod === 'candle_reconstruct' ? 'Reference price (from the bar)' : 'Reference LTP'} value={trade.referenceLtpPaise === null ? '—' : formatPaise(fromDb(trade.referenceLtpPaise))} muted />
                  <Line label={`Fill price${slip !== null ? ` (${formatSignedPaise(slip)} slip + tick)` : ''}`} value={formatPaise(fromDb(trade.fillPricePaise))} />
                  <Line label="Slippage cost" value={formatPaise(fromDb(charges.slippageCostPaise))} muted />
                  <Line label="Brokerage" value={formatPaise(fromDb(charges.brokeragePaise))} />
                  <Line label="STT" value={formatPaise(fromDb(charges.sttPaise))} />
                  <Line label={instrument.exchange === 'NSE' ? 'Exchange txn + IPFT' : 'Exchange txn'} value={formatPaise(fromDb(charges.exchangeTxnPaise))} />
                  <Line label="SEBI fee" value={formatPaise(fromDb(charges.sebiFeePaise))} />
                  <Line label="Stamp duty" value={formatPaise(fromDb(charges.stampDutyPaise))} />
                  <Line label="GST (18%)" value={formatPaise(fromDb(charges.gstPaise))} />
                  <Line label="DP charge" value={formatPaise(fromDb(charges.dpChargePaise))} />
                  {fromDb(charges.squareoffPenaltyPaise) > 0 ? <Line label="Auto square-off penalty (₹50 + GST)" value={formatPaise(fromDb(charges.squareoffPenaltyPaise))} /> : null}
                  <div className="mt-1 border-t border-line pt-1 font-medium">
                    <Line label="Total charges" value={formatPaise(fromDb(charges.totalPaise))} />
                    <Line label={order.side === 'BUY' ? 'Total debit' : 'Net credit'} value={formatPaise(order.side === 'BUY' ? add(fromDb(trade.turnoverPaise), fromDb(charges.totalPaise)) : sub(fromDb(trade.turnoverPaise), fromDb(charges.totalPaise)))} />
                  </div>
                  <p className="mt-1 text-[11px] text-muted">
                    {trade.fillMethod === 'candle_reconstruct' ? 'Bar' : 'Quote'} {trade.quoteTime ? formatIST(trade.quoteTime) : '—'} · executed {formatIST(trade.executedAt)} · {fillMethodLabel(trade.fillMethod, order.orderType)}
                  </p>
                </div>
              ) : (
                <div className="text-muted">No fill — this attempt was refused: {order.rejectionReason}</div>
              )}
              <div className="flex flex-col gap-1">
                <p className="mb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">Journal</p>
                {journal ? (
                  <>
                    <p className="whitespace-pre-wrap">{journal.thesis}</p>
                    <p className="text-muted">
                      {[journal.setupTag && `setup: ${journal.setupTag}`, journal.conviction !== null && `conviction ${journal.conviction}/5`, journal.emotionPre && `feeling: ${journal.emotionPre}`, journal.emotionPost && `after: ${journal.emotionPost}`].filter(Boolean).join(' · ') || '—'}
                    </p>
                    {order.stoplossPaise !== null || order.targetPaise !== null ? (
                      <p className="tnum text-muted">
                        {order.stoplossPaise !== null ? `SL ${formatPaise(fromDb(order.stoplossPaise))}` : ''}
                        {order.stoplossPaise !== null && order.targetPaise !== null ? ' · ' : ''}
                        {order.targetPaise !== null ? `target ${formatPaise(fromDb(order.targetPaise))}` : ''}
                      </p>
                    ) : null}
                    {journal.mistakes && journal.mistakes.length > 0 ? <p className="text-loss">mistakes: {journal.mistakes.map((m) => m.replace('_', ' ')).join(', ')}</p> : null}
                    {journal.lesson ? <p className="italic">“{journal.lesson}”</p> : null}
                  </>
                ) : (
                  <p className="text-muted">—</p>
                )}
              </div>
            </div>
          </details>
        </td>
      </tr>
    </tbody>
  );
}
