import { Badge } from '@/components/ui/primitives';
import { isDelayed, quoteAgeSeconds, type Quote } from '@/lib/market/provider';
import { formatPaise, formatSignedPaise, ratioBps, sub } from '@/lib/money';
import { formatISTTime } from '@/lib/time';

/**
 * A price, never alone. Charter §3: every quote carries its source time, and
 * a DELAYED badge once the feed is more than two minutes behind; the age is
 * computed from the SOURCE timestamp, so a cached price reads exactly as old
 * as it is.
 */
export function QuoteCell({ quote, now }: { quote: Quote | null; now: Date }) {
  if (!quote) {
    return (
      <div className="flex flex-col items-end gap-0.5">
        <span className="text-sm text-muted">—</span>
        <span className="text-[11px] text-muted">no quote</span>
      </div>
    );
  }

  const change = quote.prevClosePaise === null ? null : sub(quote.ltpPaise, quote.prevClosePaise);
  const changePct = change === null || quote.prevClosePaise === null || quote.prevClosePaise === 0 ? null : ratioBps(change, quote.prevClosePaise) / 100;
  const tone = change === null ? 'text-muted' : change > 0 ? 'text-profit' : change < 0 ? 'text-loss' : 'text-muted';
  const ageSec = quoteAgeSeconds(quote, now);
  const ageText = ageSec < 60 ? `${ageSec}s ago` : ageSec < 3600 ? `${Math.round(ageSec / 60)} min ago` : `${Math.round(ageSec / 3600)} h ago`;

  return (
    <div className="flex flex-col items-end gap-0.5">
      <span className="tnum text-sm font-medium">{formatPaise(quote.ltpPaise)}</span>
      {change !== null ? (
        <span className={`tnum text-[11px] ${tone}`}>
          {formatSignedPaise(change)} {changePct !== null ? `(${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%)` : ''}
        </span>
      ) : null}
      <span className="flex items-center gap-1 text-[10px] text-muted">
        {isDelayed(quote, now) ? <Badge tone="warn">DELAYED</Badge> : null}
        <span className="tnum" title={`Source time ${formatISTTime(quote.quoteTime)} IST · ${quote.source}`}>
          {formatISTTime(quote.quoteTime, { seconds: false })} IST · {ageText}
        </span>
      </span>
    </div>
  );
}
