import type { Metadata } from 'next';
import Link from 'next/link';

import { Card } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';
import { SETUP_TAGS } from '@/lib/trading/order-input';
import { SETUP_GUIDE } from '@/lib/trading/setup-guide';

export const metadata: Metadata = { title: 'The trade window, explained' };

function Term({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-line py-3 last:border-0 sm:grid-cols-[13rem_1fr] sm:gap-4">
      <dt className="text-sm font-medium">{name}</dt>
      <dd className="text-sm leading-relaxed text-muted">{children}</dd>
    </div>
  );
}

function Section({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  return (
    <Card title={title}>
      {intro ? <p className="mb-2 text-sm leading-relaxed">{intro}</p> : null}
      <dl>{children}</dl>
    </Card>
  );
}

/** One labelled paragraph inside a setup entry. */
function Aspect({ label, children }: { label: string; children: string }) {
  return (
    <p>
      <span className="font-medium text-fg">{label}.</span> {children}
    </p>
  );
}

/** Opened from the "?" in the trade window. Plain language, one entry per control, no data. */
export default async function Page() {
  await requireUser();

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">The trade window, explained</h1>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          Everything in the window exists for one of two reasons: to show you what a trade will really cost before you place it, or to record why you are placing it while you still know. This page goes through it top to bottom.
        </p>
      </div>

      <Section title="Header" intro="The instrument you clicked on, and which way you are trading it.">
        <Term name="BUY / SELL">
          Buy opens a position or adds to one you already hold. Sell closes some or all of a position you hold in the same product. In this version you cannot sell something you do not hold: short selling arrives together with intraday leverage, because they share the same margin rules.
        </Term>
        <Term name="LTP">
          The last traded price, from a delayed feed — usually about fifteen minutes behind the exchange. The line under it says when that price was recorded and how old it is. You never trade at the LTP exactly; see &ldquo;Fill price&rdquo; below.
        </Term>
        <Term name="?">This page.</Term>
      </Section>

      <Section title="Order" intro="How the order is placed.">
        <Term name="Product: CNC">
          Delivery. The shares go into your holdings and stay there until you sell them, however long that takes. Delivery trades pay STT on both the buy and the sell, stamp duty on the buy, and a DP (depository) charge on the first sell of each scrip each day.
        </Term>
        <Term name="Product: MIS">
          Intraday. A position meant to be closed the same day. Brokerage applies (0.03% of the order value, at most ₹20 per order at Zerodha&apos;s rates), STT is charged only on the sell, and there is no DP charge. A real broker squares intraday positions off automatically at about 15:20 and charges a penalty for the trouble; so does this simulator: an MIS position still open at 15:30 is closed at the 15:20 price when the day&apos;s bars are in (the 15:40 job), with ₹50 + GST added to that trade&apos;s charges, and the position&apos;s exit reason reads AUTO_SQUAREOFF. The Positions page warns you from 15:20. Intraday is 1× here — no leverage yet — so the cash needed is the same as for delivery. MIS is greyed out on trade-for-trade scrips, where exchanges permit delivery only.
        </Term>
        <Term name="Type: MKT">
          A market order fills immediately at the current price, moved slightly against you (see &ldquo;Fill price&rdquo;). After hours it queues for the next open.
        </Term>
        <Term name="Type: LMT">
          A limit order names the price you will pay (or accept) and waits for the market to come to it. A buy limit fills when the price falls to your limit, a sell limit when it rises to it — at the limit, with no slippage, which is the whole point of one. The window shows the preview at your limit and the button reads BUY LIMIT / SELL LIMIT. A limit that is already past the current price (a buy above it, a sell below it) fills at once at the better of your limit and the market fill, as a broker&apos;s would. Otherwise it rests under &ldquo;Pending orders&rdquo; on the Orders page for one session — today&apos;s until 15:30, or the next one if placed after hours — and is decided on the day&apos;s bars: the first bar whose low (for a buy) or high (for a sell) reaches the limit fills it. Unfilled at the close, it expires; cancel it any time before. Limit prices must sit on the scrip&apos;s tick.
        </Term>
        <Term name="Qty">Number of shares. Whole numbers only. On a sell, the window tells you how many you hold in that product.</Term>
        <Term name="Outside market hours">
          The window does not refuse you after 15:30, on a weekend or on a holiday; it queues the order for the next open, the way a broker&apos;s after-market order works. A banner says exactly when that is (09:15 IST on the next trading day), the button reads QUEUE BUY or QUEUE SELL, and every number below is an estimate at the last price you saw. At the open, the order fills at that session&apos;s opening price — plus the usual slippage and tick rounding — and only then are the fill, the charges and the ledger entries written. The request sits under &ldquo;Pending orders&rdquo; on the Orders page until then, with a Cancel button. Cash it will need is counted as committed, so a second queued buy cannot claim the same rupees; a sell can only queue what you hold minus what is already queued to sell. A request is good for one session: if no opening price came through that day, it expires and you queue again.
        </Term>
      </Section>

      <Section title="Plan" intro="Optional, but the most useful thing you can fill in — and, on a buy, enforced. The stop and target are recorded on the position at entry and then watched on the day's bars: the position exits on the first bar that touches either, whether or not you are looking. Editing them later is allowed from the position row, and every edit is recorded with its reason.">
        <Term name="Stop loss">
          The price at which you would accept that the idea was wrong and get out. For a buy it must be below the current price. Enforced: the first bar whose low touches the stop exits the position like a market order — at the stop, or at that bar&apos;s open if the price gapped through it, then slippage and the tick against you. Not at the stop price by magic: a gap is a gap. The Positions and Holdings pages show how far the price is from it, and the exit shows up as a SELL with &ldquo;stop loss hit&rdquo; and exit reason SL_HIT.
        </Term>
        <Term name="Target">The price at which you intend to take profit. For a buy it must be above the current price. Enforced as a limit: the first bar whose high touches it exits at the target (or better, on a gap up), with no slippage. If one bar touches both, the stop wins — unless the bar opened at or above the target, which means the target was there first.</Term>
        <Term name="Moving the stop">
          Allowed from the position row, with a reason. Raising a stop (trailing it) is fine; lowering it, or removing it, is recorded as widening — the one habit the stop-loss adherence metric is built to catch.
        </Term>
        <Term name="Risk : Reward">
          How much you stand to gain per share at the target for every rupee you stand to lose per share at the stop, measured from the fill price rather than the LTP. &ldquo;1 : 2&rdquo; means the target is twice as far away as the stop. A plan with a ratio under 1 needs to be right more often than it is wrong just to break even before charges.
        </Term>
      </Section>

      <Section title="Money" intro="This block is why the app exists. Every number is computed the same way on your screen and on the server, so what you see is what is recorded.">
        <Term name="Bid / Ask (modelled)">
          The two-sided quote the fill model implies: the bid is where a market sell fills, the ask where a market buy fills, and the gap is the spread. &ldquo;Modelled&rdquo; because the delayed feed carries no order book — the slippage setting plays the part of half the spread. The side your order takes is underlined, and the fill price below is always that side. The small ? next to it opens a from-scratch explanation of bids, asks, spreads and market depth, with an order book you can poke.
        </Term>
        <Term name="Fill price">
          The price the order will actually be filled at: the LTP moved against you by the slippage in your charge profile (5 basis points, or 0.05%, by default), then rounded to the exchange tick size — ₹0.05 for most shares, ₹0.01 below ₹250 — in the direction that costs you. Buys round up, sells round down. Real fills are almost never at the last price you saw, and a simulator that pretends otherwise flatters you.
        </Term>
        <Term name="Order value">Fill price × quantity. Charges are calculated on this, not on the LTP.</Term>
        <Term name="Slippage cost">What the fill price costs you compared with the LTP, over the whole order. Not a charge anyone bills you; a cost all the same.</Term>
        <Term name="Charges">
          Every levy on the trade, each rounded the way the contract note rounds it (STT and stamp duty to the rupee, the rest to the paisa), matched to Zerodha&apos;s published rates. Expand it to see the lines: brokerage; STT (securities transaction tax); exchange transaction charge plus, on NSE, the small investor-protection levy; SEBI turnover fee; stamp duty (buys only); GST at 18% on brokerage, exchange and SEBI charges; and on delivery sells, the DP charge, once per scrip per day. The list stays expanded the first twenty times you open the window, then collapses.
        </Term>
        <Term name="Total debit / Net credit">
          On a buy, the cash that leaves your account: order value plus charges. On a sell, the cash that arrives: order value minus charges. If your available cash does not cover a buy, the window says by how much before you submit; if you submit anyway, the attempt is recorded as rejected.
        </Term>
        <Term name="Break-even price">
          The exit price at which this trade would make exactly nothing after every charge on the way in and the way out, rounded to the tick in the safe direction. It is the single most useful number in the window: anything between the fill and this price is a loss that looks like a profit.
        </Term>
      </Section>

      <Section title="Journal, on a buy" intro="Written before the order goes through, and locked once it does. These fields cannot be filled in honestly later, which is why the thesis is required.">
        <Term name="Thesis">
          Why this trade, why now, in your own words — at least ten characters. &ldquo;Breakout above 1250 on rising volume, expecting a retest of 1310&rdquo; is a thesis. &ldquo;Looks good&rdquo; is not. Months from now, this is the only way to tell a good decision that lost money from a bad one that made money.
        </Term>
        <Term name="Setup">
          The kind of trade, from a short fixed list: breakout, pullback, reversal, trend, range, earnings, news, other. Fixed so it can be counted — later you can see which setups actually work for you, which is impossible if every trade has its own label. Each one is explained in the next section.
        </Term>
        <Term name="Conviction">
          One to five dots for how sure you are. Be honest rather than consistent — the point is to find out whether your confidence bears any relation to your results.
        </Term>
        <Term name="Feeling">
          Your state of mind at the moment of the order: calm, confident, fomo (fear of missing out), anxious, bored, revenge. Trades placed while bored or angry tend to look different in the record. Recording the feeling is the first step to noticing.
        </Term>
      </Section>

      <Section
        title="Setup, tag by tag"
        intro="What each entry in the Setup list means. Pick the one that best describes why the trade exists, not what you hope it becomes; if two seem to fit, choose the one your stop is based on. None of this is advice on what to trade — it is what the words mean, so that your record means the same thing every time."
      >
        {SETUP_TAGS.map((tag) => {
          const g = SETUP_GUIDE[tag];
          return (
            <Term key={tag} name={g.name}>
              <div className="flex flex-col gap-2">
                <Aspect label="What it looks like">{g.what}</Aspect>
                <Aspect label="Where the plan goes">{g.plan}</Aspect>
                <Aspect label="What usually goes wrong">{g.watchOut}</Aspect>
              </div>
            </Term>
          );
        })}
      </Section>

      <Section title="Journal, on a sell" intro="The other half of the story, asked for at the moment you close.">
        <Term name="Exit reason">Why you are getting out now — target met, stop hit, thesis no longer true, or simply nerves. Required, like the thesis.</Term>
        <Term name="Feeling now">Same list as on the buy. When the position closes completely, this is also stored against the original entry as the &ldquo;after&rdquo; feeling.</Term>
        <Term name="Mistakes">
          Tick any that apply: moved the stop, oversized the position, had no plan, exited early, exited late, chased the entry, traded out of revenge, ignored the stop. Nobody sees these but you. They become the most honest column in your history.
        </Term>
        <Term name="Lesson">One line you want to remember. Optional. Shown in the order history alongside the trade.</Term>
      </Section>

      <Section title="Footer">
        <Term name="Available">Cash in the account right now. Every rupee of it came through the ledger on the Funds page.</Term>
        <Term name="BUY / SELL button">
          Places the order. It stays disabled until there is a price and the thesis or exit reason is written. During market hours (09:15 to 15:30 IST on a trading day) placing an order writes the order, the fill, the charge breakdown, the position and the ledger entries in one step, so a failure part-way through leaves nothing behind. Outside them the button reads QUEUE and writes only the request; the same one-step write happens at the open.
        </Term>
      </Section>

      <p className="text-xs text-muted">
        Rates and rounding follow Zerodha&apos;s published charges; change them under <Link href="/settings/charges" className="underline">Settings → Charges</Link>. This is paper trading: no real money, no real orders, and prices are delayed.
      </p>
    </div>
  );
}
