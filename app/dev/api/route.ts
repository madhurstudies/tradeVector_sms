/**
 * Dev-tools JSON API — Claude's access path, and a curl-able mirror of the
 * /dev page. Every action is also a Server Action on the page; both dispatch
 * to `lib/dev/commands.ts`, so a curl and a click do the same thing.
 *
 * 404 outside development: `assertDevTools()` throws, and Vercel runs
 * NODE_ENV=production for both production and preview deployments.
 *
 *   GET  /dev/api                      → state, clock, user, scenarios, inspect
 *   POST /dev/api {action, ...args}    → run a command, return the same snapshot
 */

import { NextResponse, type NextRequest } from 'next/server';

import { getCurrentUser } from '@/lib/auth/session';
import * as cmd from '@/lib/dev/commands';
import { assertDevTools, DevToolsDisabledError } from '@/lib/dev/guards';
import { inspectUser } from '@/lib/dev/inspect';
import { SCENARIOS } from '@/lib/dev/scenarios';
import { getDevState } from '@/lib/dev/state';
import { getMarketClock } from '@/lib/market';
import { formatIST } from '@/lib/time';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { headers: { 'cache-control': 'no-store' } };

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

async function snapshot(extra: Record<string, unknown> = {}) {
  const state = getDevState();
  const marketClock = await getMarketClock();
  const now = marketClock.now();
  const user = await getCurrentUser().catch(() => null);
  const inspect = state.user ? await inspectUser(state.user).catch(() => null) : null;

  return {
    ...extra,
    state,
    clock: {
      nowUtc: now.toISOString(),
      nowIST: formatIST(now),
      session: marketClock.session(now),
      tradingDayIST: marketClock.tradingDayIST(),
      fixed: Boolean(state.fixedTime),
    },
    user: user
      ? { email: user.email, displayName: user.displayName, isSeed: user.isSeedData }
      : null,
    scenarios: SCENARIOS.map((s) => ({
      id: s.id,
      title: s.title,
      feature: s.feature,
      week: s.week,
      status: s.status,
      focus: Boolean(s.focus),
      route: s.route,
    })),
    inspect,
  };
}

export async function GET() {
  const blocked = gate();
  if (blocked) return blocked;
  return NextResponse.json(await snapshot(), NO_STORE);
}

const str = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || !v) throw new Error(`${name} is required`);
  return v;
};
const num = (v: unknown, name: string): number => {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
};

export async function POST(request: NextRequest) {
  const blocked = gate();
  if (blocked) return blocked;

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action ?? '');
  const extra: Record<string, unknown> = { action };

  try {
    switch (action) {
      case 'apply-scenario': {
        const r = await cmd.applyScenario(str(body.id, 'id'));
        extra.route = r.route;
        break;
      }
      case 'set-clock':
        cmd.setClock(str(body.time, 'time'));
        break;
      case 'use-system-clock':
        cmd.useSystemClock();
        break;
      case 'advance-clock':
        cmd.advanceClock(num(body.minutes, 'minutes'));
        break;
      case 'next-trading-day':
        cmd.nextTradingDay();
        break;
      case 'set-user':
        await cmd.setUser(body.email == null || body.email === '' ? null : str(body.email, 'email'));
        break;
      case 'set-provider':
        cmd.setProvider(str(body.provider, 'provider'));
        break;
      case 'set-price':
        cmd.setPrice(str(body.symbol, 'symbol'), num(body.ltpPaise, 'ltpPaise'));
        break;
      case 'move-price':
        cmd.movePrice(str(body.symbol, 'symbol'), num(body.bps, 'bps'));
        break;
      case 'set-day-open':
        cmd.setDayOpen(str(body.symbol, 'symbol'), num(body.dayOpenPaise, 'dayOpenPaise'));
        break;
      case 'fill-queued':
        extra.filled = await cmd.fillQueued();
        break;
      case 'automate':
        extra.automation = await cmd.automate();
        break;
      case 'deposit': {
        const email = body.email ? str(body.email, 'email') : getDevState().user;
        if (!email) throw new Error('No dev user; pass email');
        extra.balanceAfter = await cmd.depositFunds(email, num(body.rupees, 'rupees'));
        break;
      }
      case 'reset-db':
        extra.seeded = await cmd.resetDatabase();
        break;
      case 'clear':
        cmd.clearAll();
        break;
      default:
        return NextResponse.json({ error: `unknown action: ${action}` }, { status: 400 });
    }
  } catch (error) {
    return NextResponse.json(
      { action, error: error instanceof Error ? error.message : String(error) },
      { status: 400, ...NO_STORE },
    );
  }

  return NextResponse.json(await snapshot(extra), NO_STORE);
}
