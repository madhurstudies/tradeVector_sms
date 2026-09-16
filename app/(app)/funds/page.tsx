import type { Metadata } from 'next';

import { FundsForms } from '@/components/funds/forms';
import { Card, EmptyState, Stat } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';
import { getCashBalance } from '@/lib/db/queries/account';
import { getLedger } from '@/lib/db/queries/funds';
import { formatPaise, formatSignedPaise, fromDb } from '@/lib/money';
import { formatIST } from '@/lib/time';
import { depositAction, withdrawAction } from './actions';

export const metadata: Metadata = { title: 'Funds' };

const ENTRY_LABEL: Record<string, string> = {
  DEPOSIT: 'Deposit',
  WITHDRAWAL: 'Withdrawal',
  TRADE_DEBIT: 'Buy',
  TRADE_CREDIT: 'Sell',
  CHARGE: 'Charges',
};

export default async function Page() {
  const user = await requireUser();
  const [cash, ledger] = await Promise.all([getCashBalance(user.id), getLedger(user.id, 100)]);

  return (
    <div className="flex flex-col gap-4">
      <Card title="Funds">
        <div className="mb-4">
          <Stat label="Available cash" value={formatPaise(cash)} sub="Virtual. Every rupee here came from the ledger below." />
        </div>
        <FundsForms depositAction={depositAction} withdrawAction={withdrawAction} />
      </Card>

      <Card title={`Ledger · ${ledger.length}${ledger.length === 100 ? '+' : ''}`}>
        {ledger.length === 0 ? (
          <EmptyState title="No entries yet" body="Add virtual funds above. The ledger is append-only: nothing here is ever edited or deleted." />
        ) : (
          <div className="-mx-4 -my-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-[11px] text-muted uppercase">
                  <th className="px-4 py-2 font-medium">When (IST)</th>
                  <th className="px-4 py-2 font-medium">Entry</th>
                  <th className="px-4 py-2 font-medium">Note</th>
                  <th className="px-4 py-2 text-right font-medium">Amount</th>
                  <th className="px-4 py-2 text-right font-medium">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {ledger.map((e) => {
                  const amount = fromDb(e.amountPaise);
                  return (
                    <tr key={e.id}>
                      <td className="tnum whitespace-nowrap px-4 py-2 text-xs text-muted">{formatIST(e.createdAt, { seconds: false })}</td>
                      <td className="px-4 py-2 text-xs">{ENTRY_LABEL[e.entryType] ?? e.entryType}</td>
                      <td className="max-w-[16rem] truncate px-4 py-2 text-xs text-muted">{e.description}</td>
                      <td className={`tnum px-4 py-2 text-right ${amount < 0 ? 'text-loss' : 'text-profit'}`}>{formatSignedPaise(amount)}</td>
                      <td className="tnum px-4 py-2 text-right">{formatPaise(fromDb(e.balanceAfter))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
