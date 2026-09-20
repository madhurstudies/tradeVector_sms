/**
 * Dev-tools commands — plain async functions, no request context.
 *
 * The JSON API (`app/dev/api/route.ts`) and the page's Server Actions
 * (`app/dev/actions.ts`) are both thin dispatchers over these, so a curl and a
 * click do precisely the same thing. Every command gates on `assertDevTools()`.
 */

import { getActiveRates } from '@/lib/charges/profile';
import { deposit } from '@/lib/db/queries/funds';
import { findUserByEmail } from '@/lib/db/queries/users';
import { seedDatabase, type SeedReport } from '@/lib/db/seed';
import { isSeedUserEmail } from '@/lib/db/seed-data';
import { assertDevTools, assertNotProductionDb } from '@/lib/dev/guards';
import { getDevState, setDevState, clearDevState, type DevState } from '@/lib/dev/state';
import { TICK_PAISE } from '@/lib/charges/defaults';
import { getMarketClock } from '@/lib/market';
import { getQuotesFor } from '@/lib/market/quotes';
import { appGetEvents, runAppAutomation } from '@/lib/trading/automation-deps';
import type { AutomationSummary } from '@/lib/trading/automation';
import { fillQueuedOrders, type FillQueuedSummary } from '@/lib/trading/queue-order';
import { add, bpsOf, max, paise, roundToUnit, rupeesToPaise, type Paise } from '@/lib/money';
import { clock } from '@/lib/time';
import { istParts, istToUtc } from '@/lib/time/ist';
import { TIME_PRESETS, type TimePreset } from '@/lib/time/presets';

export { applyScenario } from '@/lib/dev/apply';

/** A preset key, or an ISO instant with offset. */
export function setClock(time: string): DevState {
  assertDevTools();
  const resolved = time in TIME_PRESETS ? TIME_PRESETS[time as TimePreset] : time;
  if (!resolved || Number.isNaN(new Date(resolved).getTime())) {
    throw new Error(`Not a time preset or ISO instant: ${time}`);
  }
  return setDevState({ fixedTime: resolved, scale: undefined });
}

export function useSystemClock(): DevState {
  assertDevTools();
  return setDevState({ fixedTime: undefined, scale: undefined });
}

/**
 * Move the frozen clock forward. If the clock is currently the system clock,
 * this freezes it at now + delta — you asked to move time, so time becomes
 * something you control.
 */
export function advanceClock(minutes: number): DevState {
  assertDevTools();
  if (!Number.isFinite(minutes)) throw new Error(`minutes must be a number, got ${minutes}`);
  const next = new Date(clock.now().getTime() + minutes * 60_000);
  return setDevState({ fixedTime: next.toISOString(), scale: undefined });
}

/** Jump to 09:15 IST on the next weekday. Holidays are not skipped — that is a MarketClock concern the badge will show. */
export function nextTradingDay(): DevState {
  assertDevTools();
  const p = istParts(clock.now());
  let d = istToUtc(p.year, p.month, p.day, 9, 15);
  do {
    d = new Date(d.getTime() + 86_400_000);
  } while ([0, 6].includes(istParts(d).weekday));
  return setDevState({ fixedTime: d.toISOString(), scale: undefined });
}

export async function setUser(email: string | null): Promise<DevState> {
  assertDevTools();
  if (email === null) return setDevState({ user: undefined });
  const user = await findUserByEmail(email);
  if (!user) throw new Error(`No user with email ${email}`);
  if (!isSeedUserEmail(email)) {
    // Allowed, but say so: acting as a non-seed account means any trade you
    // place lands in what might be a real record.
    console.warn(`[dev] acting as non-seed user ${email}`);
  }
  return setDevState({ user: email });
}

/** Quote source: the fixture table below, or real delayed quotes from Yahoo (cached in price_cache). */
export function setProvider(provider: string): DevState {
  assertDevTools();
  if (provider !== 'fixture' && provider !== 'yahoo') throw new Error(`Unknown provider: ${provider}`);
  return setDevState({ provider });
}

export function setPrice(symbol: string, ltpPaise: number): DevState {
  assertDevTools();
  const key = symbol.toUpperCase();
  const value = paise(ltpPaise);
  if (value <= 0) throw new Error(`Price must be positive, got ${ltpPaise}`);
  const quotes = { ...getDevState().quotes };
  const existing = quotes[key];
  quotes[key] = {
    ltpPaise: value,
    prevClosePaise: existing?.prevClosePaise ?? value,
    ...(existing?.quoteTime ? { quoteTime: existing.quoteTime } : {}),
    ...(existing?.dayOpenPaise ? { dayOpenPaise: existing.dayOpenPaise } : {}),
  };
  return setDevState({ quotes });
}

/**
 * Pin the session's opening price — what a queued order fills at. Also stamps
 * the quote's time to the fixed clock's "now" (minus the simulated delay), so
 * `sessionOpenPrice` sees a quote from today's session, after 09:15, the way
 * Yahoo's would look once the feed has caught up with the open.
 */
export function setDayOpen(symbol: string, dayOpenPaise: number): DevState {
  assertDevTools();
  const key = symbol.toUpperCase();
  const value = paise(dayOpenPaise);
  if (value <= 0) throw new Error(`Open must be positive, got ${dayOpenPaise}`);
  const quotes = { ...getDevState().quotes };
  const existing = quotes[key];
  if (!existing) throw new Error(`No fixture quote for ${key}`);
  quotes[key] = { ...existing, dayOpenPaise: value };
  return setDevState({ quotes });
}

/** Run the fill-queued-orders routine now, for every user, against the dev clock and fixture prices. */
export async function fillQueued(): Promise<FillQueuedSummary> {
  assertDevTools();
  const marketClock = await getMarketClock();
  return fillQueuedOrders({
    marketClock,
    getQuotes: (targets) => getQuotesFor(targets, { marketOpen: true }),
    getRates: getActiveRates,
    getEvents: appGetEvents,
    log: (m) => console.log(`[dev fill-queued] ${m}`),
  });
}

/** Move the current price by `bps`, rounded to the tick (₹0.05), never below one tick. */
export function movePrice(symbol: string, bps: number): DevState {
  assertDevTools();
  const key = symbol.toUpperCase();
  const q = getDevState().quotes[key];
  if (!q) throw new Error(`No fixture quote for ${key}`);
  const ltp = paise(q.ltpPaise);
  const moved = roundToUnit(add(ltp, bpsOf(ltp, bps)), TICK_PAISE);
  return setPrice(key, max(TICK_PAISE, moved));
}

export async function depositFunds(email: string, rupees: number): Promise<Paise> {
  assertDevTools();
  const user = await findUserByEmail(email);
  if (!user) throw new Error(`No user with email ${email}`);
  const result = await deposit({
    userId: user.id,
    amountPaise: rupeesToPaise(rupees),
    note: 'Dev tools deposit',
    isSeedData: user.isSeedData,
  });
  return result.balanceAfter;
}

/** Wipe seed rows and reseed. Refuses anywhere that looks like a real record. */
export async function resetDatabase(): Promise<SeedReport> {
  assertDevTools();
  await assertNotProductionDb();
  const report = await seedDatabase();
  // A reset changes which users exist; the active dev user may now be gone or
  // be a different row. Point at the default so the next render is coherent.
  setDevState({ scenario: undefined, user: 'dev-trader@local' });
  return report;
}

export function clearAll(): DevState {
  assertDevTools();
  return clearDevState();
}

/** Run stops / targets / limits / square-off / corporate actions now, for everyone, on the dev clock and fixture bars. */
export async function automate(): Promise<AutomationSummary> {
  assertDevTools();
  return runAppAutomation({ log: (m) => console.log(`[dev automation] ${m}`) });
}
