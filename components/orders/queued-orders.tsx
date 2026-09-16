import Link from 'next/link';

import { cancelQueuedOrderAction, fillQueuedNowAction } from '@/app/(app)/trade/actions';
import { Badge, Button, Card } from '@/components/ui/primitives';
import { formatPaise, fromDb } from '@/lib/money';
import { formatIST, istDateKey } from '@/lib/time/ist';
import type { QueuedOrderRow } from '@/lib/trading/queue-order';

/**
 * The requests waiting for the next open, and the recent ones that never
 * became an order (cancelled, expired). Filled and rejected requests are
 * orders — they live in the table below, with "queued, filled at the open"
 * in their breakdown — so here they are just a pointer.
 */
export function QueuedOrders({ rows, acceptsOrders, tradingDay }: { rows: QueuedOrderRow[]; acceptsOrders: boolean; tradingDay: string }) {
  const live = rows.filter((r) => r.queued.status === 'QUEUED');
  const dueNow = acceptsOrders && live.some((r) => istDateKey(r.queued.executeAt) === tradingDay);
  if (rows.length === 0) return null;

  return (
    <Card
      title={`Queued for the open · ${live.length}`}
      action={
        dueNow ? (
          <form action={fillQueuedNowAction}>
            <Button type="submit" variant="ghost" className="h-7 px-2.5 text-xs" title="The 09:35 job fills these automatically once the opening price is in the feed; this runs the same routine for you now">
              Fill now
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
              <th className="px-4 py-2 text-right font-medium">Est. at last price</th>
              <th className="px-4 py-2 font-medium">Fills at</th>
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
                    <span className={q.side === 'BUY' ? 'text-buy' : 'text-sell'}>{q.side}</span> · {q.product} · MKT
                  </td>
                  <td className="tnum px-4 py-2 text-right">{q.quantity}</td>
                  <td className="tnum px-4 py-2 text-right">
                    {formatPaise(fromDb(q.estimatedNetPaise))}
                    <div className="text-[10px] text-muted">at {formatPaise(fromDb(q.referenceLtpPaise))}, {formatIST(q.quoteTime, { seconds: false })}</div>
                  </td>
                  <td className="tnum px-4 py-2 whitespace-nowrap">{formatIST(q.executeAt, { seconds: false })}</td>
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
        A queued order fills at that session&apos;s opening price, the way a broker&apos;s after-market order does, once the delayed feed shows it (usually by 09:35). The estimate uses the last price you saw; the real fill, charges and ledger rows are written at the open. A request is good for one session — if no price came through that day it expires, and you queue again.
      </p>
    </Card>
  );
}
