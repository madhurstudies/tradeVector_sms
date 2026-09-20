/**
 * Settings → Live prices: how often the screen re-reads the market while the
 * session is live. Per browser, like the theme (a phone on mobile data wants
 * a slower tick than a desk) — stored under `REFRESH_KEY` with `useLocalPref`.
 *
 * Why 5 s is the floor and not milliseconds: `CACHE_TTL_OPEN_MS` is 5 s, so a
 * faster tick would only re-read the same cached price; and each tick is one
 * Vercel invocation plus one Yahoo call per stale scrip on screen (about
 * 100k invocations a month for a tab left open all session at 5 s — inside
 * the 1M Hobby budget, docs/deployment.md §4). Sub-second would be spend for
 * nothing: the feed itself moves by the second, not faster.
 */

export const REFRESH_KEY = 'tv.refreshSec';
export const DEFAULT_REFRESH_SEC = 15;

/** Seconds between ticks; 0 = off (reload by hand). */
export const REFRESH_OPTIONS: { sec: number; label: string }[] = [
  { sec: 5, label: 'Every 5 seconds (fastest)' },
  { sec: 10, label: 'Every 10 seconds' },
  { sec: 15, label: 'Every 15 seconds' },
  { sec: 30, label: 'Every 30 seconds' },
  { sec: 60, label: 'Every minute' },
  { sec: 300, label: 'Every 5 minutes' },
  { sec: 0, label: 'Off — reload by hand' },
];

/** Milliseconds for a stored preference; anything unrecognised is the default. */
export function refreshMs(pref: string | null | undefined): number {
  const sec = /^\d+$/.test(pref ?? '') ? Number(pref) : NaN; // Number('') and Number(null) are 0, which would read as "off"
  return REFRESH_OPTIONS.some((o) => o.sec === sec) ? sec * 1000 : DEFAULT_REFRESH_SEC * 1000;
}

/** The bookkeeping check (queued orders, stops, limits) rides on the ticks no more often than this. */
export const CHECK_EVERY_MS = 45_000;
/**
 * The server's own throttle, under the client's on purpose: with equal
 * windows a tick that reached the server a few milliseconds faster than the
 * previous one measured 44.99 s and was dropped — half the checks at 5 s
 * and 15 s. The client window must exceed this.
 */
export const SERVER_CHECK_EVERY_MS = CHECK_EVERY_MS - 5_000;
