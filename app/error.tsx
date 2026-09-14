'use client';

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-4 text-center">
      <p className="text-sm font-medium">Something went wrong.</p>
      <p className="max-w-sm text-xs text-muted">
        Nothing was written. Your trading record is append-only, so a failed request cannot have
        changed it.
      </p>
      <button
        type="button"
        onClick={reset}
        className="rounded-sm border border-line px-3 py-1.5 text-xs hover:bg-bg-inset"
      >
        Try again
      </button>
    </div>
  );
}
