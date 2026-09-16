import type { Metadata } from 'next';
import Link from 'next/link';

import { OrderBookPlayground } from '@/components/help/order-book-playground';
import { Card, cx } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';

export const metadata: Metadata = { title: 'Bid, ask and the spread' };

/** A coloured word with its meaning underneath, revealed on hover or focus. */
function Word({ tone, word, children }: { tone: 'buy' | 'sell' | 'neutral'; word: string; children: React.ReactNode }) {
  const colour = tone === 'buy' ? 'text-buy border-buy/40 hover:bg-buy/10' : tone === 'sell' ? 'text-sell border-sell/40 hover:bg-sell/10' : 'text-fg border-line hover:bg-bg-inset';
  return (
    <span className="group relative inline-block">
      <span tabIndex={0} className={cx('cursor-help rounded-sm border-b-2 px-0.5 font-semibold transition-colors', colour)}>
        {word}
      </span>
      <span
        role="tooltip"
        className="pointer-events-none absolute left-0 top-full z-10 mt-1 hidden w-64 rounded-sm border border-line bg-bg-subtle px-3 py-2 text-xs font-normal leading-relaxed text-fg shadow-sm group-hover:block group-focus-within:block"
      >
        {children}
      </span>
    </span>
  );
}

function Term({ name, tone = 'neutral', example, children }: { name: string; tone?: 'buy' | 'sell' | 'neutral'; example?: string; children: React.ReactNode }) {
  const bar = tone === 'buy' ? 'border-l-buy' : tone === 'sell' ? 'border-l-sell' : 'border-l-line';
  return (
    <div className={cx('rounded-sm border border-line border-l-4 bg-bg px-3 py-2.5 transition-[transform,box-shadow] hover:-translate-y-px hover:shadow-sm', bar)}>
      <dt className="text-sm font-semibold">{name}</dt>
      <dd className="mt-1 text-sm leading-relaxed text-muted">
        {children}
        {example ? <span className="mt-1 block text-xs text-fg/80"><span className="font-medium">For example:</span> {example}</span> : null}
      </dd>
    </div>
  );
}

/** Opened from the "?" beside Bid / Ask in the trade window. Starts from nothing; no market data on it. */
export default async function Page() {
  await requireUser();

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">Bid, ask and the spread — from the very beginning</h1>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          Every price you see on a stock is really two prices, and a small gap between them. This page explains what the two prices are, why the gap exists, what it costs you, and what TradeVector does about it. The coloured words open up when you rest the pointer on them.
        </p>
      </div>

      <Card title="1 · Start at a fruit stall">
        <div className="flex flex-col gap-2 text-sm leading-relaxed">
          <p>
            Imagine a market square where people trade mangoes. Some people came to buy. Each of them has a top price in mind — &ldquo;I&apos;ll pay ₹100 a kilo, not a rupee more.&rdquo; Some people came to sell. Each of them has a bottom price — &ldquo;I won&apos;t let them go for less than ₹105.&rdquo;
          </p>
          <p>
            The highest price any buyer is willing to pay right now is called the{' '}
            <Word tone="buy" word="bid">The bid is the best price a buyer is offering at this moment. If you want to sell immediately, this is what you get.</Word>. The lowest price any seller will accept is the{' '}
            <Word tone="sell" word="ask">The ask (also called the offer) is the best price a seller is asking at this moment. If you want to buy immediately, this is what you pay.</Word>. The gap between them — ₹105 minus ₹100 — is the{' '}
            <Word tone="neutral" word="spread">The spread is ask minus bid. It is the cost of being impatient: whoever crosses it, pays it.</Word>.
          </p>
          <p>
            Nothing happens while everyone waits. A trade happens the moment somebody gives in: a buyer decides ₹105 is fine and pays the ask, or a seller decides ₹100 will do and takes the bid. That trade&apos;s price becomes the{' '}
            <Word tone="neutral" word="last traded price">The LTP — last traded price — is simply the price of the most recent completed trade. It is history, not an offer: nobody is promising to trade with you at it.</Word>{' '}
            everyone quotes afterwards. Notice it is always one side of the gap or the other, never the middle.
          </p>
        </div>
      </Card>

      <Card title="2 · The same thing with shares: the order book">
        <div className="flex flex-col gap-3 text-sm leading-relaxed">
          <p>
            An exchange is that square, with the shouting written down. Every buyer&apos;s bid and every seller&apos;s ask sits in a list called the{' '}
            <Word tone="neutral" word="order book">The order book is the live list of every resting buy order (bids) and sell order (asks) for one share, sorted by price. The best five levels on each side are what brokers show as &ldquo;market depth&rdquo;.</Word>, best prices in the middle. Below is a made-up one for a ₹100 share. Green rows are people waiting to buy; red rows are people waiting to sell. The bar shows how many shares are waiting at that price.
          </p>
          <OrderBookPlayground />
          <p className="text-muted">
            Two things the playground shows that a single price never can. First, a <span className="font-medium text-fg">market order</span> — &ldquo;fill me now at whatever it takes&rdquo; — does not get the last traded price; it gets the other side of the book. Second, a large order does not get even that: it uses up the best level and moves on to the next, so its average price drifts away from the LTP. That drift is called{' '}
            <Word tone="neutral" word="impact cost">Impact cost is how much your own order moves the price against you because it is bigger than what is waiting at the best level. Small orders in busy shares have almost none; big orders in quiet shares have a lot.</Word>.
          </p>
        </div>
      </Card>

      <Card title="3 · The words, one at a time">
        <dl className="grid gap-2 sm:grid-cols-2">
          <Term name="Bid" tone="buy" example="Best bid ₹1,256.85 means someone will buy from you right now at ₹1,256.85.">
            The best price a buyer is offering. Bids are what you sell into. Higher is better for you as a seller.
          </Term>
          <Term name="Ask (or offer)" tone="sell" example="Best ask ₹1,258.15 means someone will sell to you right now at ₹1,258.15.">
            The best price a seller is asking. Asks are what you buy from. Lower is better for you as a buyer.
          </Term>
          <Term name="Spread" example="₹1,258.15 − ₹1,256.85 = ₹1.30, about 0.1% of the price.">
            Ask minus bid. A busy share like RELIANCE has a spread of a tick or two; a thinly traded small company can have a spread of several rupees. You pay it once on the way in and once on the way out.
          </Term>
          <Term name="Last traded price (LTP)" example="The LTP is ₹1,257.50 but nobody is offering ₹1,257.50 — the bid is below it and the ask above.">
            The price of the most recent trade. It is what tickers and headlines show, and it is the one number you can never actually trade at.
          </Term>
          <Term name="Market order" example="Buy 50 at market: you get the best ask, then the next, until 50 are done.">
            &ldquo;Fill me now, at whatever the book gives.&rdquo; Certain to fill, uncertain in price. Everything in TradeVector today is a market order.
          </Term>
          <Term name="Limit order" example="Buy 50 at ₹1,255 or better: you sit in the book as a bid and wait.">
            &ldquo;Fill me only at this price or better.&rdquo; Certain in price, uncertain to fill. Your order becomes one of those green or red rows until someone crosses to meet it. Not in TradeVector yet.
          </Term>
          <Term name="Market depth" example="Kite’s depth view shows five bids and five asks, each with the shares and number of orders waiting.">
            The best few levels of the book on each side. It tells you how much can be bought or sold before the price has to move.
          </Term>
          <Term name="Liquidity" example="10 lakh shares a day: liquid. 400 shares a day: your 500-share order is the day’s whole market.">
            How much trading a share sees. The more liquid, the tighter the spread and the smaller the impact of your order.
          </Term>
          <Term name="Slippage" example="You saw ₹1,257.50, you were filled at ₹1,258.15: ₹0.65 of slippage per share.">
            The difference between the price you saw when you decided and the price you were actually filled at. Spread, impact and delay all end up inside this one number.
          </Term>
          <Term name="Tick size" example="Above ₹250 the tick is ₹0.05: ₹1,258.15 is a valid price, ₹1,258.13 is not.">
            The smallest step a price can move in. Every bid, ask and fill sits on the tick, which is why the spread can never be smaller than one tick.
          </Term>
        </dl>
      </Card>

      <Card title="4 · Why you should care">
        <div className="flex flex-col gap-2 text-sm leading-relaxed">
          <p>
            The spread is a cost, and unlike brokerage nobody sends you a bill for it. On a ₹1,257.50 share with a ₹1.30 spread, a buy-and-sell round trip costs you the whole ₹1.30 per share before a single rupee of profit: about 0.1%. That is more than the brokerage on a delivery trade at Zerodha, which is zero.
          </p>
          <p>
            On a quiet small-cap at ₹100 with a ₹2 spread, the same round trip costs 2%. A trade that &ldquo;made 1.5%&rdquo; on paper lost money. This is the second most common way simulators lie: they fill you at the last traded price, so the spread never appears in your results, and every strategy looks a little better than it is.
          </p>
        </div>
      </Card>

      <Card title="5 · What TradeVector does about it">
        <div className="flex flex-col gap-2 text-sm leading-relaxed">
          <p>
            The price feed here is about fifteen minutes behind and carries no order book — only the last traded price. So the trade window cannot show you the real bids and asks. What it does instead is honest about being a model: it builds a two-sided quote from your slippage setting (5 basis points, or 0.05%, on each side by default).
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <span className="font-semibold text-buy">Bid</span> = LTP minus the slippage, rounded <em>down</em> to the tick. A market <span className="font-medium">sell</span> fills there.
            </li>
            <li>
              <span className="font-semibold text-sell">Ask</span> = LTP plus the slippage, rounded <em>up</em> to the tick. A market <span className="font-medium">buy</span> fills there.
            </li>
            <li>The rounding always goes against you, because the real book does too. The window underlines the side your order takes.</li>
          </ul>
          <p>
            That is the &ldquo;Bid / Ask (modelled)&rdquo; line in the trade window, and the fill price directly under it is always the underlined side. Change the slippage under{' '}
            <Link href="/settings/charges" className="underline">Settings → Charges</Link> if you trade quieter shares and want a wider model. When a price source with real depth is connected, the same line switches to live numbers and the word &ldquo;modelled&rdquo; goes away.
          </p>
        </div>
      </Card>

      <p className="text-xs text-muted">
        For the rest of the trade window — product, plan, charges, journal — see <Link href="/help/trade-window" className="underline">The trade window, explained</Link>. This is paper trading: no real money, no real orders, and prices are delayed.
      </p>
    </div>
  );
}
