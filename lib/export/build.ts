import { getLedger } from '@/lib/db/queries/funds';
import { listOrders } from '@/lib/db/queries/orders';
import { listAllPositions } from '@/lib/db/queries/positions';
import { journalCsv, ledgerCsv, positionsCsv, tradesCsv, type Dataset } from './datasets';

export const EXPORT_LIMIT = 10_000;

/** One dataset for one user, as the bytes of the file. */
export async function buildCsv(dataset: Dataset, userId: string): Promise<string> {
  switch (dataset) {
    case 'trades':
      return tradesCsv(await listOrders(userId, undefined, EXPORT_LIMIT));
    case 'journal':
      return journalCsv(await listOrders(userId, undefined, EXPORT_LIMIT));
    case 'positions':
      return positionsCsv(await listAllPositions(userId, EXPORT_LIMIT));
    case 'ledger':
      return ledgerCsv(await getLedger(userId, EXPORT_LIMIT));
  }
}
