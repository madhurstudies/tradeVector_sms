import type { Metadata } from 'next';

import { Card } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';
import { getLedger } from '@/lib/db/queries/funds';
import { listOrders } from '@/lib/db/queries/orders';
import { listAllPositions } from '@/lib/db/queries/positions';
import { DATASETS, DATASET_INFO } from '@/lib/export/datasets';

export const metadata: Metadata = { title: 'Export' };

export default async function Page() {
  const user = await requireUser();
  const [orders, positions, ledger] = await Promise.all([listOrders(user.id, undefined, 10_000), listAllPositions(user.id), getLedger(user.id, 10_000)]);
  const counts = {
    trades: orders.filter((o) => o.trade).length,
    journal: orders.length,
    positions: positions.length,
    ledger: ledger.length,
  };

  return (
    <div className="flex flex-col gap-4">
      <Card title="Export">
        <p className="mb-4 text-xs text-muted">
          Four CSV files, one row per record, UTF-8 with a BOM so Google Sheets and Excel open them without an import wizard. Money is rupees to two decimals with no grouping; every timestamp is IST and says so in its column name. Ids are included so the files join.
        </p>
        <ul className="grid gap-3 md:grid-cols-2">
          {DATASETS.map((d) => (
            <li key={d} className="flex flex-col gap-2 rounded-sm border border-line p-4">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-medium">{DATASET_INFO[d].title}</span>
                <span className="tnum text-xs text-muted">{counts[d].toLocaleString('en-IN')} rows</span>
              </div>
              <p className="text-xs text-muted">{DATASET_INFO[d].body}</p>
              <a
                href={`/api/export/${d}`}
                download
                className="mt-1 inline-flex h-9 w-fit items-center rounded-sm border border-line px-3 text-xs font-medium hover:bg-bg-inset"
              >
                Download {DATASET_INFO[d].title}
              </a>
            </li>
          ))}
        </ul>
        <p className="mt-4 border-t border-line pt-3 text-[11px] text-muted">
          In Google Sheets: File → Import → Upload the downloaded file (the export needs your session, so Sheets cannot fetch the URL itself). Up to 10,000 rows per file.
        </p>
      </Card>
    </div>
  );
}
