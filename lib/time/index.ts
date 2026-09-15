/**
 * The app-wide Clock instance (Appendix D §D.2).
 *
 * Import `clock` from here; never construct a clock at a call site and never
 * reach for `new Date()`.
 *
 * In production this is a `SystemClock`, full stop — `lib/env.ts` refuses to
 * boot with `TV_FIXED_TIME` set. In development it is a `DevClock`: a thin
 * wrapper that consults the dev-tools state on every call, so the time can be
 * changed from the /dev page without restarting the server. Call sites are
 * unaffected; they still just call `clock.now()`.
 */

import { getDevState } from '@/lib/dev/state';
import { env } from '@/lib/env';
import { type Clock, FixedClock, ScaledClock, SystemClock } from './clock';

const SYSTEM = new SystemClock();

/**
 * Delegates to a FixedClock, ScaledClock or SystemClock depending on the
 * current dev state, rebuilding the inner clock only when the state changes.
 *
 * Nothing is cached in module scope beyond the last (fixedTime, scale) key —
 * the Next 16 docs are silent on whether server chunks share a module graph in
 * `next dev`, so a chunk that evaluates this module fresh must still land on
 * the same answer. It does, because the state itself lives in a file.
 */
class DevClock implements Clock {
  private key = '';
  private inner: Clock = SYSTEM;

  now(): Date {
    const { fixedTime, scale } = getDevState();
    const key = `${fixedTime ?? ''}|${scale ?? ''}`;

    if (key !== this.key) {
      this.key = key;
      this.inner = buildInner(fixedTime, scale);
    }
    return this.inner.now();
  }
}

function buildInner(fixedTime: string | undefined, scale: number | undefined): Clock {
  if (!fixedTime) return SYSTEM;

  const start = new Date(fixedTime);
  if (Number.isNaN(start.getTime())) {
    console.error(`[dev] fixedTime is not a valid instant, using system clock: ${fixedTime}`);
    return SYSTEM;
  }
  return scale && scale > 0 ? new ScaledClock(start, scale) : new FixedClock(start);
}

function build(): Clock {
  if (env.isProduction) {
    // Belt to lib/env.ts's braces: it already threw if TV_FIXED_TIME was set.
    if (env.TV_FIXED_TIME) throw new Error('TV_FIXED_TIME is forbidden in production');
    return SYSTEM;
  }
  return new DevClock();
}

export const clock: Clock = build();

export { type Clock, FixedClock, ScaledClock, SystemClock } from './clock';
export * from './ist';
