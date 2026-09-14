import type { Metadata } from 'next';

import { Card, EmptyState } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';

export const metadata: Metadata = { title: 'Watchlist' };

export default async function Page() {
  await requireUser();
  return (
    <Card title="Watchlist">
      <EmptyState title="Not built yet" body="Instrument search and a single watchlist with live LTP and a delayed-data badge." />
      <p className="border-t border-line pt-3 text-center text-[11px] text-muted">
        Scheduled for week 2 of the sprint.
      </p>
    </Card>
  );
}
