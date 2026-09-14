/**
 * Shared job harness.
 *
 * Every job is idempotent — safe to run twice (Appendix C §C.4 Fix C). The
 * `job_runs` table records what has already been done for a trading day, so a
 * re-run (a retried Action, a manual `workflow_dispatch`) does not double up.
 */

import { and, eq } from 'drizzle-orm';

import { closeDb, db } from '@/lib/db';
import { jobRuns } from '@/lib/db/schema';
import { clock, istDateKey } from '@/lib/time';

export interface JobContext {
  tradingDay: string;
  log: (message: string) => void;
}

export interface JobResult {
  detail: string;
  /** Skip writing a SUCCEEDED row — for jobs that should run every time. */
  transient?: boolean;
}

export async function runJob(
  jobName: string,
  fn: (ctx: JobContext) => Promise<JobResult>,
): Promise<void> {
  const tradingDay = istDateKey(clock.now());
  const startedAt = clock.now();
  const log = (m: string) => console.log(`[${jobName}] ${m}`);

  log(`starting for trading day ${tradingDay}`);

  try {
    const [existing] = await db
      .select()
      .from(jobRuns)
      .where(and(eq(jobRuns.jobName, jobName), eq(jobRuns.tradingDay, tradingDay)))
      .limit(1);

    if (existing?.status === 'SUCCEEDED') {
      log(`already succeeded at ${existing.finishedAt?.toISOString()} — nothing to do`);
      await closeDb();
      return;
    }

    const result = await fn({ tradingDay, log });

    if (!result.transient) {
      await db
        .insert(jobRuns)
        .values({
          jobName,
          tradingDay,
          status: 'SUCCEEDED',
          detail: result.detail,
          startedAt,
          finishedAt: clock.now(),
        })
        .onConflictDoUpdate({
          target: [jobRuns.jobName, jobRuns.tradingDay],
          set: { status: 'SUCCEEDED', detail: result.detail, finishedAt: clock.now() },
        });
    }

    log(`done: ${result.detail}`);
    await closeDb();
  } catch (error) {
    console.error(`[${jobName}] FAILED`, error);
    try {
      await db
        .insert(jobRuns)
        .values({
          jobName,
          tradingDay,
          status: 'FAILED',
          detail: error instanceof Error ? error.message : String(error),
          startedAt,
          finishedAt: clock.now(),
        })
        .onConflictDoUpdate({
          target: [jobRuns.jobName, jobRuns.tradingDay],
          set: {
            status: 'FAILED',
            detail: error instanceof Error ? error.message : String(error),
            finishedAt: clock.now(),
          },
        });
    } catch {
      // The database is probably the thing that broke; the thrown error below
      // is the useful signal, not a failure to record it.
    }
    await closeDb().catch(() => {});
    process.exitCode = 1;
  }
}
