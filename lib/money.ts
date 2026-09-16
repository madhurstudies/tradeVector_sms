/**
 * The only money type in the codebase.
 *
 * Charter §10: all money is an integer count of paise. Never float, never a
 * bare `number`. ₹1,234.56 is `123456`. Rounding happens once per charge line,
 * never on a sum, and conversion to rupees happens only at the display
 * boundary.
 */

export type Paise = number & { readonly __brand: 'Paise' };

/** Basis points. 0.03% → 3 bps. 100 bps = 1%. */
export type Bps = number & { readonly __brand: 'Bps' };

const MAX_SAFE_PAISE = Number.MAX_SAFE_INTEGER;

/**
 * Construct Paise from an integer. Throws on a non-integer, because a
 * fractional paise means a rounding step was skipped somewhere upstream.
 */
export function paise(n: number): Paise {
  if (!Number.isInteger(n)) {
    throw new RangeError(`Paise must be an integer, received ${n}`);
  }
  if (!Number.isSafeInteger(n)) {
    throw new RangeError(`Paise ${n} exceeds safe integer range`);
  }
  return n as Paise;
}

export function bps(n: number): Bps {
  if (!Number.isFinite(n)) {
    throw new RangeError(`Bps must be finite, received ${n}`);
  }
  return n as Bps;
}

export const ZERO = 0 as Paise;

/** ₹ (as a number, possibly fractional) → Paise, rounded half-up. */
export function rupeesToPaise(rupees: number): Paise {
  if (!Number.isFinite(rupees)) {
    throw new RangeError(`Cannot convert ${rupees} to paise`);
  }
  return paise(Math.round(rupees * 100));
}

/**
 * A rupee string as typed by a human ("1,257.50", "₹1257.5", "1257") → Paise.
 * Returns null on anything it cannot parse exactly, so callers must handle
 * bad input rather than silently receiving a zero.
 */
export function parseRupees(input: string): Paise | null {
  const cleaned = input.replace(/[₹,\s]/g, '');
  if (cleaned === '' || !/^-?\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const negative = whole!.startsWith('-');
  const wholeDigits = negative ? whole!.slice(1) : whole!;
  const fracDigits = frac.padEnd(2, '0');
  const magnitude = Number(wholeDigits) * 100 + Number(fracDigits);
  if (!Number.isSafeInteger(magnitude)) return null;
  return paise(negative ? -magnitude : magnitude);
}

export function add(...amounts: Paise[]): Paise {
  let total = 0;
  for (const a of amounts) total += a;
  return paise(total);
}

export function sub(a: Paise, b: Paise): Paise {
  return paise(a - b);
}

export function neg(a: Paise): Paise {
  return paise(-a);
}

export function abs(a: Paise): Paise {
  return paise(Math.abs(a));
}

/** Paise × integer quantity. Used for turnover: qty × price. */
export function times(amount: Paise, quantity: number): Paise {
  if (!Number.isInteger(quantity)) {
    throw new RangeError(`Quantity must be an integer, received ${quantity}`);
  }
  return paise(amount * quantity);
}

/**
 * Apply a basis-point rate and round to the nearest paise (half-up on
 * magnitude, so -0.5 rounds to -1 and 0.5 rounds to 1 — symmetric, which
 * matters when the same helper computes both debits and credits).
 *
 * Charter §10 rule 4: this is the single rounding step for a charge line.
 */
export function bpsOf(amount: Paise, rate: Bps | number): Paise {
  const exact = (amount * rate) / 10_000;
  return paise(roundHalfAwayFromZero(exact));
}

/** Apply a percentage (18 → 18%). GST is expressed as a percent, not bps. */
export function pctOf(amount: Paise, percent: number): Paise {
  const exact = (amount * percent) / 100;
  return paise(roundHalfAwayFromZero(exact));
}

function roundHalfAwayFromZero(n: number): number {
  if (Math.abs(n) > MAX_SAFE_PAISE) {
    throw new RangeError(`Charge computation overflowed: ${n}`);
  }
  return n < 0 ? -Math.round(-n) : Math.round(n);
}

export function min(a: Paise, b: Paise): Paise {
  return a <= b ? a : b;
}

export function max(a: Paise, b: Paise): Paise {
  return a >= b ? a : b;
}

/** A capped charge: `min(rate × amount, cap)`. Intraday brokerage shape. */
export function cappedBpsOf(amount: Paise, rate: Bps | number, cap: Paise): Paise {
  return min(bpsOf(amount, rate), cap);
}

/** One rupee. The unit STT and stamp duty are rounded to. */
export const RUPEE = 100 as Paise;

/**
 * Round to a multiple of `unit` — ₹1 for the statutory levies, the ₹0.05
 * tick for prices. `nearest` is half away from zero like everything else
 * here; `up` and `down` are toward +∞ and −∞ (ceil / floor). Integer
 * arithmetic throughout, so a tie is a tie and not a float artefact.
 */
export function roundToUnit(amount: Paise, unit: Paise, mode: 'nearest' | 'up' | 'down' = 'nearest'): Paise {
  if (!Number.isInteger(unit) || unit <= 0) {
    throw new RangeError(`Rounding unit must be a positive integer, received ${unit}`);
  }
  const rem = amount % unit; // carries the sign of `amount`
  const base = amount - rem; // the multiple of `unit` toward zero
  if (rem === 0) return paise(base);
  switch (mode) {
    case 'nearest':
      return paise(Math.abs(rem) * 2 >= unit ? base + Math.sign(rem) * unit : base);
    case 'up':
      return paise(rem > 0 ? base + unit : base);
    case 'down':
      return paise(rem < 0 ? base - unit : base);
  }
}

/**
 * STT and stamp duty are rounded to the nearest rupee on the contract note
 * (Zerodha's calculator does the same: `Math.round` after the paisa step).
 */
export function roundToRupee(amount: Paise): Paise {
  return roundToUnit(amount, RUPEE);
}

/** ⌈amount ÷ divisor⌉ — a lump sum spread per share, never under-allocated. */
export function divCeil(amount: Paise, divisor: number): Paise {
  if (!Number.isInteger(divisor) || divisor <= 0) {
    throw new RangeError(`Divisor must be a positive integer, received ${divisor}`);
  }
  const rem = amount % divisor;
  const quotient = (amount - rem) / divisor; // exact: a multiple over its divisor
  return paise(rem > 0 ? quotient + 1 : quotient);
}

/** amount ÷ divisor to the nearest paisa, half away from zero — an average entry price. */
export function divRound(amount: Paise, divisor: number): Paise {
  if (!Number.isInteger(divisor) || divisor <= 0) {
    throw new RangeError(`Divisor must be a positive integer, received ${divisor}`);
  }
  const rem = amount % divisor;
  const quotient = (amount - rem) / divisor;
  return paise(Math.abs(rem) * 2 >= divisor ? quotient + Math.sign(rem) : quotient);
}

/** `part` as basis points of `whole`, as a plain number. Display only — this is a ratio, not money. */
export function ratioBps(part: Paise, whole: Paise): number {
  if (whole === 0) throw new RangeError('Cannot express a ratio of zero turnover');
  return (part / whole) * 10_000;
}

// ── Storage boundary ──────────────────────────────────────────────────────
// Postgres BIGINT arrives from the driver as a string (values can exceed
// Number.MAX_SAFE_INTEGER). These are the only two functions that should
// appear at a DB read/write boundary for a money column.

export function fromDb(value: string | number | null | undefined): Paise {
  if (value === null || value === undefined) return ZERO;
  const n = typeof value === 'string' ? Number(value) : value;
  return paise(n);
}

export function toDb(value: Paise): string {
  return String(value);
}

// ── Display boundary ──────────────────────────────────────────────────────

/** "₹1,234.56" — Indian digit grouping, always two decimals. */
export function formatPaise(p: Paise): string {
  return (p / 100).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** "1,234.56" — no symbol, for table cells where the column header says ₹. */
/** Rupees with two decimals and no grouping — what a spreadsheet parses as a number. */
export function toRupeeString(p: Paise): string {
  const negative = p < 0;
  const mag = Math.abs(p);
  const whole = Math.floor(mag / 100);
  const frac = mag % 100;
  return `${negative ? '-' : ''}${whole}.${String(frac).padStart(2, '0')}`;
}

/**
 * Rupees as a plain number — for a chart's price axis and nothing else. A
 * float cannot carry money (Charter §10); this is a coordinate on a canvas.
 * Never feed the result back into arithmetic.
 */
export function toRupeeNumber(p: Paise): number {
  return p / 100;
}

export function formatPaiseBare(p: Paise): string {
  return (p / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** "+₹1,234.56" / "-₹1,234.56" — for P&L, where the sign is the point. */
export function formatSignedPaise(p: Paise): string {
  const sign = p > 0 ? '+' : p < 0 ? '-' : '';
  return `${sign}${formatPaise(abs(p))}`;
}
