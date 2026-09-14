import type { Metadata } from 'next';

import { Card, EmptyState } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';

export const metadata: Metadata = { title: 'Orders' };

export default async function Page() {
  await requireUser();
  return (
    <Card title="Orders">
      <EmptyState title="Not built yet" body="Open, executed, cancelled and rejected orders, with a per-row charge breakdown." />
      <p className="border-t border-line pt-3 text-center text-[11px] text-muted">
        Scheduled for week 3 of the sprint.
      </p>
    </Card>
  );
}
