/**
 * Dev-tools JSON API — Claude's access path, and a curl-able mirror of the
 * /dev page. Every action here is also a Server Action on the page; both call
 * the same functions in `lib/dev/`.
 *
 * 404 outside development: `assertDevTools()` throws, and Vercel runs
 * NODE_ENV=production for both production and preview deployments.
 */

import { NextResponse, type NextRequest } from 'next/server';

import { getCurrentUser } from '@/lib/auth/session';
import { assertDevTools, DevToolsDisabledError } from '@/lib/dev/guards';
import { getDevState, setDevState, clearDevState } from '@/lib/dev/state';
import { getMarketClock } from '@/lib/market';
import { formatIST } from '@/lib/time';
import { TIME_PRESETS, type TimePreset } from '@/lib/time/presets';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function gate(): NextResponse | null {
  try {
    assertDevTools();
    return null;
  } catch (error) {
    if (error instanceof DevToolsDisabledError) {
      return new NextResponse('Not Found', { status: 404 });
    }
    throw error;
  }
}

async function snapshot() {
  const state = getDevState();
  const marketClock = await getMarketClock();
  const now = marketClock.now();
  const user = await getCurrentUser().catch(() => null);

  return {
    state,
    clock: {
      nowUtc: now.toISOString(),
      nowIST: formatIST(now),
      session: marketClock.session(now),
      tradingDayIST: marketClock.tradingDayIST(),
      fixed: Boolean(state.fixedTime),
    },
    user: user ? { email: user.email, displayName: user.displayName, isSeed: user.isSeedData } : null,
  };
}

export async function GET() {
  const blocked = gate();
  if (blocked) return blocked;
  return NextResponse.json(await snapshot(), { headers: { 'cache-control': 'no-store' } });
}

export async function POST(request: NextRequest) {
  const blocked = gate();
  if (blocked) return blocked;

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action ?? '');

  switch (action) {
    case 'set-clock': {
      const raw = String(body.time ?? '');
      const time = raw in TIME_PRESETS ? TIME_PRESETS[raw as TimePreset] : raw;
      if (!time) return NextResponse.json({ error: 'time is required' }, { status: 400 });
      if (Number.isNaN(new Date(time).getTime())) {
        return NextResponse.json({ error: `not an instant or preset: ${raw}` }, { status: 400 });
      }
      setDevState({ fixedTime: time });
      break;
    }
    case 'use-system-clock':
      setDevState({ fixedTime: undefined, scale: undefined });
      break;
    case 'set-user': {
      const email = body.email ? String(body.email) : undefined;
      setDevState({ user: email });
      break;
    }
    case 'clear':
      clearDevState();
      break;
    default:
      return NextResponse.json({ error: `unknown action: ${action}` }, { status: 400 });
  }

  return NextResponse.json(await snapshot(), { headers: { 'cache-control': 'no-store' } });
}
