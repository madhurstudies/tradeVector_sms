import { Card } from '@/components/ui/primitives';

/** Route-level skeleton while a page's data loads. Same shape as every page: cards with rows. */
export default function Loading() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-live="polite">
      <Card title="Loading…">
        <div className="flex flex-col gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center justify-between gap-4">
              <div className="h-3 w-40 animate-pulse rounded-sm bg-bg-inset" />
              <div className="h-3 w-24 animate-pulse rounded-sm bg-bg-inset" />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
