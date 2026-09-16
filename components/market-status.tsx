import { Badge } from '@/components/ui/primitives';
import { sessionLabel, type Session } from '@/lib/market/market-clock';

export function MarketStatus({ session, timeIST }: { session: Session; timeIST: string }) {
  const tone = session === 'NORMAL' ? 'open' : session === 'SQUAREOFF_WINDOW' ? 'warn' : 'neutral';

  return (
    <div className="flex items-center gap-2 whitespace-nowrap">
      <Badge tone={tone}>
        <span
          aria-hidden
          className={`inline-block size-1.5 rounded-full ${
            session === 'NORMAL' ? 'bg-profit' : 'bg-muted'
          }`}
        />
        {sessionLabel(session)}
      </Badge>
      <span className="tnum hidden text-[11px] text-muted sm:inline">{timeIST}</span>
    </div>
  );
}
