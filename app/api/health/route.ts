/**
 * Health check. An external caller (uptime ping, Vercel check, or you from a
 * phone) needs this, so it is an API route rather than a Server Action.
 *
 * Also carries the Appendix D §D.11 assertion: seeded rows must never exist in
 * production. If this ever reports a non-zero count, test data has leaked into
 * the real trading record.
 */

import { count, eq } from 'drizzle-orm';

import { db } from '@/lib/db';
import { trades, users } from '@/lib/db/schema';
import { env } from '@/lib/env';
import { getMarketClock } from '@/lib/market';
import { formatIST } from '@/lib/time';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const startedAt = performance.now();

  try {
    const marketClock = await getMarketClock();
    const now = marketClock.now();

    const [seedTrades, seedUsers] = await Promise.all([
      db.select({ n: count() }).from(trades).where(eq(trades.isSeedData, true)),
      db.select({ n: count() }).from(users).where(eq(users.isSeedData, true)),
    ]);

    const seededTradeCount = seedTrades[0]?.n ?? 0;
    const seededUserCount = seedUsers[0]?.n ?? 0;
    const seedLeak = env.isProduction && (seededTradeCount > 0 || seededUserCount > 0);

    return Response.json(
      {
        status: seedLeak ? 'degraded' : 'ok',
        db: 'reachable',
        latencyMs: Math.round(performance.now() - startedAt),
        environment: env.isProduction ? 'production' : env.isTest ? 'test' : 'development',
        market: {
          session: marketClock.session(now),
          tradingDayIST: marketClock.tradingDayIST(),
          nowIST: formatIST(now),
        },
        seedData: { users: seededUserCount, trades: seededTradeCount, leaked: seedLeak },
      },
      { status: seedLeak ? 503 : 200, headers: { 'cache-control': 'no-store' } },
    );
  } catch (error) {
    console.error('[health] check failed', error);
    return Response.json(
      {
        status: 'error',
        db: 'unreachable',
        latencyMs: Math.round(performance.now() - startedAt),
      },
      { status: 503, headers: { 'cache-control': 'no-store' } },
    );
  }
}
