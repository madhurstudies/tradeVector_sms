import Link from 'next/link';

import { cancelQueuedOrderAction, fillQueuedNowAction } from '@/app/(app)/trade/actions';
import { Badge, Button, Card } from '@/components/ui/primitives';
import { formatPaise, fromDb } from '@/lib/money';
import { formatIST, istDateKey } from '@/lib/time/ist';
import type { QueuedOrderRow } from '@/lib/trading/queue-order';

/**
 * The requests that have not become orders yet — market orders waiting for
 * the next open, limit orders resting for their price — and the recent ones
 * that never did (cancelled, expired). Filled and rejected requests are
 * orders: they live in the table below, and here they are just a pointer.
 */
export function QueuedOrders({ rows, acceptsOrders, tradingDay }: { rows: QueuedOrderRow[]; acceptsOrders: boolean; tradingDay: string }) {
  const live = rows.filter((r) => r.queued.status === 'QUEUED');
  const dueNow = acceptsOrders && live.some((r) => istDateKey(r.queued.executeAt) === tradingDay);
  if (rows.length === 0) return null;

  return (
    <Card
      title={`Pending orders · ${live.length}`}
      action={
        dueNow ? (
          <form action={fillQueuedNowAction}>
            <Button type="submit" variant="ghost" className="h-7 px-2.5 text-xs" title="The jobs fill these automatically (market orders once the open is in the feed, limits as bars arrive); this runs the same routines for you now">
              Check now
            </Button>
          </form>
        ) : null
      }
    >
      <div className="-mx-4 -my-4 overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-[11px] text-muted uppercase">
              <th className="px-4 py-2 font-medium">Queued (IST)</th>
              <th className="px-4 py-2 font-medium">Instrument</th>
              <th className="px-4 py-2 font-medium">Order</th>
              <th className="px-4 py-2 text-right font-medium">Qty</th>
              <th className="px-4 py-2 text-right font-medium">Estimate</th>
              <th className="px-4 py-2 font-medium">Fills</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ queued: q, instrument }) => {
              const isLive = q.status === 'QUEUED';
              return (
                <tr key={q.id} className={isLive ? 'border-b border-line' : 'border-b border-line text-muted'}>
                  <td className="tnum px-4 py-2 whitespace-nowrap">{formatIST(q.queuedAt, { seconds: false })}</td>
                  <td className="px-4 py-2">
                    <span className="font-medium">{instrument.symbol}</span> <span className="text-[11px] text-muted">{instrument.exchange}</span>
                  </td>
                  <td className="px-4 py-2">
                    <span className={q.side === 'BUY' ? 'text-buy' : 'text-sell'}>{q.side}</span> · {q.product} · {q.orderType === 'LIMIT' ? `LMT ${formatPaise(fromDb(q.limitPricePaise))}` : 'MKT'}
                  </td>
                  <td className="tnum px-4 py-2 text-right">{q.quantity}</td>
                  <td className="tnum px-4 py-2 text-right">
                    {formatPaise(fromDb(q.estimatedNetPaise))}
                    <div className="text-[10px] text-muted">{q.orderType === 'LIMIT' ? 'at the limit, no slippage' : `at ${formatPaise(fromDb(q.referenceLtpPaise))}, ${formatIST(q.quoteTime, { seconds: false })}`}</div>
                  </td>
                  <td className="tnum px-4 py-2 whitespace-nowrap">
                    {q.orderType === 'LIMIT' ? (
                      <>
                        when the price reaches it
                        <div className="text-[10px] text-muted">session of {istDateKey(q.executeAt)}</div>
                      </>
                    ) : (
                      `at the open, ${formatIST(q.executeAt, { seconds: false })}`
                    )}
                  </td>
                  <td className="px-4 py-2">
                    <Badge tone={isLive ? 'open' : q.status === 'FILLED' ? 'neutral' : 'warn'}>{q.status}</Badge>
                    {q.status === 'FILLED' || q.status === 'REJECTED' ? (
                      <span className="ml-2 text-[11px]">
                        order <Link href={`/orders?symbol=${instrument.symbol}`} className="underline">#{q.orderId}</Link>
                      </span>
                    ) : null}
                    {q.resolution && !isLive ? <div className="mt-0.5 max-w-[24rem] text-[11px]">{q.resolution}</div> : null}
                  </td>
                  <td className="px-4 py-2 text-right">
                    {isLive ? (
                      <form action={cancelQueuedOrderAction}>
                        <input type="hidden" name="id" value={q.id} />
                        <button type="submit" className="h-7 rounded-sm border border-line px-2.5 text-xs text-muted hover:border-sell hover:text-sell" aria-label={`Cancel queued ${q.side} ${q.quantity} ${instrument.symbol}`}>
                          Cancel
                        </button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-4 border-t border-line pt-3 text-[11px] text-muted">
        A queued market order fills at that session&apos;s opening price, the way a broker&apos;s after-market order does, once the feed shows it — within a minute of 09:15 if a page is open, else when you next look or at 09:35. A limit order rests until a bar reaches its price and then fills at the limit — the bookkeeping catches up when you look at a page during the session and always at 15:40. Estimates are estimates; the fill, charges and ledger rows are written when it happens. A request is good for one session: unfilled at the close, it expires, and you place it again.
      </p>
    </Card>
  );
}
