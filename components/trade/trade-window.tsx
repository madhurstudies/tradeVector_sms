'use client';

import Link from 'next/link';
import { useActionState, useEffect, useMemo, useState } from 'react';
import { useFormStatus } from 'react-dom';

import { Badge, Button, Input, cx } from '@/components/ui/primitives';
import { EMPTY_FORM_STATE, type FormState } from '@/lib/auth/form-state';
import type { ChargeRates, Exchange, Product, Side } from '@/lib/charges/types';
import { quoteAgeSeconds, type Quote, isDelayed } from '@/lib/market/provider';
import { formatPaise, formatPaiseBare, formatSignedPaise, parseRupees, ratioBps, sub, type Paise } from '@/lib/money';
import { formatIST, formatISTTime } from '@/lib/time/ist';
import { EMOTIONS, MISTAKE_TAGS, SETUP_TAGS, THESIS_MIN, checkLimit, checkPlan, riskReward } from '@/lib/trading/order-input';
import { isMarketable } from '@/lib/trading/triggers';
import { buildOrderPreview } from '@/lib/trading/preview';

export interface TradeInstrument {
  id: number;
  symbol: string;
  exchange: Exchange;
  companyName: string;
  cnc: boolean;
  mis: boolean;
  reason: string | null;
}

export interface TradeWindowProps {
  instrument: TradeInstrument;
  quote: Quote | null;
  rates: ChargeRates;
  cashPaise: Paise;
  held: Record<Product, number>;
  /** A CNC sell of this scrip today would carry no DP line (Charter §4.3 rule 2). */
  dpAlreadyChargedToday: boolean;
  /** 09:15–15:30 on a trading day. Outside it the order is queued for `nextOpen` instead of filled. */
  acceptsOrders: boolean;
  sessionLabel: string;
  now: Date;
  /** The 09:15 IST a queued order fills at. */
  nextOpen: Date;
  initialSide: Side;
  /** Opening from a position row: its product and quantity, so the close is one click. */
  initialProduct?: Product;
  initialQuantity?: number;
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  onClose: () => void;
}

const CHARGES_SEEN_KEY = 'tv.chargesSeen';
const CHARGES_EXPANDED_UNTIL = 20;

function chargesSeenCount(): number {
  try {
    return Number(window.localStorage.getItem(CHARGES_SEEN_KEY) ?? '0') || 0;
  } catch {
    return 0;
  }
}

function Row({ label, value, tone, strong, indent }: { label: string; value: string; tone?: string; strong?: boolean; indent?: boolean }) {
  return (
    <div className={cx('flex items-baseline justify-between gap-3', indent && 'pl-3')}>
      <span className={cx('text-xs', strong ? 'font-medium text-fg' : 'text-muted')}>{label}</span>
      <span className={cx('tnum text-xs', strong && 'font-semibold', tone ?? 'text-fg')}>{value}</span>
    </div>
  );
}

function Toggle<T extends string>({ value, options, onChange, name, tone }: { value: T; options: readonly { value: T; label: string; disabled?: boolean; title?: string }[]; onChange: (v: T) => void; name: string; tone?: (v: T) => string }) {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label={name}>
      <input type="hidden" name={name} value={value} />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={o.disabled}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cx(
            'h-8 rounded-sm border px-3 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40',
            value === o.value ? (tone?.(o.value) ?? 'border-fg bg-bg-inset text-fg') : 'border-line text-muted hover:text-fg',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Submit({ side, disabled, label }: { side: Side; disabled: boolean; label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={side === 'BUY' ? 'primary' : 'danger'} disabled={disabled || pending} className="min-w-[7rem]">
      {pending ? '…' : label}
    </Button>
  );
}

/**
 * Charter §13's floating trade window. Every number below the quantity box
 * is `buildOrderPreview` — the same function the server runs at placement —
 * so what you see is what gets written, to the paisa.
 */
export function TradeWindow(props: TradeWindowProps) {
  const { instrument, quote, rates, cashPaise, held, dpAlreadyChargedToday, acceptsOrders, now, onClose } = props;
  const [state, formAction] = useActionState(props.action, EMPTY_FORM_STATE);
  const [side, setSide] = useState<Side>(props.initialSide);
  const [product, setProduct] = useState<Product>(props.initialProduct ?? 'CNC');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT'>('MARKET');
  const [limitText, setLimitText] = useState('');
  const [qtyText, setQtyText] = useState(state.values?.quantity ?? String(props.initialQuantity ?? 1));
  const [slText, setSlText] = useState('');
  const [targetText, setTargetText] = useState('');
  const [thesis, setThesis] = useState('');
  const [conviction, setConviction] = useState<number | null>(null);
  // Mounted only after a click, so the browser is there to ask (Charter §13: expanded the first 20 times).
  const [chargesOpen, setChargesOpen] = useState(() => chargesSeenCount() < CHARGES_EXPANDED_UNTIL);

  useEffect(() => {
    try {
      window.localStorage.setItem(CHARGES_SEEN_KEY, String(chargesSeenCount() + 1));
    } catch {
      // storage unavailable: the window simply stays expanded every time
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const quantity = /^\d+$/.test(qtyText.trim()) ? Number(qtyText.trim()) : 0;
  const sl = parseRupees(slText) ?? null;
  const target = parseRupees(targetText) ?? null;
  const limit = parseRupees(limitText) ?? null;
  const isLimit = orderType === 'LIMIT';
  const limitError = isLimit ? checkLimit('LIMIT', limit) : null;
  // A limit order fills at its price and pays no slippage; the preview is built at the limit.
  const marketable = isLimit && quote && limit !== null && limit > 0 ? isMarketable(side, limit, quote.ltpPaise) : false;
  const referencePaise = isLimit && limit !== null && limit > 0 ? limit : quote?.ltpPaise ?? null;

  const preview = useMemo(() => {
    if (!quote || referencePaise === null || quantity < 1 || quantity > 1_000_000) return null;
    try {
      return buildOrderPreview({ side, product, exchange: instrument.exchange, quantity, ltpPaise: referencePaise, rates: isLimit ? { ...rates, slippageBps: 0 } : rates, cashPaise, dpAlreadyChargedToday });
    } catch {
      return null;
    }
  }, [quote, referencePaise, isLimit, quantity, side, product, instrument.exchange, rates, cashPaise, dpAlreadyChargedToday]);
  // The modelled book is the market's, at the LTP with the real slippage — a limit order rests against it, it does not redefine it.
  const book = useMemo(() => {
    if (!preview) return null;
    if (!isLimit || !quote) return preview.book;
    try {
      return buildOrderPreview({ side, product, exchange: instrument.exchange, quantity, ltpPaise: quote.ltpPaise, rates, cashPaise, dpAlreadyChargedToday }).book;
    } catch {
      return preview.book;
    }
  }, [preview, isLimit, quote, side, product, instrument.exchange, quantity, rates, cashPaise, dpAlreadyChargedToday]);

  const planErrors = referencePaise !== null ? checkPlan(side, referencePaise, sl && sl > 0 ? sl : null, target && target > 0 ? target : null) : {};
  const rr = quote && preview ? riskReward(preview.fill.fillPaise, sl && sl > 0 ? sl : null, target && target > 0 ? target : null) : null;

  const change = quote?.prevClosePaise ? sub(quote.ltpPaise, quote.prevClosePaise) : null;
  const changePct = quote?.prevClosePaise && change !== null ? ratioBps(change, quote.prevClosePaise) / 100 : null;
  const heldQty = held[product];
  const thesisOk = thesis.trim().length >= THESIS_MIN;
  // A market order after hours queues for the open; a limit rests (this session, or the next) unless it is marketable now.
  const queueing = Boolean(quote) && !acceptsOrders && !isLimit;
  const resting = Boolean(quote) && isLimit && !marketable;
  const blocked = !quote ? 'No price available' : limitError ? limitError : !thesisOk ? `Thesis needs ${THESIS_MIN} characters` : null;
  const pctText = (bps: number) => `${bps >= 0 ? '+' : ''}${(bps / 100).toFixed(2)}%`;

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 md:items-center" onClick={onClose} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${side} ${instrument.symbol}`}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-sm border border-line bg-bg-subtle shadow-none md:w-[28rem] md:rounded-sm"
      >
        <form action={formAction} className="flex flex-col" noValidate>
          <input type="hidden" name="instrumentId" value={instrument.id} />
          <input type="hidden" name="conviction" value={conviction ?? ''} />

          {/* Header */}
          <div className={cx('flex items-center justify-between gap-3 border-b px-4 py-2.5', side === 'BUY' ? 'border-buy/40' : 'border-sell/40')}>
            <Toggle
              name="side"
              value={side}
              onChange={setSide}
              options={[
                { value: 'BUY', label: 'BUY' },
                { value: 'SELL', label: 'SELL' },
              ]}
              tone={(v) => (v === 'BUY' ? 'border-buy bg-buy text-white' : 'border-sell bg-sell text-white')}
            />
            <div className="min-w-0 flex-1 text-right">
              <div className="flex items-center justify-end gap-2">
                <span className="text-sm font-semibold">{instrument.symbol}</span>
                <Badge tone={instrument.exchange === 'NSE' ? 'neutral' : 'closed'}>{instrument.exchange}</Badge>
              </div>
              <p className="truncate text-[11px] text-muted">{instrument.companyName}</p>
            </div>
            <a
              href="/help/trade-window"
              target="_blank"
              rel="noopener"
              aria-label="What every field in this window means (opens in a new tab)"
              title="What every field in this window means"
              className="inline-flex h-7 w-7 items-center justify-center rounded-sm border border-line text-xs text-muted hover:text-fg"
            >
              ?
            </a>
            <button type="button" onClick={onClose} aria-label="Close" className="h-7 w-7 rounded-sm border border-line text-sm text-muted hover:text-fg">
              ✕
            </button>
          </div>

          {/* Quote */}
          <div className="border-b border-line px-4 py-2.5">
            {quote ? (
              <>
                <div className="flex items-baseline gap-2">
                  <span className="text-xs text-muted">LTP</span>
                  <span className="tnum text-base font-semibold">{formatPaise(quote.ltpPaise)}</span>
                  {change !== null && changePct !== null ? (
                    <span className={cx('tnum text-xs', change > 0 ? 'text-profit' : change < 0 ? 'text-loss' : 'text-muted')}>
                      {change > 0 ? '▲' : change < 0 ? '▼' : ''} {formatSignedPaise(change)} ({changePct >= 0 ? '+' : ''}{changePct.toFixed(2)}%)
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
                  {isDelayed(quote, now) ? <Badge tone="warn">DELAYED</Badge> : null}
                  <span className="tnum">quoted {formatISTTime(quote.quoteTime)} IST · {quoteAgeSeconds(quote, now) < 60 ? `${quoteAgeSeconds(quote, now)}s` : `${Math.round(quoteAgeSeconds(quote, now) / 60)} min`} ago · {quote.source}</span>
                </p>
              </>
            ) : (
              <p className="text-xs text-loss">No price available for {instrument.symbol}. Nothing can be filled without one.</p>
            )}
          </div>

          {queueing && !state.ok ? (
            <div className="border-b border-line bg-bg px-4 py-2.5" role="note">
              <p className="text-xs">
                <span className="font-medium">{props.sessionLabel} — queues for the open.</span>{' '}
                <span className="text-muted">
                  Fills at the opening price on <span className="tnum text-fg">{formatIST(props.nextOpen, { seconds: false })}</span>, like a broker&apos;s after-market order. The numbers below are estimates at the last price; the real ones are written at the fill. Cancel from Orders until then.
                </span>
              </p>
            </div>
          ) : null}

          {state.ok ? (
            <div className="flex flex-col gap-3 px-4 py-4">
              <p role="status" className="rounded-sm border border-profit/40 px-3 py-2 text-xs text-profit">
                {state.message}
              </p>
              <div className="flex items-center justify-between text-xs">
                <span className="flex gap-3">
                  <Link href="/orders" className="underline">Orders</Link>
                  <Link href="/funds" className="underline">Ledger</Link>
                </span>
                <Button type="button" variant="ghost" className="h-8 px-3 text-xs" onClick={onClose}>Done</Button>
              </div>
            </div>
          ) : (
            <>
              {/* Product, type, qty */}
              <div className="flex flex-col gap-3 border-b border-line px-4 py-3">
                {state.message ? (
                  <p role="alert" className="rounded-sm border border-loss/40 px-3 py-2 text-xs text-loss">{state.message}</p>
                ) : null}
                <div className="grid grid-cols-[5.5rem_1fr] items-center gap-2">
                  <span className="text-xs text-muted">Product</span>
                  <Toggle
                    name="product"
                    value={product}
                    onChange={setProduct}
                    options={[
                      { value: 'CNC', label: 'CNC', title: 'Delivery — held overnight' },
                      { value: 'MIS', label: 'MIS', disabled: !instrument.mis, title: instrument.mis ? 'Intraday — close the same day (1× in v0.1)' : instrument.reason ?? 'Not permitted' },
                    ]}
                  />
                  <span className="text-xs text-muted">Type</span>
                  <Toggle
                    name="orderType"
                    value={orderType}
                    onChange={setOrderType}
                    options={[
                      { value: 'MARKET', label: 'MKT', title: 'Fills now at the market price (after hours: at the next open)' },
                      { value: 'LIMIT', label: 'LMT', title: 'Rests until the price reaches your limit; good for the session' },
                    ]}
                  />
                  {isLimit ? (
                    <>
                      <label htmlFor="tw-limit" className="text-xs text-muted">Limit price</label>
                      <div className="flex items-center gap-2">
                        <Input id="tw-limit" name="limitPrice" inputMode="decimal" placeholder={quote ? formatPaiseBare(quote.ltpPaise) : ''} value={limitText} onChange={(e) => setLimitText(e.target.value)} className="h-9 w-32 text-right" aria-invalid={Boolean(limitError || state.errors?.limitPrice)} />
                        <span className="text-[11px] text-muted">{marketable ? 'past the price — fills at once' : resting ? `rests until ${side === 'BUY' ? 'the price falls to' : 'the price rises to'} it` : ''}</span>
                      </div>
                      {state.errors?.limitPrice ? <p className="col-span-2 text-xs text-loss">{state.errors.limitPrice}</p> : null}
                    </>
                  ) : null}
                  <label htmlFor="tw-qty" className="text-xs text-muted">Qty</label>
                  <div className="flex items-center gap-2">
                    <Input id="tw-qty" name="quantity" inputMode="numeric" value={qtyText} onChange={(e) => setQtyText(e.target.value)} className="h-9 w-32 text-right" aria-invalid={Boolean(state.errors?.quantity)} />
                    {side === 'SELL' ? <span className="text-[11px] text-muted">you hold {heldQty} ({product})</span> : null}
                  </div>
                  {state.errors?.quantity ? <p className="col-span-2 text-xs text-loss">{state.errors.quantity}</p> : null}
                  {state.errors?.product ? <p className="col-span-2 text-xs text-loss">{state.errors.product}</p> : null}
                </div>
              </div>

              {/* Plan */}
              <div className="flex flex-col gap-2 border-b border-line px-4 py-3">
                <div className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2">
                  <label htmlFor="tw-sl" className="text-xs text-muted">Stop loss</label>
                  <Input id="tw-sl" name="plannedSl" inputMode="decimal" placeholder="optional" value={slText} onChange={(e) => setSlText(e.target.value)} className="h-9 text-right" aria-invalid={Boolean(planErrors.plannedSl || state.errors?.plannedSl)} />
                  <span className="tnum w-16 text-right text-[11px] text-muted">{quote && sl && sl > 0 ? pctText(ratioBps(sub(sl, quote.ltpPaise), quote.ltpPaise)) : ''}</span>
                  <label htmlFor="tw-target" className="text-xs text-muted">Target</label>
                  <Input id="tw-target" name="plannedTarget" inputMode="decimal" placeholder="optional" value={targetText} onChange={(e) => setTargetText(e.target.value)} className="h-9 text-right" aria-invalid={Boolean(planErrors.plannedTarget || state.errors?.plannedTarget)} />
                  <span className="tnum w-16 text-right text-[11px] text-muted">{quote && target && target > 0 ? pctText(ratioBps(sub(target, quote.ltpPaise), quote.ltpPaise)) : ''}</span>
                </div>
                {planErrors.plannedSl || state.errors?.plannedSl ? <p className="text-xs text-loss">{planErrors.plannedSl ?? state.errors?.plannedSl}</p> : null}
                {planErrors.plannedTarget || state.errors?.plannedTarget ? <p className="text-xs text-loss">{planErrors.plannedTarget ?? state.errors?.plannedTarget}</p> : null}
                {rr && rr.ratio !== null ? <Row label="Risk : Reward (from the fill)" value={`1 : ${rr.ratio.toFixed(2)}`} strong /> : null}
                {side === 'BUY' && (sl || target) ? <p className="text-[11px] text-muted">Enforced: the position exits on the first bar that touches the stop (market, with slippage) or the target (at the target). Edit later from the position row — every change is recorded.</p> : null}
              </div>

              {/* Money */}
              <div className="flex flex-col gap-1.5 border-b border-line px-4 py-3">
                {preview ? (
                  <>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="flex items-center gap-1.5 text-xs text-muted">
                        Bid / Ask <span className="text-[10px]">(modelled)</span>
                        <a
                          href="/help/bid-ask"
                          target="_blank"
                          rel="noopener"
                          aria-label="What bid, ask and spread mean (opens in a new tab)"
                          title="What bid, ask and spread mean"
                          className="inline-flex h-4 w-4 items-center justify-center rounded-sm border border-line text-[10px] leading-none hover:text-fg"
                        >
                          ?
                        </a>
                      </span>
                      {book ? (
                        <span className="tnum text-xs">
                          <span className={cx('text-buy', side === 'SELL' && 'font-semibold underline decoration-dotted underline-offset-2')} title="Where a market sell fills">{formatPaise(book.bidPaise)}</span>
                          <span className="text-muted"> / </span>
                          <span className={cx('text-sell', side === 'BUY' && 'font-semibold underline decoration-dotted underline-offset-2')} title="Where a market buy fills">{formatPaise(book.askPaise)}</span>
                          <span className="text-muted"> · spread {formatPaise(book.spreadPaise)}</span>
                        </span>
                      ) : null}
                    </div>
                    <Row label={isLimit ? 'Fill price (your limit, no slippage)' : `Fill price (LTP ${side === 'BUY' ? '+' : '−'} ${rates.slippageBps} bps, on the tick)`} value={formatPaise(preview.fill.fillPaise)} />
                    <Row label="Order value" value={formatPaise(preview.turnoverPaise)} />
                    <Row label="Slippage cost" value={formatPaise(preview.slippageCostPaise)} />
                    <button type="button" onClick={() => setChargesOpen((v) => !v)} className="flex items-baseline justify-between gap-3 text-left" aria-expanded={chargesOpen}>
                      <span className="text-xs text-muted">Charges {chargesOpen ? '⌃' : '⌄'}</span>
                      <span className="tnum text-xs">{formatPaise(preview.charges.totalPaise)}</span>
                    </button>
                    {chargesOpen ? (
                      <div className="flex flex-col gap-1 text-muted">
                        <Row indent label={product === 'MIS' ? 'Brokerage (0.03%, max ₹20)' : 'Brokerage'} value={formatPaise(preview.charges.brokeragePaise)} />
                        <Row indent label={product === 'MIS' ? 'STT (0.025%, sell)' : 'STT (0.1%)'} value={formatPaise(preview.charges.sttPaise)} />
                        <Row indent label={instrument.exchange === 'NSE' ? 'Exchange txn + IPFT' : 'Exchange txn'} value={formatPaise(preview.charges.exchangeTxnPaise)} />
                        <Row indent label="SEBI fee" value={formatPaise(preview.charges.sebiFeePaise)} />
                        <Row indent label="Stamp duty" value={formatPaise(preview.charges.stampDutyPaise)} />
                        <Row indent label="GST (18%)" value={formatPaise(preview.charges.gstPaise)} />
                        {side === 'SELL' && product === 'CNC' ? (
                          <Row indent label={dpAlreadyChargedToday ? 'DP charge (already paid today)' : 'DP charge (per scrip per day)'} value={formatPaise(preview.charges.dpChargePaise)} />
                        ) : null}
                      </div>
                    ) : null}
                    <div className="mt-1 border-t border-line pt-2">
                      <Row label={side === 'BUY' ? 'TOTAL DEBIT' : 'NET CREDIT'} value={formatPaise(preview.netPaise)} strong />
                      <Row label="Break-even price" value={`${formatPaise(preview.breakEvenPaise)}  (${pctText(preview.breakEvenBps)})`} strong />
                    </div>
                    {side === 'BUY' && !preview.affordability.ok ? (
                      <p className="text-xs text-loss">Short by {formatPaise(preview.affordability.shortfallPaise)} — the order will be rejected and recorded.</p>
                    ) : null}
                    {side === 'SELL' && heldQty < quantity ? (
                      <p className="text-xs text-loss">You hold {heldQty} ({product}); selling {quantity} will be rejected. Sell-first intraday arrives with leverage.</p>
                    ) : null}
                  </>
                ) : (
                  <p className="text-xs text-muted">Enter a whole-number quantity to see the charges and break-even.</p>
                )}
              </div>

              {/* Journal — the entry half on a buy, the exit half on a sell */}
              <div className="flex flex-col gap-2 border-b border-line px-4 py-3">
                <label htmlFor="tw-thesis" className="flex items-baseline justify-between text-xs text-muted">
                  <span>{side === 'BUY' ? 'Thesis' : 'Exit reason'} <span className="text-loss">(required)</span></span>
                  <span className="tnum text-[11px]">{thesis.trim().length}/{THESIS_MIN}+</span>
                </label>
                <textarea
                  id="tw-thesis"
                  name="thesis"
                  rows={2}
                  value={thesis}
                  onChange={(e) => setThesis(e.target.value)}
                  placeholder={side === 'BUY' ? 'Why this trade, why now. Locked when the order is placed.' : 'Why now — target met, stop hit, thesis broken, or just nerves?'}
                  className="w-full rounded-sm border border-line bg-bg px-3 py-2 text-sm text-fg placeholder:text-muted/70 focus:border-buy focus:outline-none"
                  aria-invalid={Boolean(state.errors?.thesis)}
                />
                {state.errors?.thesis ? <p className="text-xs text-loss">{state.errors.thesis}</p> : null}
                <div className="grid grid-cols-2 gap-2">
                  {side === 'BUY' ? (
                    <label className="flex flex-col gap-1 text-xs text-muted">
                      Setup
                      <select name="setupTag" defaultValue="" className="h-9 rounded-sm border border-line bg-bg px-2 text-sm text-fg">
                        <option value="">—</option>
                        {SETUP_TAGS.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    {side === 'BUY' ? 'Feeling' : 'Feeling now'}
                    <select name="emotionPre" defaultValue="" className="h-9 rounded-sm border border-line bg-bg px-2 text-sm text-fg">
                      <option value="">—</option>
                      {EMOTIONS.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                </div>
                {side === 'SELL' ? (
                  <>
                    <fieldset className="flex flex-col gap-1 text-xs text-muted">
                      <legend className="mb-1">Mistakes, if any</legend>
                      <div className="flex flex-wrap gap-x-3 gap-y-1">
                        {MISTAKE_TAGS.map((t) => (
                          <label key={t} className="flex items-center gap-1">
                            <input type="checkbox" name="mistakes" value={t} className="h-3.5 w-3.5 accent-fg" />
                            {t.replace('_', ' ')}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <label htmlFor="tw-lesson" className="text-xs text-muted">Lesson (optional)</label>
                    <Input id="tw-lesson" name="lesson" maxLength={500} placeholder="One line you want to remember" className="h-9" />
                  </>
                ) : null}
                <div className={cx('flex items-center gap-2 text-xs text-muted', side === 'SELL' && 'hidden')}>
                  <span>Conviction</span>
                  <div className="flex gap-1" role="radiogroup" aria-label="Conviction 1 to 5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        role="radio"
                        aria-checked={conviction === n}
                        aria-label={`${n} of 5`}
                        onClick={() => setConviction(conviction === n ? null : n)}
                        className={cx('h-5 w-5 text-base leading-none', conviction !== null && n <= conviction ? 'text-fg' : 'text-muted/50')}
                      >
                        {conviction !== null && n <= conviction ? '●' : '○'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex flex-col">
                  <span className="text-[11px] text-muted">Available</span>
                  <span className="tnum text-sm font-medium">{formatPaise(cashPaise)}</span>
                  {blocked ? (
                    <span className="text-[11px] text-muted">{blocked}</span>
                  ) : queueing ? (
                    <span className="text-[11px] text-muted">Fills at the open, {formatIST(props.nextOpen, { seconds: false })}</span>
                  ) : resting ? (
                    <span className="text-[11px] text-muted">Rests {acceptsOrders ? 'until 15:30 today' : `from the open, ${formatIST(props.nextOpen, { seconds: false })}`}</span>
                  ) : null}
                </div>
                <Submit side={side} disabled={blocked !== null} label={queueing ? `QUEUE ${side}` : resting ? `${side} LIMIT` : side} />
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
