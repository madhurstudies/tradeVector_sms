/**
 * The app-wide Clock instance (Appendix D §D.2).
 *
 * Import `clock` from here; never construct a clock at a call site and never
 * reach for `new Date()`.
 */

import { env } from '@/lib/env';
import { type Clock, FixedClock, ScaledClock, SystemClock } from './clock';

function build(): Clock {
  const frozen = env.TV_FIXED_TIME;
  if (!frozen) return new SystemClock();

  // lib/env.ts already refuses to boot with TV_FIXED_TIME in production;
  // this is the belt to that braces.
  if (env.isProduction) {
    throw new Error('TV_FIXED_TIME is forbidden in production');
  }

  const start = new Date(frozen);
  if (Number.isNaN(start.getTime())) {
    throw new Error(`TV_FIXED_TIME is not a valid instant: ${frozen}`);
  }

  return env.TV_SCALE ? new ScaledClock(start, env.TV_SCALE) : new FixedClock(start);
}

export const clock: Clock = build();

export { type Clock, FixedClock, ScaledClock, SystemClock } from './clock';
export * from './ist';
