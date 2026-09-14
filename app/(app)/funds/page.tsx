import type { Metadata } from 'next';

import { Card, EmptyState } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';

export const metadata: Metadata = { title: 'Funds' };

export default async function Page() {
  await requireUser();
  return (
    <Card title="Funds">
      <EmptyState title="Not built yet" body="Add and withdraw virtual funds, with the full append-only ledger behind them." />
      <p className="border-t border-line pt-3 text-center text-[11px] text-muted">
        Scheduled for week 2 of the sprint.
      </p>
    </Card>
  );
}
