/**
 * Weekly watch: do the broker's published charges and the exchange holiday
 * calendar still say what our defaults say?
 *
 * Charge rates are regulatory facts that change a few times a year. This job
 * NEVER changes a number — every rate is snapshotted onto each trade
 * (Charter §4.3 rule 1), so an automatic update would silently alter
 * tomorrow's charges. Instead it fails the GitHub Action when the public
 * sources drift from `ZERODHA_DEFAULTS` or `NSE_HOLIDAYS_2026`, which emails
 * the repository owner; a human then reads the source, updates the defaults
 * (and the charge_profiles column defaults, migration), bumps the profile
 * version, and re-verifies the reference cases.
 *
 * Three public pages, read once a week with an identifying user agent. No
 * login, no scraping of exchange data, nothing stored or redistributed —
 * see docs/legal.md. Needs no database.
 */

import { ZERODHA_DEFAULTS } from '@/lib/charges/defaults';
import { checkCalculatorSource, checkChargesPage, type DriftReport } from '@/lib/charges/published-rates';
import { NSE_HOLIDAYS_2026 } from '@/lib/market/holidays-2026';
import { diffHolidays, parseHolidayCalendar } from '@/lib/market/published-holidays';

const SOURCES = {
  charges: 'https://zerodha.com/charges/',
  calculator: 'https://zerodha.com/static/js/brokerage.js',
  holidays: 'https://zerodha.com/marketintel/holiday-calendar/',
} as const;

const USER_AGENT = 'TradeVector rates-watch (personal paper-trading tool; weekly read of public pricing pages)';

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.text();
}

function printReport(r: DriftReport): number {
  if (r.drifts.length === 0) {
    console.log(`✓ ${r.source}: ${r.checked} items agree with our defaults`);
    return 0;
  }
  console.log(`✗ ${r.source}: ${r.drifts.length} of ${r.checked} items differ`);
  for (const d of r.drifts) {
    console.log(`    ${d.item}`);
    console.log(`      ours:  ${d.expected}`);
    console.log(`      theirs: ${d.observed}`);
  }
  return r.drifts.length;
}

let problems = 0;

for (const [name, url] of Object.entries(SOURCES)) {
  let body: string;
  try {
    body = await fetchText(url);
  } catch (error) {
    // A fetch failure is not a rate change; report it and keep going so the
    // other sources still get checked. It fails the run all the same.
    console.log(`✗ ${name}: could not fetch — ${error instanceof Error ? error.message : String(error)}`);
    problems += 1;
    continue;
  }

  if (name === 'charges') problems += printReport(checkChargesPage(body, ZERODHA_DEFAULTS));
  if (name === 'calculator') problems += printReport(checkCalculatorSource(body, ZERODHA_DEFAULTS));
  if (name === 'holidays') {
    const published = parseHolidayCalendar(body, 2026);
    const diff = diffHolidays(published, NSE_HOLIDAYS_2026);
    if (published.length === 0) {
      console.log(`✗ holiday calendar: no 2026 rows parsed — the page may have changed shape`);
      problems += 1;
    } else if (diff.missing.length === 0 && diff.extra.length === 0) {
      console.log(`✓ holiday calendar: ${published.length} trading holidays, identical to lib/market/holidays-2026.ts`);
    } else {
      console.log(`✗ holiday calendar differs from lib/market/holidays-2026.ts`);
      for (const h of diff.missing) console.log(`    published but not in our file: ${h.date} ${h.description}`);
      for (const h of diff.extra) console.log(`    in our file but not published: ${h.date} ${h.description}`);
      problems += diff.missing.length + diff.extra.length;
    }
  }
}

if (problems > 0) {
  console.log(`\n${problems} difference(s). Nothing was changed automatically — read the source, then update`);
  console.log('lib/charges/defaults.ts + lib/db/schema.ts column defaults (or lib/market/holidays-2026.ts),');
  console.log('bump the profile version, and run npm run verify. See docs/legal.md and docs/progress.md.');
  process.exit(1);
}
console.log('\nAll published figures match our defaults.');
