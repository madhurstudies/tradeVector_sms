import type { Metadata } from 'next';

import { Card, EmptyState } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';

export const metadata: Metadata = { title: 'Positions' };

export default async function Page() {
  await requireUser();
  return (
    <Card title="Positions">
      <EmptyState title="Not built yet" body="Intraday (MIS) positions with live unrealised P&L and a close-position flow." />
      <p className="border-t border-line pt-3 text-center text-[11px] text-muted">
        Scheduled for week 3 of the sprint.
      </p>
    </Card>
  );
}
