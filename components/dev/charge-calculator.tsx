/**
 * Charge calculator for /dev — the engine, visible.
 *
 * A GET form: the inputs live in the URL, so a calculation is shareable and
 * the browser back button works. Nothing is written anywhere. Presets load the
 * Charter Appendix A reference cases so they can be compared against
 * Zerodha's calculator side by side.
 */

import { Badge, cx } from '@/components/ui/primitives';
import { REFERENCE_CASES, ROUND_TRIP_CASE } from '@/lib/charges/__tests__/reference-cases';
import {
  affordability,
  breakEvenPrice,
  calculateCharges,
  chargesAsBpsOfTurnover,
  estimateSlippage,
  roundTrip,
  type ChargeRates,
  type Exchange,
  type Product,
  type Side,
  type TradeLeg,
} from '@/lib/charges';
import { formatPaise, formatPaiseBare, formatSignedPaise, parseRupees, ratioBps, sub, toRupeeNumber, type Paise } from '@/lib/money';

export interface CalcInput {
  side: Side;
  product: Product;
  exchange: Exchange;
  quantity: number;
  priceRupees: string;
  dpToday: boolean;
  /** Optional exit price for a round trip. */
  exitRupees: string;
}

const DEFAULT_INPUT: CalcInput = {
  side: 'BUY',
  product: 'MIS',
  exchange: 'NSE',
  quantity: 100,
  priceRupees: '1000',
  dpToday: false,
  exitRupees: '',
};

type Search = Record<string, string | string[] | undefined>;

export function parseCalcInput(sp: Search): CalcInput | null {
  if (sp.calc !== '1') return null;
  const s = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : '');
  const side = s('side') === 'SELL' ? 'SELL' : 'BUY';
  const product = s('product') === 'CNC' ? 'CNC' : 'MIS';
  const exchange = s('exchange') === 'BSE' ? 'BSE' : 'NSE';
  const quantity = Number.parseInt(s('qty') || '0', 10);
  return {
    side,
    product,
    exchange,
    quantity: Number.isFinite(quantity) ? quantity : 0,
    priceRupees: s('price'),
    dpToday: s('dp') === '1',
    exitRupees: s('exit'),
  };
}

function presetHref(leg: TradeLeg, exit?: TradeLeg): string {
  const q = new URLSearchParams({
    calc: '1',
    side: leg.side,
    product: leg.product,
    exchange: leg.exchange,
    qty: String(leg.quantity),
    price: toRupeeNumber(leg.pricePaise).toString(),
    dp: leg.dpAlreadyChargedToday ? '1' : '0',
    exit: exit ? toRupeeNumber(exit.pricePaise).toString() : '',
  });
  return `/dev?${q}#charges`;
}

export function ChargeCalculator({
  input,
  rates,
  cashPaise,
  ratesLabel,
}: {
  input: CalcInput | null;
  rates: ChargeRates;
  cashPaise: Paise | null;
  ratesLabel: string;
}) {
  const i = input ?? DEFAULT_INPUT;

  let result: React.ReactNode = null;
  if (input) {
    result = <Result input={input} rates={rates} cashPaise={cashPaise} />;
  }

  return (
    <div id="charges" className="flex flex-col gap-4">
      <form method="GET" action="/dev" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-7">
        <input type="hidden" name="calc" value="1" />
        <Sel name="side" label="Side" value={i.side} options={['BUY', 'SELL']} />
        <Sel name="product" label="Product" value={i.product} options={['CNC', 'MIS']} />
        <Sel name="exchange" label="Exchange" value={i.exchange} options={['NSE', 'BSE']} />
        <Txt name="qty" label="Qty" value={String(i.quantity || '')} placeholder="100" />
        <Txt name="price" label="Price ₹" value={i.priceRupees} placeholder="1000.00" />
        <Txt name="exit" label="Exit ₹ (optional)" value={i.exitRupees} placeholder="round trip" />
        <div className="flex flex-col justify-end gap-1">
          <label className="flex items-center gap-1.5 text-[11px] text-muted">
            <input type="checkbox" name="dp" value="1" defaultChecked={i.dpToday} />
            DP already charged today
          </label>
          <button type="submit" className="h-8 rounded-sm bg-buy px-3 text-xs font-medium text-white hover:opacity-90">
            Calculate
          </button>
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-muted">Appendix A:</span>
        {REFERENCE_CASES.map((c) => (
          <a key={c.n} href={presetHref(c.leg)} className="rounded-sm border border-line px-2 py-0.5 text-[11px] hover:bg-bg-inset" title={c.title}>
            #{c.n}
          </a>
        ))}
        <a href={presetHref(ROUND_TRIP_CASE.entry, ROUND_TRIP_CASE.exit)} className="rounded-sm border border-line px-2 py-0.5 text-[11px] hover:bg-bg-inset" title={ROUND_TRIP_CASE.title}>
          #2 round trip
        </a>
        <span className="ml-auto text-[11px] text-muted">rates: {ratesLabel}</span>
      </div>

      {result}
    </div>
  );
}

function Result({ input, rates, cashPaise }: { input: CalcInput; rates: ChargeRates; cashPaise: Paise | null }) {
  const price = parseRupees(input.priceRupees);
  if (price === null || price <= 0) return <Err>Enter a price in rupees, e.g. 1257.50</Err>;
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) return <Err>Quantity must be a positive whole number</Err>;

  const leg: TradeLeg = {
    side: input.side,
    product: input.product,
    exchange: input.exchange,
    quantity: input.quantity,
    pricePaise: price,
    dpAlreadyChargedToday: input.dpToday,
  };

  let b;
  try {
    b = calculateCharges(leg, rates);
  } catch (e) {
    return <Err>{e instanceof Error ? e.message : String(e)}</Err>;
  }

  const exitPrice = input.exitRupees ? parseRupees(input.exitRupees) : null;
  const exitLeg: TradeLeg | null =
    exitPrice && exitPrice > 0
      ? { ...leg, side: leg.side === 'BUY' ? 'SELL' : 'BUY', pricePaise: exitPrice, dpAlreadyChargedToday: false }
      : null;
  const rt = exitLeg ? roundTrip(leg, exitLeg, rates) : null;
  const be = breakEvenPrice(leg, rates);
  const slippage = estimateSlippage(b.turnoverPaise, rates);
  const afford = cashPaise === null ? null : affordability(cashPaise, b, leg.side);

  const lines: Array<[string, Paise, string?]> = [
    ['Brokerage', b.brokeragePaise, leg.product === 'MIS' ? `min(${rates.brokerageIntraBps} bps, ${formatPaise(rates.brokerageIntraCapPaise)})` : `${rates.brokerageDelBps} bps`],
    ['STT', b.sttPaise, leg.product === 'CNC' ? `${rates.sttDeliveryBps} bps both sides → nearest ₹` : leg.side === 'SELL' ? `${rates.sttIntradaySellBps} bps sell only → nearest ₹` : 'buy side: none'],
    [`Exchange txn (${leg.exchange})`, b.exchangeTxnPaise, leg.exchange === 'BSE' ? `${rates.exchTxnBseBps} bps` : `${rates.exchTxnNseBps} bps + IPFT ${rates.ipftNseBps} bps`],
    ['SEBI fee', b.sebiFeePaise, `${rates.sebiFeeBps} bps`],
    ['Stamp duty', b.stampDutyPaise, leg.side === 'BUY' ? `${leg.product === 'CNC' ? rates.stampDelBuyBps : rates.stampIntraBuyBps} bps buy only → nearest ₹` : 'sell side: none'],
    [`GST (${rates.gstPct}%)`, b.gstPaise, 'on brokerage + exchange + SEBI'],
    ['DP charge', b.dpChargePaise, !rates.dpEnabled ? 'disabled in profile' : leg.side !== 'SELL' || leg.product !== 'CNC' ? 'delivery sells only' : input.dpToday ? 'already charged today' : `${formatPaise(rates.dpChargePaise)}${rates.dpGstApplies ? ' + GST' : ''}`],
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-sm border border-line">
        <div className="flex items-center justify-between border-b border-line px-3 py-2">
          <span className="text-xs font-medium">
            {leg.side} {leg.quantity} × {formatPaiseBare(leg.pricePaise)} · {leg.product} · {leg.exchange}
          </span>
          <span className="tnum text-xs text-muted">turnover {formatPaise(b.turnoverPaise)}</span>
        </div>
        <table className="w-full text-xs">
          <tbody>
            {lines.map(([label, v, note]) => (
              <tr key={label} className="border-b border-line/60">
                <td className="px-3 py-1.5">{label}</td>
                <td className="px-3 py-1.5 text-[11px] text-muted">{note}</td>
                <td className={cx('tnum px-3 py-1.5 text-right', v === 0 && 'text-muted')}>{formatPaiseBare(v)}</td>
              </tr>
            ))}
            <tr className="font-medium">
              <td className="px-3 py-2">Total charges</td>
              <td className="px-3 py-2 text-[11px] font-normal text-muted">{chargesAsBpsOfTurnover(b).toFixed(2)} bps of turnover</td>
              <td className="tnum px-3 py-2 text-right">{formatPaise(b.totalPaise)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-3">
        <div className="rounded-sm border border-line px-3 py-2">
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-muted">Break-even exit price</span>
            <span className="tnum text-sm font-medium">{formatPaise(be)}</span>
          </div>
          <p className="text-[11px] text-muted">
            {formatSignedPaise(sub(be, leg.pricePaise))} per share ({(ratioBps(sub(be, leg.pricePaise), leg.pricePaise) / 100).toFixed(3)}%) — covers this leg and the exit leg, DP included.
          </p>
        </div>

        <div className="rounded-sm border border-line px-3 py-2">
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-muted">Est. slippage ({rates.slippageBps} bps)</span>
            <span className="tnum text-sm">{formatPaise(slippage)}</span>
          </div>
          <p className="text-[11px] text-muted">Informational — adjusts the fill price, not a charge.</p>
        </div>

        {afford ? (
          <div className={cx('rounded-sm border px-3 py-2', afford.ok ? 'border-line' : 'border-loss/40 bg-loss/10')}>
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-muted">{leg.side === 'BUY' ? 'Total debit' : 'Cash needed'}</span>
              <span className="tnum text-sm font-medium">{formatPaise(afford.requiredPaise)}</span>
            </div>
            <p className={cx('text-[11px]', afford.ok ? 'text-muted' : 'text-loss')}>
              {afford.ok ? `Affordable — cash ${formatPaise(cashPaise!)}` : `Short by ${formatPaise(afford.shortfallPaise)} (cash ${formatPaise(cashPaise!)})`}
            </p>
          </div>
        ) : null}

        {rt && exitLeg ? (
          <div className="rounded-sm border border-line px-3 py-2">
            <div className="mb-1 flex items-center gap-2">
              <span className="text-xs text-muted">Round trip</span>
              <Badge tone={rt.netPnlPaise >= 0 ? 'open' : 'warn'}>exit {formatPaiseBare(exitLeg.pricePaise)}</Badge>
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
              <dt className="text-muted">Gross P&L</dt><dd className="tnum text-right">{formatSignedPaise(rt.grossPnlPaise)}</dd>
              <dt className="text-muted">Entry charges</dt><dd className="tnum text-right">{formatPaise(rt.entry.totalPaise)}</dd>
              <dt className="text-muted">Exit charges</dt><dd className="tnum text-right">{formatPaise(rt.exit.totalPaise)}</dd>
              <dt className="text-muted">Total charges</dt><dd className="tnum text-right">{formatPaise(rt.totalChargesPaise)}</dd>
              <dt className="font-medium">Net P&L</dt>
              <dd className={cx('tnum text-right font-medium', rt.netPnlPaise > 0 ? 'text-profit' : rt.netPnlPaise < 0 ? 'text-loss' : '')}>{formatSignedPaise(rt.netPnlPaise)}</dd>
            </dl>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Sel({ name, label, value, options }: { name: string; label: string; value: string; options: string[] }) {
  return (
    <label className="flex flex-col gap-1 text-[11px] text-muted">
      {label}
      <select name={name} defaultValue={value} className="h-8 rounded-sm border border-line bg-bg px-2 text-xs text-fg">
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}

function Txt({ name, label, value, placeholder }: { name: string; label: string; value: string; placeholder: string }) {
  return (
    <label className="flex flex-col gap-1 text-[11px] text-muted">
      {label}
      <input name={name} defaultValue={value} placeholder={placeholder} inputMode="decimal" className="tnum h-8 rounded-sm border border-line bg-bg px-2 text-xs text-fg" />
    </label>
  );
}

function Err({ children }: { children: React.ReactNode }) {
  return <p className="rounded-sm border border-loss/40 bg-loss/10 px-3 py-2 text-xs text-loss">{children}</p>;
}
