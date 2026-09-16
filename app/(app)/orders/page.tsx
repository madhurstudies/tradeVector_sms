import type { Metadata } from 'next';

import { Badge, Card, EmptyState } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';
import { listOrders } from '@/lib/db/queries/orders';
import { formatPaise, fromDb } from '@/lib/money';
import { formatIST } from '@/lib/time';

export const metadata: Metadata = { title: 'Orders' };

function StatusBadge({ status }: { status: string }) {
  const tone = status === 'FILLED' ? 'open' : status === 'REJECTED' ? 'warn' : 'neutral';
  return <Badge tone={tone}>{status}</Badge>;
}

export default async function Page() {
  const user = await requireUser();
  const rows = await listOrders(user.id, 100);

  return (
    <Card title={`Orders · ${rows.length}${rows.length === 100 ? '+' : ''}`}>
      {rows.length === 0 ? (
        <EmptyState title="No orders yet" body="Use B or S on a watchlist row. Every attempt is kept — including the ones the account could not afford." />
      ) : (
        <div className="-mx-4 -my-4 overflow-x-auto">
          <table className="w-full text-sm">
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
            <tbody className="divide-y divide-line">
              {rows.map(({ order, instrument, trade, charges }) => (
                <tr key={order.id} className="align-top">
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
                  </td>
                  <td className="tnum px-4 py-2 text-right">{order.quantity}</td>
                  <td className="tnum px-4 py-2 text-right">{trade ? formatPaise(fromDb(trade.fillPricePaise)) : '—'}</td>
                  <td className="tnum px-4 py-2 text-right">{trade ? formatPaise(fromDb(trade.turnoverPaise)) : '—'}</td>
                  <td className="tnum px-4 py-2 text-right">{charges ? formatPaise(fromDb(charges.totalPaise)) : '—'}</td>
                  <td className="px-4 py-2"><StatusBadge status={order.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
