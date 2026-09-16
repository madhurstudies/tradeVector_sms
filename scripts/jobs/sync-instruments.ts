/**
 * Weekly instrument master sync: NSE + BSE equity lists → `instruments`.
 *
 * Sources and terms: docs/legal.md. Both are the exchanges' own public
 * downloads, read once a week with an identifying user agent. Rows are
 * upserted by (symbol, exchange) so ids are stable; anything that has left a
 * list is marked inactive with the date, never deleted — a trade may point
 * at it. Idempotent: a second run on the same day is a no-op.
 *
 * Runs Sundays via GitHub Actions, before housekeeping.
 */

// .env files are loaded by lib/env.ts, which every import path here reaches.

import { countInstruments, deactivateMissing, upsertInstruments } from '@/lib/db/queries/instruments';
import { parseBseScripList, parseNseEquityList } from '@/lib/market/instrument-master';
import { clock } from '@/lib/time';
import { runJob } from './_runner';

const NSE_URL = 'https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv';
const BSE_URL = 'https://api.bseindia.com/BseIndiaAPI/api/ListofScripData/w?Group=&Scripcode=&industry=&segment=Equity&status=Active';
const USER_AGENT = 'TradeVector sync-instruments (personal paper-trading tool; weekly read of the public symbol list)';

/** A list that shrinks by more than this is a broken download, not a delisting wave. */
const MIN_ROWS = { NSE: 1500, BSE: 3000 } as const;

async function fetchText(url: string, referer?: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'user-agent': USER_AGENT, ...(referer ? { referer } : {}) },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.text();
}

await runJob('sync-instruments', async ({ tradingDay, log }) => {
  const now = clock.now();

  const nse = parseNseEquityList(await fetchText(NSE_URL));
  log(`NSE: ${nse.length} rows (EQ/BE/BZ)`);
  if (nse.length < MIN_ROWS.NSE) throw new Error(`NSE list has only ${nse.length} rows — refusing to sync`);

  const bse = parseBseScripList(await fetchText(BSE_URL, 'https://www.bseindia.com/'));
  log(`BSE: ${bse.length} rows (active equity, all groups)`);
  if (bse.length < MIN_ROWS.BSE) throw new Error(`BSE list has only ${bse.length} rows — refusing to sync`);

  await upsertInstruments([...nse, ...bse], now);
  const goneNse = await deactivateMissing('NSE', nse.map((r) => r.symbol), tradingDay);
  const goneBse = await deactivateMissing('BSE', bse.map((r) => r.symbol), tradingDay);
  log(`deactivated: NSE ${goneNse}, BSE ${goneBse}`);

  const counts = await countInstruments();
  for (const c of counts) log(`${c.exchange}: ${c.active} active`);

  return { detail: `NSE ${nse.length} + BSE ${bse.length} upserted; ${goneNse + goneBse} deactivated` };
});
