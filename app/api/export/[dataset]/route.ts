/**
 * CSV downloads (Charter §16). A route rather than a Server Action because the
 * browser needs a URL it can save: <a download> wants a GET. Session-gated;
 * 401 without one — a download link must never redirect to a login page and
 * save THAT as the file.
 */

import { getCurrentUser } from '@/lib/auth/session';
import { buildCsv } from '@/lib/export/build';
import { isDataset } from '@/lib/export/datasets';
import { clock } from '@/lib/time';
import { istDateKey } from '@/lib/time/ist';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ dataset: string }> }) {
  const { dataset } = await params;
  if (!isDataset(dataset)) return new Response('Unknown export', { status: 404 });

  const user = await getCurrentUser();
  if (!user) return new Response('Sign in to export', { status: 401 });

  const body = await buildCsv(dataset, user.id);
  const filename = `tradevector-${dataset}-${istDateKey(clock.now())}.csv`;
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'private, no-store',
    },
  });
}
