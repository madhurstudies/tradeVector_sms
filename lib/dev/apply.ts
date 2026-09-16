/**
 * Apply a scenario: the "arrange" step, as one function.
 *
 * Pure orchestration over `lib/dev/state.ts` and the scenario's own `seed`.
 * No UI, no request context — so the /dev page, the JSON API and an
 * integration test all call exactly this.
 */

import { findUserByEmail } from '@/lib/db/queries/users';
import { db } from '@/lib/db';
import { DEFAULT_FIXTURE_PRICES } from '@/lib/db/seed-data';
import { assertDevTools } from '@/lib/dev/guards';
import { getScenario, resolveScenarioTime, type Scenario } from '@/lib/dev/scenarios';
import { getDevState, setDevState, type DevQuote } from '@/lib/dev/state';

export interface ApplyResult {
  scenario: Scenario;
  route: string;
}

/**
 * Build the quote map for a scenario: defaults, with the scenario's prices
 * layered on top. A scenario price that differs from the default keeps the
 * default as `prevClosePaise`, so the UI shows a real-looking day change
 * rather than a flat 0.00%.
 */
function quotesFor(scenario: Scenario): Record<string, DevQuote> {
  const out: Record<string, DevQuote> = {};
  for (const [symbol, ltp] of Object.entries(DEFAULT_FIXTURE_PRICES)) {
    out[symbol] = { ltpPaise: ltp, prevClosePaise: ltp };
  }
  for (const [symbol, ltp] of Object.entries(scenario.setup.quotes ?? {})) {
    if (typeof ltp !== 'number') continue;
    const key = symbol.toUpperCase();
    out[key] = { ltpPaise: ltp, prevClosePaise: out[key]?.prevClosePaise ?? ltp };
  }
  for (const [symbol, open] of Object.entries(scenario.setup.dayOpens ?? {})) {
    if (typeof open !== 'number') continue;
    const key = symbol.toUpperCase();
    const q = out[key];
    if (q) out[key] = { ...q, dayOpenPaise: open };
  }
  return out;
}

export async function applyScenario(id: string): Promise<ApplyResult> {
  assertDevTools();

  const scenario = getScenario(id);
  if (!scenario) throw new Error(`Unknown scenario: ${id}`);
  if (scenario.status !== 'ready') {
    throw new Error(`Scenario "${id}" is not built yet (sprint week ${scenario.week}).`);
  }

  let userId: string | undefined;
  if (scenario.setup.user) {
    const user = await findUserByEmail(scenario.setup.user);
    if (!user) {
      throw new Error(
        `Seed user ${scenario.setup.user} is missing. Reset the database from /dev or run \`npm run db:seed\`.`,
      );
    }
    userId = user.id;
  }

  setDevState({
    user: scenario.setup.user ?? undefined,
    fixedTime: resolveScenarioTime(scenario.setup.time),
    scale: undefined,
    provider: scenario.setup.provider ?? getDevState().provider,
    quotes: quotesFor(scenario),
    scenario: scenario.id,
  });

  if (scenario.setup.seed && userId) {
    await scenario.setup.seed({ userId, db });
  }

  return { scenario, route: scenario.route };
}
