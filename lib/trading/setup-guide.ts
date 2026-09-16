/**
 * What each setup tag means, in plain words, for the help page behind the
 * trade window's "?". Keyed by `SetupTag` so adding a tag without writing its
 * entry is a type error, and `setup-guide.test.ts` checks every entry reads
 * as a full explanation rather than a placeholder.
 *
 * Each entry answers three questions a first-time user asks: what does this
 * setup look like, where does the plan (stop and target) usually go, and
 * what is the classic way it goes wrong.
 */

import type { SetupTag } from '@/lib/trading/order-input';

export type SetupGuideEntry = {
  /** Display name, capitalised. */
  name: string;
  /** What the setup is — what you would see on the chart. */
  what: string;
  /** Where the stop and target usually sit for this kind of trade. */
  plan: string;
  /** The way this setup most often goes wrong. */
  watchOut: string;
};

export const SETUP_GUIDE: Record<SetupTag, SetupGuideEntry> = {
  breakout: {
    name: 'Breakout',
    what:
      'The price pushes through a level it had been failing to get past — a recent high, the top of a range, a round number like ₹1,250 — usually with more volume than on an ordinary day. The idea is that the sellers who kept turning it back at that level are done, and with them out of the way the price has room to travel.',
    plan:
      'The stop goes just back below the level that was broken: if the price falls back inside, the breakout has failed and the reason for the trade is gone. The target is often the next level above, or the height of the range it broke out of, measured upward from the breakout point.',
    watchOut:
      'Buying late. By the time a breakout is obvious, the price may already be well above the level, which puts the stop far away and the risk : reward under 1. A breakout on thin volume that fades by the afternoon is the other classic; that is a false breakout, and the stop is what limits the damage.',
  },
  pullback: {
    name: 'Pullback',
    what:
      'A stock that has been rising takes a breather — dips for a few hours or days to a moving average, a level it broke out from earlier, or a round number — and then holds there. You are buying a dip in a stock that is still going up, at a better price than chasing it would have given.',
    plan:
      'The stop sits under the low of the dip. The target is usually the recent high at first, and beyond it if the trend continues. Because the entry is nearer the stop than a breakout entry is, the risk : reward tends to be better.',
    watchOut:
      'Mistaking the start of a decline for a pullback. The tell is whether the dip holds where it should have; if it slices through the level and keeps going, that was not a pullback, and the stop is there to say so. Waiting for the price to actually turn up from the level, rather than buying while it is still falling, avoids most of these.',
  },
  reversal: {
    name: 'Reversal',
    what:
      'A bet that a move has run out of steam and the direction is about to change: a stock that has fallen for weeks drops sharply one morning and then closes strong; or it makes a low, bounces, and comes back to test the same low without going through. You are trading against the direction the price has been going, which is why this is the hardest of the setups.',
    plan:
      'The stop goes below the low the reversal is built on. If that low breaks, the fall was not over. Targets are usually modest — the first level of resistance above — because a reversal has to fight the existing trend the whole way.',
    watchOut:
      'Being early. A stock that has fallen a lot can keep falling, and each bounce along the way looks like the turn. Waiting for the price to prove it (a higher low, a close back above the level) costs a little of the move and saves a great deal of pain. Size these smaller than your other trades.',
  },
  trend: {
    name: 'Trend',
    what:
      'Riding a direction that is already established: higher highs and higher lows over weeks or months, the price above its longer moving averages. There is no particular level that triggers the entry; the thesis is simply that the trend is intact and you want to be on it. Usually a delivery trade held for weeks.',
    plan:
      'The stop is wider than in the other setups — below the last meaningful low, or below a longer-term average — because a trend trade has to survive normal dips. The target is often open-ended: hold while the trend holds, and write down in the thesis what would tell you it has ended.',
    watchOut:
      'Getting out at the first dip, which turns a months-long move into a week-long trade; or the opposite, holding through the end of the trend because the thesis never said what its end would look like. Trends also make charges look small; they are not zero, and the break-even price still applies.',
  },
  range: {
    name: 'Range',
    what:
      'A stock bouncing between a floor and a ceiling for a while, going nowhere overall. Buy near the floor, sell near the ceiling, repeat while it lasts. The moves are small and fairly predictable, which is the appeal.',
    plan:
      'The stop goes just below the floor; the target just under the ceiling. Because the expected move is small, check the break-even price against it before placing the order — on a short range, charges and slippage can eat most of the profit.',
    watchOut:
      'Buying at the floor just as it gives way. A range ends with a break in one direction, and half the time that direction is down; the trade at the floor then becomes a breakdown trade you did not intend. The stop below the floor is what keeps that a small loss.',
  },
  earnings: {
    name: 'Earnings',
    what:
      'A trade built around quarterly results: taking a position before the numbers in the expectation of a beat or a miss, or reacting after them to the figures and the guidance. The move around results can be several times a normal day, in either direction.',
    plan:
      'A stop still belongs in the plan, but be honest with yourself: a result can gap the price straight past it at the open, so the loss can be larger than the stop implies. The position size, not the stop, is the real risk control here. Targets are usually the level the results should justify.',
    watchOut:
      'Sizing it like a normal trade. This is the setup where the "oversized" mistake shows up most. Also, in this simulator prices are around fifteen minutes delayed, and the first fifteen minutes after a result is when most of the move happens — the LTP you see after a result may not be the price you would really get.',
  },
  news: {
    name: 'News',
    what:
      'A specific event other than results: a large order win, a regulatory ruling, inclusion in an index, a block deal, a change of management, a policy announcement. The trade is a view on what that news is worth and whether the price has already reflected it.',
    plan:
      'The stop is usually the price level from before the news, on the reasoning that if the price goes all the way back, the market has decided the news did not matter. The target depends on the news, so write it down: "expect ₹1,310 once the order value is understood" is a plan, "should go up" is not.',
    watchOut:
      'Trading stale news. Fifteen minutes is a long time after an announcement, and the delayed LTP may already be behind the real price. Also write down what the news actually was in the thesis; by the time you review the trade, you will not remember, and a "news" tag on its own explains nothing.',
  },
  other: {
    name: 'Other',
    what:
      'Anything that does not fit the seven above: a dividend capture, a pairs idea, a tip from a friend, an experiment. Use it freely when it is true.',
    plan: 'Whatever your reason implies — but it should still imply one. A stop and a target are always worth writing down, even for an experiment.',
    watchOut:
      'If "other" becomes your most common tag, one of two things is happening: the list is missing a setup you actually trade (ask for it to be added), or the trades do not have a clear reason — which the thesis field will already be telling you.',
  },
};
