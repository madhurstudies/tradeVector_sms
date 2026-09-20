/**
 * The scenario catalogue (Appendix D §D.9), made executable.
 *
 * A scenario is a named, deterministic world: which seed user you are, what
 * time it is, what things cost, and any extra database state — plus the route
 * to land on and what you should expect to see there. "Test now" on the /dev
 * page applies one; so can a curl to /dev/api; so can an integration test.
 * The same id means the same world in all three, which is what makes "it broke
 * in `account-broke`" reproducible.
 *
 * THIS FILE IS THE SOURCE OF TRUTH for §D.9. When a feature lands, its
 * scenarios are added here and flipped to `ready` — that is part of the
 * feature's definition of done (CLAUDE.md, Working agreement).
 *
 * Deterministic on purpose: no random data. ₹500 is ₹500 every time.
 */

import type { Db } from '@/lib/db';
import { type SeedSymbol, type SeedUserEmail } from '@/lib/db/seed-data';
import { itcWithoutPlan, queuedRelianceBuy, restingRelianceLimit } from '@/lib/dev/scenario-seeds';
import type { DevProvider } from '@/lib/dev/state';
import { TIME_PRESETS, type TimePreset } from '@/lib/time/presets';

export type Feature =
  | 'auth'
  | 'dashboard'
  | 'market-state'
  | 'account'
  | 'watchlist'
  | 'orders'
  | 'charges'
  | 'positions'
  | 'history'
  | 'export'
  | 'settings'
  | 'chart'
  | 'automation';

export const FEATURE_LABELS: Record<Feature, string> = {
  auth: 'Auth',
  dashboard: 'Dashboard',
  'market-state': 'Market state',
  account: 'Account state',
  watchlist: 'Watchlist',
  orders: 'Orders',
  charges: 'Charges',
  positions: 'Positions',
  history: 'Trade history',
  export: 'Export',
  settings: 'Settings',
  chart: 'Chart',
  automation: 'Stops, limits, square-off',
};

export interface SeedContext {
  userId: string;
  db: Db;
}

export interface ScenarioSetup {
  /** Seed user to act as. `null` = no dev user: the real Auth.js session path. */
  user: SeedUserEmail | null;
  /** A TIME_PRESETS key or an ISO instant with offset. Absent = system clock. */
  time?: TimePreset | string;
  provider?: DevProvider;
  /** symbol → LTP in paise, merged over DEFAULT_FIXTURE_PRICES. */
  quotes?: Partial<Record<SeedSymbol, number>>;
  /** symbol → the session's opening price in paise — what a queued order fills at. */
  dayOpens?: Partial<Record<SeedSymbol, number>>;
  /**
   * Extra database state — the "arrange" step. MUST be idempotent: applying a
   * scenario twice has to leave the same world as applying it once.
   */
  seed?: (ctx: SeedContext) => Promise<void>;
}

export interface Scenario {
  /** kebab-case, stable — it appears in URLs, tests and the banner. */
  id: string;
  title: string;
  feature: Feature;
  /** Sprint week the feature belongs to. */
  week: 1 | 2 | 3 | 4;
  /** Shown under "Now testing" on /dev. Flip as features land. */
  focus?: boolean;
  /** `not-built` scenarios are listed greyed out so the catalogue is visible now. */
  status: 'ready' | 'not-built';
  /** One line: what this sets up. */
  description: string;
  /** Where "Test now" lands. */
  route: string;
  setup: ScenarioSetup;
  /** What to look for. Rendered as a checklist on the card. */
  expect: string[];
}

/** Resolve a scenario's `time` to an ISO instant, or undefined for the system clock. */
export function resolveScenarioTime(time: ScenarioSetup['time']): string | undefined {
  if (!time) return undefined;
  if (time in TIME_PRESETS) return TIME_PRESETS[time as TimePreset];
  return time;
}

const marketState = (
  id: string,
  preset: TimePreset,
  title: string,
  expectBadge: string,
  extra: string[] = [],
): Scenario => ({
  id,
  title,
  feature: 'market-state',
  week: 1,
  status: 'ready',
  description: `funded@local · clock at ${TIME_PRESETS[preset].replace('T', ' ').slice(0, 16)} IST`,
  route: '/dashboard',
  setup: { user: 'funded@local', time: preset },
  expect: [`Header badge reads "${expectBadge}"`, ...extra],
});

export const SCENARIOS: readonly Scenario[] = [
  // ── Account state (§D.9) ────────────────────────────────────────────────
  {
    id: 'account-empty',
    title: 'Empty account',
    feature: 'account',
    week: 1,
    status: 'ready',
    description: 'empty@local · ₹0 · no ledger · mid-session',
    route: '/dashboard',
    setup: { user: 'empty@local', time: 'midSession' },
    expect: [
      'Available cash shows ₹0.00',
      'Charges paid says "no trades yet"',
      'Ledger card shows "Add virtual funds to begin"',
      'Positions and Holdings show their empty states',
    ],
  },
  {
    id: 'account-funded',
    title: 'Funded account',
    feature: 'account',
    week: 1,
    status: 'ready',
    description: 'funded@local · ₹5,00,000 · one opening deposit · mid-session',
    route: '/dashboard',
    setup: { user: 'funded@local', time: 'midSession' },
    expect: [
      'Available cash shows ₹5,00,000.00',
      'Ledger shows one DEPOSIT row, balance ₹5,00,000.00',
      'Greeting reads "Good afternoon, Funded Account"',
    ],
  },
  {
    id: 'account-broke',
    title: 'Broke account',
    feature: 'account',
    week: 1,
    status: 'ready',
    description: 'broke@local · ₹500 · the insufficient-funds user',
    route: '/dashboard',
    setup: { user: 'broke@local', time: 'midSession' },
    expect: ['Available cash shows ₹500.00', 'Ledger shows one DEPOSIT of ₹500.00'],
  },
  {
    id: 'account-exact-minus-charges',
    title: 'Exactly enough for the order, not the charges',
    feature: 'account',
    week: 3,
    status: 'ready',
    description: 'The "easy bug" from §D.9 — broke@local has ₹500; SBIN quoted at ₹499.50 so one share fits and one share plus charges does not',
    route: '/watchlist',
    setup: { user: 'broke@local', time: 'midSession', quotes: { SBIN: 49_950 } },
    expect: [
      'Add SBIN, press B, qty 1: the window shows "Short by …" under TOTAL DEBIT before you submit',
      'Submit anyway (with a thesis): rejected with an insufficient-funds message that names the charges',
      'Orders page lists the attempt as REJECTED with that reason; Funds ledger unchanged at ₹500.00',
    ],
  },

  // ── Market state (§D.9) ─────────────────────────────────────────────────
  marketState('market-pre-open', 'preOpen', 'Pre-open (09:05)', 'Pre-open', [
    'The trade window refuses to place: orders are accepted 09:15–15:30 only (v0.1 has no queue)',
  ]),
  marketState('market-just-opened', 'justOpened', 'Just opened (09:16)', 'Market open'),
  marketState('market-mid-session', 'midSession', 'Mid-session (12:30)', 'Market open'),
  marketState('market-before-squareoff', 'beforeSquareoff', 'Before square-off (15:18)', 'Market open'),
  marketState(
    'market-squareoff-window',
    'duringSquareoff',
    'Square-off window (15:22)',
    'Square-off window',
    ['Badge is the warning tone, not the open tone'],
  ),
  marketState('market-after-close', 'afterClose', 'After close (17:00)', 'Market closed'),
  marketState('market-weekend', 'weekend', 'Weekend (Sat 19 Sep)', 'Weekend'),
  marketState('market-holiday', 'holiday', 'Trading holiday (Dussehra, 20 Oct)', 'Market holiday', [
    'Proves the seeded market_holidays table is read — a weekday reading as a holiday',
    'Trading day badge reads 2026-10-20',
  ]),

  // ── Auth ────────────────────────────────────────────────────────────────
  {
    id: 'auth-login-form',
    title: 'Real login form',
    feature: 'auth',
    week: 1,
    status: 'ready',
    description: 'No dev user — the genuine Auth.js path. Password: tradevector-dev-password',
    route: '/login',
    setup: { user: null },
    expect: [
      'Wrong password → "Incorrect email or password." with no hint which was wrong',
      'FUNDED@LOCAL with the right password signs in — email is case-insensitive',
      'Lands on /dashboard as Funded Account; Sign out returns to /login',
    ],
  },

  // ── Charges (week 1) ────────────────────────────────────────────────────
  {
    id: 'charges-reference-cases',
    title: 'Charge engine vs Zerodha calculator',
    feature: 'charges',
    week: 1,
    status: 'ready',
    description: 'funded@local · the Appendix A cases as presets · every total equals zerodha.com/brokerage-calculator (its DP line is missing; add ₹15.34 on delivery sells)',
    route: '/dev?calc=1&side=BUY&product=MIS&exchange=NSE&qty=100&price=1000&exit=1010#charges',
    setup: { user: 'funded@local', time: 'midSession' },
    expect: [
      '#2 round trip 100 × ₹1,000 → ₹1,010: brokerage ₹40, STT ₹25 (not ₹25.25), total ₹82.72, net +₹917.28 — the charter figure exactly',
      '#1 intraday buy ₹1L: ₹30.34 — exch ₹3.07 is 2.97 + NSE IPFT 0.10 (charter\'s ≈ ₹30.25 predates IPFT)',
      '#8 ₹5,000 intraday: brokerage ₹1.50, NOT ₹20 — and stamp ₹0.15 rounds to ₹0; total ₹1.97',
      '#4 vs #6: the same sell with "DP already charged today" ticked is exactly ₹15.34 less',
      'Trade-window mockup 50 × ₹1,257.50 CNC: STT ₹63 · exch 1.93 · SEBI 0.06 · stamp ₹9 · GST 0.36 = ₹74.35; break-even ₹1,260.65',
      'Set price 1000 / qty 100 / CNC buy as broke@local → "Short by ₹99,618.74"',
    ],
  },

  // ── Not built yet — visible so the catalogue is complete ────────────────
  {
    id: 'watchlist-search',
    title: 'Search and add to watchlist',
    feature: 'watchlist',
    week: 2,
    focus: true,
    status: 'ready',
    description: 'funded@local · mid-session · fixture prices · search, add, reorder, remove; every price carries its source time',
    route: '/watchlist',
    setup: { user: 'funded@local', time: 'midSession' },
    expect: [
      'RELIANCE shows ₹1,257.50, a DELAYED badge, and "12:15 IST · 15 min ago" (fixture quoteTime = clock − 15 min)',
      'Type "tcs" → TCS on NSE first, then BSE; "mahindra" finds M&M by company name',
      'Type "ambalal" → AMBALALSA (BSE, group T) is listed with "CNC only" and the trade-for-trade reason',
      'Add TCS → it appears last; ↑ moves it above RELIANCE; remove works; adding TCS again says "Already on your watchlist"',
      'Price simulator: set RELIANCE to ₹1,300 on /dev → the watchlist shows ₹1,300.00 and +₹42.50 (+3.38%) on the next load',
      'Switch data to yahoo on /dev → a real price with the real exchange time; price_cache gets a row; a second load within 60 s does not call Yahoo',
    ],
  },
  {
    id: 'funds-add-withdraw',
    title: 'Funds: add, withdraw, ledger',
    feature: 'account',
    week: 2,
    focus: true,
    status: 'ready',
    description: 'funded@local · ₹5,00,000 · the two forms and the append-only ledger under them',
    route: '/funds',
    setup: { user: 'funded@local', time: 'midSession' },
    expect: [
      'Available cash ₹5,00,000.00; ledger shows the opening deposit',
      'Add 1,00,000 → balance ₹6,00,000.00; a new ledger row on top with +₹1,00,000.00 and the running balance',
      'Withdraw 7,00,000 → refused: "Only ₹6,00,000.00 available"; nothing written',
      'Withdraw 2500.50 → balance ₹5,97,499.50; ledger row −₹2,500.50',
      'Amount "abc" or 0 → a field error, the typed values kept; 1,00,00,001 → "At most ₹1,00,00,000.00 per transaction"',
      'Header cash figure on the dashboard matches after each change (layout revalidated)',
    ],
  },
  {
    id: 'order-market-buy-cnc',
    title: 'Market buy, CNC — the §13 trade window',
    feature: 'orders',
    week: 3,
    focus: true,
    status: 'ready',
    description: 'funded@local · RELIANCE at ₹1,257.50 · press B, qty 50 · the charter §13 mockup',
    route: '/watchlist',
    setup: { user: 'funded@local', time: 'midSession', quotes: { RELIANCE: 125_750 } },
    expect: [
      'Fill price ₹1,258.15 (LTP + 5 bps, rounded UP to the ₹0.05 tick); order value ₹62,907.50; slippage cost ₹32.50',
      'Charges ₹74.35: brokerage ₹0, STT ₹63 (rounded to the rupee), exchange txn + IPFT ₹1.93, SEBI ₹0.06, stamp ₹9, GST ₹0.36',
      'TOTAL DEBIT ₹62,981.85; break-even a few rupees above the fill and on the tick',
      'BUY is disabled until the thesis has 10 characters; SL 1230 / target 1310 show −2.19% / +4.17% and Risk : Reward 1 : 1.84 (from the fill ₹1,258.15, not the LTP)',
      'After BUY: green confirmation with the fill and the cash left; Orders lists it FILLED; Funds ledger shows TRADE_DEBIT −₹62,907.50 then CHARGE −₹74.35',
    ],
  },
  {
    id: 'order-round-trip-net-pnl',
    title: 'Buy, then sell — net P&L after every charge',
    feature: 'orders',
    week: 3,
    focus: true,
    status: 'ready',
    description: 'funded@local · buy 50 RELIANCE, then S on the same row, qty 50 — the week-3 gate at the engine level',
    route: '/watchlist',
    setup: { user: 'funded@local', time: 'midSession', quotes: { RELIANCE: 125_750 } },
    expect: [
      'On the SELL side the window shows "you hold 50 (CNC)" and the DP charge line ₹15.34',
      'Sell fills at ₹1,256.85 (LTP − 5 bps, rounded DOWN); NET CREDIT is order value minus charges',
      'Confirmation says "Position closed — net P&L …": (1,256.85 − 1,258.15) × 50 = −₹65.00 gross, minus ₹74.35 and the exit charges',
      'Funds: cash moved by exactly that net P&L; a second sell attempt is REJECTED with "Nothing to sell"',
    ],
  },
  {
    id: 'charges-dp-once-per-day',
    title: 'DP charged once per scrip per day',
    feature: 'charges',
    week: 3,
    status: 'ready',
    description: 'holdings@local holds 50 RELIANCE · Sell 25, then open Sell again for the rest',
    route: '/holdings',
    setup: { user: 'holdings@local', time: 'midSession', quotes: { RELIANCE: 125_750 } },
    expect: [
      'First Sell window shows DP ₹15.34 (₹13 + GST) in the charges',
      'After it fills, the row reads "DP paid today" and the second Sell window shows "DP charge (already paid today)" ₹0.00',
    ],
  },

  // ── Positions & holdings (week 3, Sat/Sun) ───────────────────────────────
  {
    id: 'holdings-open-cnc',
    title: 'Holdings screen — two CNC positions marked to the LTP',
    feature: 'positions',
    week: 3,
    focus: true,
    status: 'ready',
    description: 'holdings@local · seeded 50 RELIANCE @ ₹1,258.15 and 10 TCS @ ₹4,122.10 · prices at the fixture defaults',
    route: '/holdings',
    setup: { user: 'holdings@local', time: 'midSession' },
    expect: [
      'Two rows; the LTP equals the price the seed bought at, so P&L is exactly the slip: RELIANCE −₹32.50, TCS −₹21.00',
      '"Net if closed now" is lower than P&L on every row — that gap is the charges both ways plus the exit slip',
      'RELIANCE shows its plan: SL ₹1,230.00 (−2.19%) · target ₹1,310.00 (+4.17%)',
      'Totals row sums Invested, P&L and Net; the dashboard Holdings card shows the same two rows',
    ],
  },
  {
    id: 'holdings-sell-net-pnl',
    title: 'Sell a holding from the Holdings screen — the week-3 gate',
    feature: 'positions',
    week: 3,
    focus: true,
    status: 'ready',
    description: 'holdings@local · RELIANCE moved to ₹1,300 · Sell on the row, qty prefilled 50',
    route: '/holdings',
    setup: { user: 'holdings@local', time: 'midSession', quotes: { RELIANCE: 130_000 } },
    expect: [
      'Row shows P&L +₹2,092.50 (+3.33%), no "target reached" badge (target is 1,310); Net if closed now +₹1,902.89 — charges ₹189.61 both ways incl. DP and the slips',
      'Sell opens the window on SELL · CNC · qty 50 with an Exit reason box, Feeling now, Mistakes checkboxes and a Lesson line',
      'Fill ₹1,299.35 (LTP − 5 bps, rounded DOWN); NET CREDIT = ₹64,967.50 − charges incl. DP ₹15.34',
      'Confirmation: "Position closed — net P&L +₹… after all charges" equal to the row\'s "Net if closed now"; the row disappears; Funds cash moved by exactly that amount',
    ],
  },
  {
    id: 'positions-open-mis',
    title: 'Positions screen — one open MIS position',
    feature: 'positions',
    week: 3,
    status: 'ready',
    description: 'intraday@local · seeded 100 ITC MIS @ ₹435.25, plan SL 431 / target 441',
    route: '/positions',
    setup: { user: 'intraday@local', time: 'midSession' },
    expect: [
      'One row: ITC · 100 @ ₹435.25 · P&L −₹25.00 at the fixture LTP (the entry slip)',
      'Net if closed now includes intraday brokerage both ways (₹13.05 each, under the ₹20 cap) and STT on the sell only',
      'Close opens the window on SELL · MIS · qty 100',
    ],
  },
  {
    id: 'positions-squareoff-window',
    title: 'Square-off window warning',
    feature: 'positions',
    week: 3,
    status: 'ready',
    description: 'intraday@local · clock at 15:22 · the MIS position is still open',
    route: '/positions',
    setup: { user: 'intraday@local', time: 'duringSquareoff' },
    expect: ['Banner: "Square-off window. Anything still open at 15:30 is squared off at the 15:20 price with the broker\'s ₹50 + GST penalty"', 'Close still works (orders accepted until 15:30)'],
  },
  {
    id: 'positions-mis-not-squared-off',
    title: 'MIS left open overnight',
    feature: 'positions',
    week: 3,
    status: 'ready',
    description: 'intraday@local · clock the next morning · the position opened yesterday is still there',
    route: '/positions',
    setup: { user: 'intraday@local', time: '2026-09-16T10:00:00+05:30' },
    expect: ['Red banner: opened on an earlier trading day; the 15:40 job squares it off at that day\'s 15:20 price plus ₹50 + GST once the bars are in', 'Row carries a "not squared off" badge and is tinted; Close still fills at today\'s price', 'Opening the page during the session (or /dev → run automation now) squares it off: exit reason AUTO_SQUAREOFF, the penalty line in the breakdown'],
  },
  {
    id: 'charges-intraday-cap-binds',
    title: 'Intraday brokerage cap binds',
    feature: 'charges',
    week: 3,
    status: 'ready',
    description: 'funded@local · TCS at ₹4,120 · B, product MIS, qty 20 → 0.03% of ₹82,400 would be ₹24.72',
    route: '/watchlist',
    setup: { user: 'funded@local', time: 'midSession', quotes: { TCS: 412_000 } },
    expect: ['Brokerage shows exactly ₹20.00, not 0.03%', 'STT is ₹0 on an intraday buy (sell side only)', 'MIS is 1× in v0.1: TOTAL DEBIT is the full order value plus charges'],
  },
  {
    id: 'order-market-closed',
    title: 'Trade window after the close',
    feature: 'orders',
    week: 3,
    status: 'ready',
    description: 'funded@local · clock at 17:00 · the window opens but nothing can be placed',
    route: '/watchlist',
    setup: { user: 'funded@local', time: 'afterClose' },
    expect: ['Preview and break-even still compute', 'BUY is disabled with "Market closed — orders 09:15–15:30 IST" under Available', 'No order row is written (Orders page unchanged)'],
  },

  {
    id: 'order-queue-after-close',
    title: 'After the close, the window queues for the open',
    feature: 'orders',
    week: 3,
    focus: true,
    status: 'ready',
    description: 'funded@local · clock at 17:00 Tue · B on RELIANCE queues a market order for Wednesday 09:15',
    route: '/watchlist',
    setup: { user: 'funded@local', time: 'afterClose', quotes: { RELIANCE: 125_750 } },
    expect: [
      'Banner: "Market closed — queues for the open. Fills at the opening price on 16 Sep 2026, 09:15 IST"',
      'The preview still computes at the last price (fill ₹1,258.15 for a buy) and the button reads QUEUE BUY',
      'Thesis is still required; on submit: "Queued: BUY … will fill at the opening price on 16 Sep 2026, 09:15"',
      'Orders page: "Pending orders · 1" with the estimate, "at the open, 16 Sep 2026, 09:15", and a Cancel button; no order row yet; Funds unchanged',
      'A second queued BUY that the remaining cash cannot cover is REJECTED and recorded, with the committed amount in the reason',
    ],
  },
  {
    id: 'order-queue-fills-at-open',
    title: 'A queued order fills at the opening price',
    feature: 'orders',
    week: 3,
    focus: true,
    status: 'ready',
    description: 'funded@local · BUY 50 RELIANCE queued Tue 17:00 · clock at Wed 09:40, open ₹1,260.00, LTP ₹1,265.00 · Check now on the Orders page',
    route: '/orders',
    setup: { user: 'funded@local', time: '2026-09-16T09:40:00+05:30', quotes: { RELIANCE: 126_500 }, dayOpens: { RELIANCE: 126_000 }, seed: queuedRelianceBuy },
    expect: [
      '"Pending orders · 1" shows the request with a Check now button (the 09:35 job would have done this — and any page opened during the session runs the same check)',
      'Check now: the request becomes FILLED → order #; the order row says placed 15 Sep 2026, 17:00 and fill ₹1,260.65 (open ₹1,260.00 + 5 bps, rounded up) — not the ₹1,265 LTP',
      'Breakdown: "Quote 16 Sep 2026, 09:15:00 IST · executed 09:40 · queued after hours, filled at the open"; charges on ₹63,032.50',
      'Funds: TRADE_DEBIT ₹63,032.50 and CHARGE rows at 09:40; Holdings shows 50 RELIANCE @ ₹1,260.65 with SL 1,230 / target 1,310',
      'Check now again does nothing (idempotent); /dev/api {"action":"fill-queued"} reports filled 0',
    ],
  },
  {
    id: 'order-queue-cancel',
    title: 'Cancel a queued order before the open',
    feature: 'orders',
    week: 3,
    status: 'ready',
    description: 'funded@local · BUY 50 RELIANCE queued Tue 17:00 · clock at Tue 21:00 · Cancel on the Orders page',
    route: '/orders',
    setup: { user: 'funded@local', time: '2026-09-15T21:00:00+05:30', quotes: { RELIANCE: 125_750 }, seed: queuedRelianceBuy },
    expect: [
      'The request shows QUEUED with Cancel; no Check now (the market is shut)',
      'Cancel → CANCELLED, "Cancelled by you before the open"; no order row, Funds unchanged',
      'The cash it had committed is free again: a new queued BUY of the same size is accepted',
    ],
  },
  {
    id: 'bid-ask-modelled',
    title: 'Bid / ask as the fill model implies it',
    feature: 'orders',
    week: 3,
    status: 'ready',
    description: 'funded@local · mid-session · B on RELIANCE — the Money block shows the modelled two-sided quote and the ? explainer',
    route: '/watchlist',
    setup: { user: 'funded@local', time: 'midSession', quotes: { RELIANCE: 125_750 } },
    expect: [
      '"Bid / Ask (modelled)  ₹1,256.85 / ₹1,258.15 · spread ₹1.30" — bid is the sell fill, ask the buy fill, both on the ₹0.05 tick',
      'On BUY the ask is underlined (the side you take); switch to SELL and the bid is',
      'The ? next to it opens /help/bid-ask in a new tab: the order-book playground, hover on a level, Buy 500 / Sell 500 at market',
      'Fill price below equals the underlined side, always',
    ],
  },

  // ── Month 2: limit orders, enforced stops / targets, square-off, corporate actions ──
  {
    id: 'order-limit-resting',
    title: 'Limit order — rests for the session, or fills at once if marketable',
    feature: 'automation',
    week: 4,
    focus: true,
    status: 'ready',
    description: 'funded@local · mid-session · B on RELIANCE at ₹1,257.50 · Type LMT',
    route: '/watchlist',
    setup: { user: 'funded@local', time: 'midSession', quotes: { RELIANCE: 125_750 } },
    expect: [
      'Type LMT shows a Limit price box; at 1250 it says "rests until the price falls to it", the fill line reads "Fill price (your limit, no slippage) ₹1,250.00", slippage cost ₹0.00, button BUY LIMIT',
      'A limit off the tick (1250.02) blocks: "Limit price must be a multiple of ₹0.05 at this price"',
      'Submit at 1250 with a thesis: "Limit order resting: BUY 50 RELIANCE (CNC) at ₹1,250.00, good for the session until 15:30 today"',
      'Orders page: "Pending orders · 1" — LMT ₹1,250.00, estimate "at the limit, no slippage", fills "when the price reaches it · session of 2026-09-15", Cancel',
      'Back in the window, LMT at 1260: "past the price — fills at once"; submit → "Bought 50 RELIANCE @ ₹1,258.15 (CNC, limit)" — the market fill, because it was better than your limit; order row LIMIT at ₹1,260.00',
    ],
  },
  {
    id: 'order-limit-fills-on-bar',
    title: 'A resting limit fills on the first bar that reaches it',
    feature: 'automation',
    week: 4,
    focus: true,
    status: 'ready',
    description: 'funded@local · BUY 50 RELIANCE LIMIT ₹1,250 placed Wed 10:00 · clock Wed 12:30 with RELIANCE at ₹1,255 — the one-minute bars since 10:00 dip through the limit at 10:13',
    route: '/orders',
    setup: { user: 'funded@local', time: '2026-09-16T12:30:00+05:30', quotes: { RELIANCE: 125_500 }, seed: restingRelianceLimit },
    expect: [
      'Opening the page during the session runs the check: "Pending orders · 0" and the request reads FILLED → order #',
      'The order row: BUY · CNC · LIMIT at ₹1,250.00, fill ₹1,250.00 exactly (no slippage), placed 16 Sep 2026, 10:00',
      'Breakdown: "Bar 16 Sep 2026, 10:13:00 IST · executed 12:30 · decided on the bar, filled at the limit with no slippage" — that bar opened ₹1,250.25 and dipped to ₹1,249.50; slippage cost ₹0.00',
      'Holdings: 50 RELIANCE @ ₹1,250.00 with SL 1,230 / target 1,310; Funds: TRADE_DEBIT ₹62,500.00 + CHARGE',
      '/dev/api {"action":"automate"} again: limits 0 filled (idempotent)',
    ],
  },
  {
    id: 'automation-stop-hit',
    title: 'Stop loss hit on a bar — the position exits without you',
    feature: 'automation',
    week: 4,
    focus: true,
    status: 'ready',
    description: 'holdings@local · 50 RELIANCE @ ₹1,258.15 with SL 1,230 (bought Tue 12:30) · clock Wed 12:30 with RELIANCE at ₹1,225 — the bars since entry (Tuesday on 5-minute, Wednesday on 1-minute once the fixture has them, from 09:46) gap through the stop on Wednesday morning',
    route: '/holdings',
    setup: { user: 'holdings@local', time: '2026-09-16T12:30:00+05:30', quotes: { RELIANCE: 122_500 } },
    expect: [
      'Opening Holdings during the session runs the check and refreshes: the RELIANCE row is gone (TCS, without a plan, stays)',
      'Orders: SELL 50 RELIANCE · CNC · SL_M, trigger ₹1,230.00, fill ₹1,223.10 — the 09:46 bar opened at ₹1,223.75, through the stop, so the open is the reference, less 5 bps, rounded down to the tick; status FILLED',
      'Breakdown: "Bar 16 Sep 2026, 09:46:00 IST · executed 12:30 · stop loss hit — decided on the bar, filled like a market order"; thesis "Stop loss ₹1,230.00 hit on the 09:46 bar (high ₹1,223.85, low ₹1,223.70) — automatic exit as planned at entry"',
      'Dashboard: one closed trade, net P&L −₹1,905.48 after charges (DP ₹15.34 included); Funds shows TRADE_CREDIT ₹61,155.00 + CHARGE at 12:30',
      'Run automation again (/dev): stops 0 — nothing left to do',
    ],
  },
  {
    id: 'automation-target-hit',
    title: 'Target hit on a bar — exits at the target, no slippage',
    feature: 'automation',
    week: 4,
    status: 'ready',
    description: 'holdings@local · 50 RELIANCE with target 1,310 (bought Tue 12:30) · clock Tue 14:00 with RELIANCE at ₹1,310 — the one-minute bars since entry touch the target at 13:34',
    route: '/holdings',
    setup: { user: 'holdings@local', time: '2026-09-15T14:00:00+05:30', quotes: { RELIANCE: 131_000 } },
    expect: [
      'Opening Holdings runs the check: the RELIANCE row is gone',
      'Orders: SELL 50 RELIANCE · CNC · LIMIT at ₹1,310.00, fill ₹1,310.00 exactly — the 13:34 bar opened ₹1,307.95 and reached ₹1,310.30; slippage cost ₹0.00',
      'Breakdown: "Bar 15 Sep 2026, 13:34:00 IST · executed 14:00 · decided on the bar, filled at the limit with no slippage"; thesis "Target ₹1,310.00 hit on the 13:34 bar …"',
      'Dashboard: net P&L +₹2,434.34 after charges; the exit reason on the position is TP_HIT (Export → positions.csv)',
      'If a bar had touched both the stop and the target, the stop would have won unless the bar opened at or above the target',
    ],
  },
  {
    id: 'automation-squareoff',
    title: 'MIS left open at 15:30 — squared off at 15:20 with the penalty',
    feature: 'automation',
    week: 4,
    focus: true,
    status: 'ready',
    description: 'intraday@local · 100 ITC MIS @ ₹435.25 (Tue 12:30), stop and target removed · clock Tue 15:45 · /dev → run automation now',
    route: '/positions',
    setup: { user: 'intraday@local', time: '2026-09-15T15:45:00+05:30', quotes: { ITC: 43_500 }, seed: itcWithoutPlan },
    expect: [
      'Positions shows the ITC row after the close with "· stop widened" (the seed removed the plan, which counts); the pages do not run the check outside the session — the 15:40 job does',
      '/dev → "run automation now": "squared off 1"; Positions is empty',
      'Orders: SELL 100 ITC · MIS · MARKET, "Bar 15 Sep 2026, 15:20:00 IST · decided on the bar (auto square-off at 15:20)"; fill ₹432.90 — the 15:20 bar\'s open (₹433.15) less 5 bps, rounded down to the tick',
      'Breakdown has the extra line "Auto square-off penalty (₹50 + GST) ₹59.00" inside Total charges ₹86.94; the CHARGE ledger row says "incl. ₹59.00 square-off penalty"; net P&L −₹339.97',
      'Thesis: "Auto square-off: MIS position not closed by 15:20 on 2026-09-15 …"; exit reason AUTO_SQUAREOFF; run again → squared off 0',
      'With the seeded stop (431) still in place, the 13:00 bar would have exited it as SL_HIT instead — no penalty',
    ],
  },
  {
    id: 'positions-plan-edit',
    title: 'Edit the stop / target after entry — every change recorded',
    feature: 'automation',
    week: 4,
    status: 'ready',
    description: 'holdings@local · mid-session · "edit plan" on the RELIANCE holding (SL 1,230 / target 1,310, LTP ₹1,257.50)',
    route: '/holdings',
    setup: { user: 'holdings@local', time: 'midSession', quotes: { RELIANCE: 125_750 } },
    expect: [
      '"edit plan" under the RELIANCE row opens SL / Target / reason; SL 1240, target 1320, reason "trailing" → "Plan updated (stoploss, target) — recorded."; the row reads SL ₹1,240.00 · target ₹1,320.00',
      'SL 1220 → the row gains "· stop widened" (lowering or removing a stop is widening; Charter §15.3 adherence)',
      'SL 1300 (above the price) → "Stop loss must be below the current price"; target 1200 → "Target must be above the current price"',
      '/dev/api {"action":"inspect"} → order_modifications: one row per changed field against the entry order, old → new value, with the reason',
      'The automation evaluates the NEW plan from the next bar on: set RELIANCE to ₹1,210 and reload — the stop at 1,220 exits the position',
    ],
  },
  {
    id: 'corporate-action-split',
    title: 'Corporate action — a split rescales the position, the gap flag, dividends',
    feature: 'automation',
    week: 4,
    status: 'ready',
    description: 'holdings@local · Wed 16 Sep 12:30, the day after the seeded buy · RELIANCE opened at ₹629.00 against a ₹1,257.50 close (a 1:2 split not yet on file)',
    route: '/holdings',
    setup: { user: 'holdings@local', time: '2026-09-16T12:30:00+05:30', quotes: { RELIANCE: 62_875 }, dayOpens: { RELIANCE: 62_900 } },
    expect: [
      'The RELIANCE row shows P&L −₹31,470.00 (a 50 % "loss"; net if closed now −₹31,609.36) and a red "gap −49.98% — split?" badge (the fixture\'s previous close is ₹1,257.50) linking to Settings → Corporate actions',
      'Record: RELIANCE · Split · from 1 to 2 · ex-date today (2026-09-16; only shares held before the ex-date are entitled, so yesterday\'s buy is) → "Recorded and applied: 1 open position rescaled."',
      'Holdings: 100 RELIANCE @ ₹629.08 (cost unchanged: ₹62,907.50), SL ₹615.00 / target ₹655.00, P&L about −₹20 — the gap badge is gone (an action is on file)',
      'Settings → Corporate actions lists it: source manual, applied at 12:30; recording the same split again is refused ("already has a split on 2026-09-16 on file")',
      'Record a Dividend ₹5.50 ex-date today → Funds gains a DIVIDEND row of ₹550.00 (100 shares × ₹5.50); positions in MIS never receive one',
      'A split with "to" ≤ "from" is refused: "A split turns one share into more than one"',
    ],
  },

  // ── Month 2: the chart ───────────────────────────────────────────────────
  {
    id: 'chart-fills-on-every-timeframe',
    title: 'Chart — your fills as dots, on every timeframe',
    feature: 'chart',
    week: 4,
    focus: true,
    status: 'ready',
    description: 'holdings@local · clock Wed 16 Sep 12:30 · the seeded RELIANCE buy (Tue 12:30) as a dot on 5m, 15m, 1h, 1D, 1W, 1M; off the one-day 1m chart',
    route: '/chart',
    setup: { user: 'holdings@local', time: '2026-09-16T12:30:00+05:30', quotes: { RELIANCE: 125_750 } },
    expect: [
      'Chart tab shows RELIANCE (first watchlist scrip) with ₹1,257.50, DELAYED and the B / S buttons; "120 bars · 1 of your fills"',
      'A blue dot labelled "B 50 @ ₹1,258.15" sits on 15 Sep; hover the bar: the legend lists the fill with its IST time',
      'Switch 5m → 15m → 1h → 1W → 1M: the dot stays on the bar containing 15 Sep 12:30; on 1m (today only) it is off the left edge and the caption says "0 of your fills"',
      'Candles / Bars / Line / Area all draw; dotted line at the ₹1,258.15 average, dashed SL ₹1,230 and target ₹1,310',
      'B from the chart header opens the same trade window; after a buy, reload: a second dot and "2 of your fills"',
      'Dark theme: the chart rebuilds in the dark palette; axis times are IST',
    ],
  },
  {
    id: 'chart-dashboard-split',
    title: 'Chart — the dashboard split and every way in',
    feature: 'chart',
    week: 4,
    status: 'ready',
    description: 'holdings@local · the chart button on the dashboard opens a right-hand pane with a drag handle; the floating button and the row icons all lead to /chart',
    route: '/dashboard',
    setup: { user: 'holdings@local', time: 'midSession' },
    expect: [
      '"Chart" button top right → the dashboard shrinks to the left, the RELIANCE chart appears on the right, and the button reads "Hide chart"',
      'Drag the divider: the split follows the pointer between 30% and 75%; ← → nudge it; reload: both the open state and the split are remembered',
      'Under 1024 px the panes stack (chart below) and the handle is gone; nothing scrolls sideways at 400 px',
      'The floating chart button (bottom right, every page but /chart) and the chart icon beside every watchlist row, search hit and position row open that scrip on /chart',
    ],
  },

  // ── Week 4: record & ship ────────────────────────────────────────────────
  {
    id: 'history-filters-breakdown',
    title: 'Trade history — filters and the per-row breakdown',
    feature: 'history',
    week: 4,
    focus: true,
    status: 'ready',
    description: 'holdings@local · two seeded fills on 15 Sep · filter by day, symbol, product, side, status; open a row',
    route: '/orders?from=2026-09-15&to=2026-09-15',
    setup: { user: 'holdings@local', time: 'midSession' },
    expect: [
      'Two rows (TCS, RELIANCE) with the header line "2 fills · turnover ₹1,04,128.50 · charges ₹…"',
      'Filter symbol RELIANCE → one row; product MIS → "Nothing matches" with a Clear link; from 2026-09-16 → nothing',
      'Open "Charge breakdown & journal" on RELIANCE: reference LTP ₹1,257.50, fill ₹1,258.15 (+₹0.65 slip + tick), STT ₹63.00, Exchange txn + IPFT ₹1.93, stamp ₹9.00, total ₹74.35, profile v1; journal thesis, conviction 3/5, SL/target',
    ],
  },
  {
    id: 'export-csv',
    title: 'Export — four CSVs that open in Sheets',
    feature: 'export',
    week: 4,
    status: 'ready',
    description: 'holdings@local · trades / positions / ledger / journal',
    route: '/export',
    setup: { user: 'holdings@local', time: 'midSession' },
    expect: [
      'Row counts: trades 2, positions 2, ledger 5, journal 2',
      'Download trades.csv: opens in Sheets with no import wizard; money columns are numbers (1258.15), times read "2026-09-15 12:30:00" in the *_ist columns',
      'Every charge line is its own column; net_cash is negative on buys',
    ],
  },
  {
    id: 'settings-charge-profile',
    title: 'Settings — charge profile versions',
    feature: 'settings',
    week: 4,
    focus: true,
    status: 'ready',
    description: 'funded@local · edit rates as percentages, DP toggle, slippage · reference round trip recomputes',
    route: '/settings/charges',
    setup: { user: 'funded@local', time: 'midSession', quotes: { RELIANCE: 125_750 } },
    expect: [
      'Header reads "v1 · Zerodha defaults"; the reference round trip shows ₹82.72 "equal to Zerodha\'s calculator to the paisa"',
      'Set delivery brokerage to 0.2 and untick "Charge DP at all", save → "Saved as version 2"; header v2; the round trip line now shows a different figure vs ₹82.72',
      'Watchlist → B on RELIANCE: the preview shows brokerage on a CNC buy and (on SELL) no DP line amount',
      '"Reset to Zerodha defaults" makes v3, not an edit of v1; Orders → old fills still say "profile v1"',
    ],
  },
  {
    id: 'dashboard-five-numbers',
    title: 'Dashboard — the five numbers after a round trip',
    feature: 'dashboard',
    week: 4,
    status: 'ready',
    description: 'holdings@local · RELIANCE at ₹1,300 · sell the holding, then look at the dashboard',
    route: '/holdings',
    setup: { user: 'holdings@local', time: 'midSession', quotes: { RELIANCE: 130_000 } },
    expect: [
      'Before: Total net P&L ₹0.00, charges ₹0.00 "on closed positions; open ones count when they close", win rate —, trades 2',
      'Sell 50 RELIANCE from the row, then Dashboard: net +₹1,902.89, charges ₹157.11, "7.6% of gross P&L" (₹157.11 of ₹2,060.00), win rate 100% "1 of 1", trades 3',
    ],
  },
];

const BY_ID = new Map(SCENARIOS.map((s) => [s.id, s]));

export function getScenario(id: string): Scenario | undefined {
  return BY_ID.get(id);
}

export function scenariosByFeature(): Map<Feature, Scenario[]> {
  const out = new Map<Feature, Scenario[]>();
  for (const s of SCENARIOS) {
    const list = out.get(s.feature) ?? [];
    list.push(s);
    out.set(s.feature, list);
  }
  return out;
}

export function focusScenarios(): Scenario[] {
  return SCENARIOS.filter((s) => s.focus && s.status === 'ready');
}
