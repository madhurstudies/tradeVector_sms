/**
 * Seam 1 — the Clock (Appendix D §D.2).
 *
 * `new Date()` and `Date.now()` appear in this file and nowhere else in the
 * codebase. Everything that needs the time takes a `Clock`. This is what makes
 * "it is 10:32 on a Tuesday mid-session" a testable condition rather than a
 * thing you wait until Tuesday to verify.
 */

export interface Clock {
  now(): Date;
}

export class SystemClock implements Clock {
  now(): Date {
    // The one permitted `new Date()` in the codebase.
    return new Date();
  }
}

/** Frozen time. The default clock in every test. */
export class FixedClock implements Clock {
  constructor(private fixed: Date) {}

  now(): Date {
    return new Date(this.fixed.getTime());
  }

  set(d: Date): void {
    this.fixed = d;
  }

  advance(ms: number): void {
    this.fixed = new Date(this.fixed.getTime() + ms);
  }
}

/** Runs at a multiple of real time from a chosen virtual start. */
export class ScaledClock implements Clock {
  private readonly realStart: number;

  constructor(
    private virtualStart: Date,
    private scale = 1,
  ) {
    // The one permitted `Date.now()` in the codebase.
    this.realStart = Date.now();
  }

  now(): Date {
    const elapsed = (Date.now() - this.realStart) * this.scale;
    return new Date(this.virtualStart.getTime() + elapsed);
  }
}
