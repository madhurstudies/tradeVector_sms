/**
 * The seed catalogue as pure data (Appendix D §D.6).
 *
 * A leaf module — no imports — so both the seed script and the dev-tools state
 * layer can read it without creating an import cycle through `lib/time`.
 */

/** The one password every seed user shares. Development only. */
export const SEED_PASSWORD = 'tradevector-dev-password';

export interface SeedUser {
  email: string;
  displayName: string;
  /** Opening deposit, in rupees. 0 means no deposit at all. */
  depositRupees: number;
  note: string;
}

/**
 * Each user represents a *state you need to test against*, not a person.
 *
 * The states that need positions and trades (intraday@, holdings@, bracket@,
 * analytics@, split@) arrive with the trading engine in week 3 — seeding
 * positions before the order path exists would mean writing rows by hand that
 * the real code would never produce.
 */
export const SEED_USERS = [
  {
    email: 'dev-trader@local',
    displayName: 'Dev Trader',
    depositRupees: 500_000,
    note: 'Default TV_DEV_USER target',
  },
  {
    email: 'empty@local',
    displayName: 'Empty Account',
    depositRupees: 0,
    note: 'Onboarding, empty states, zero-division in analytics',
  },
  {
    email: 'funded@local',
    displayName: 'Funded Account',
    depositRupees: 500_000,
    note: 'Order placement, fund checks',
  },
  {
    email: 'broke@local',
    displayName: 'Broke Account',
    depositRupees: 500,
    note: 'Insufficient-funds rejection',
  },
] as const satisfies readonly SeedUser[];

export type SeedUserEmail = (typeof SEED_USERS)[number]['email'];

export const SEED_USER_EMAILS: readonly SeedUserEmail[] = SEED_USERS.map((u) => u.email);

export function isSeedUserEmail(email: string): email is SeedUserEmail {
  return (SEED_USER_EMAILS as readonly string[]).includes(email);
}

/** A handful of liquid names so search and watchlists have something to find. */
export const SEED_INSTRUMENTS = [
  { symbol: 'RELIANCE', companyName: 'Reliance Industries Ltd', isin: 'INE002A01018' },
  { symbol: 'TCS', companyName: 'Tata Consultancy Services Ltd', isin: 'INE467B01029' },
  { symbol: 'HDFCBANK', companyName: 'HDFC Bank Ltd', isin: 'INE040A01034' },
  { symbol: 'INFY', companyName: 'Infosys Ltd', isin: 'INE009A01021' },
  { symbol: 'ICICIBANK', companyName: 'ICICI Bank Ltd', isin: 'INE090A01021' },
  { symbol: 'SBIN', companyName: 'State Bank of India', isin: 'INE062A01020' },
  { symbol: 'ITC', companyName: 'ITC Ltd', isin: 'INE154A01025' },
  // Was TATAMOTORS until the Nov 2025 demerger: same ISIN, new ticker — Charter §6's
  // "symbol change" case, in the seed on purpose.
  { symbol: 'TMPV', companyName: 'Tata Motors Passenger Vehicles Ltd', isin: 'INE155A01022' },
] as const;

export type SeedSymbol = (typeof SEED_INSTRUMENTS)[number]['symbol'];

/**
 * Starting prices for the fixture quote provider, in paise. Plausible September
 * 2026 levels — round enough to do charge arithmetic on by hand, which is the
 * point of a fixture.
 */
export const DEFAULT_FIXTURE_PRICES: Readonly<Record<SeedSymbol, number>> = {
  RELIANCE: 125_750, // ₹1,257.50 — the charter's worked example
  TCS: 412_000, // ₹4,120.00
  HDFCBANK: 168_500, // ₹1,685.00
  INFY: 152_000, // ₹1,520.00
  ICICIBANK: 122_500, // ₹1,225.00
  SBIN: 81_000, // ₹810.00
  ITC: 43_500, // ₹435.00
  TMPV: 40_000, // ₹400.00
};
