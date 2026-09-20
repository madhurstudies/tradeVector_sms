/**
 * What's new — the human-readable changelog behind the footer link. One
 * entry per release that reached production, newest first, written for the
 * trader, not the developer: what changed on the screen and in the rules,
 * never file names. Add an entry after every major push (CLAUDE.md).
 */

export interface ChangelogEntry {
  /** ISO date the release reached production. */
  date: string;
  title: string;
  notes: string[];
}

export const CHANGELOG: readonly ChangelogEntry[] = [
  {
    date: '2026-09-20',
    title: 'Your stops, targets and limits now execute on their own',
    notes: [
      'Stop loss and target are enforced. A position exits on the first bar that touches its stop (a market fill at the stop, or the bar’s open if the price gapped through) or its target (exactly at the target). It is decided on the bars, so it happens whether or not you were looking.',
      'Limit orders. Choose LMT in the trade window: the order rests for the session and fills the first time a bar reaches your price, at your price. A limit already past the market fills at once.',
      'Intraday square-off. An MIS position still open at 15:20 is closed at the 15:20 price with the broker’s ₹50 + GST penalty, like the real thing. New MIS positions are not accepted from 15:20.',
      'Corporate actions. Splits, bonuses and dividends are read from the feed for every scrip you hold, or you can record one under Settings → Corporate actions. They apply to the shares you held before the ex-date: a split rescales the position, a dividend credits Funds. A scrip that opens 25 % away from its previous close with nothing on file shows a “gap — split?” badge, and its stop is held until the action is recorded.',
      'Edit a plan. Change a position’s stop or target from its row on Positions or Holdings. Every change is recorded; lowering or removing a stop is marked as a widening in your analytics.',
      'Analytics. A new tab: net expectancy per trade, win rate, average win and loss, profit factor, the charges’ share of your gross, stop-loss adherence, revenge trades, and your equity curve — all from your closed trades.',
      'Live prices. Settings → Live prices sets how often the screen refreshes during the session (5 s to 5 min, or off), per device. The DELAYED badge now appears only when the feed is really more than two minutes behind.',
      'Every page you open during the session runs the bookkeeping check first — queued orders at the open, then stops, targets and limits on the bars so far — so a fill or an exit is on screen within a minute.',
    ],
  },
];
