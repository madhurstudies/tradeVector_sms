import type { Metadata } from 'next';

import { Card } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';
import { CHANGELOG } from '@/lib/changelog';
import { formatIST, istDayStart } from '@/lib/time/ist';

export const metadata: Metadata = { title: "What's new" };

/** Opened from the footer on every page. Static: the entries live in `lib/changelog.ts`. */
export default async function Page() {
  await requireUser();

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">What&apos;s new</h1>
        <p className="mt-1 text-sm leading-relaxed text-muted">What changed in TradeVector, newest first, in plain words.</p>
      </div>
      {CHANGELOG.map((entry) => (
        <Card key={entry.date} title={`${formatIST(istDayStart(entry.date), { seconds: false }).split(',')[0]} · ${entry.title}`}>
          <ul className="flex list-disc flex-col gap-2 pl-5 text-sm leading-relaxed">
            {entry.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}
