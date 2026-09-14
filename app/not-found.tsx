import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-4 text-center">
      <p className="text-sm font-medium">That page does not exist.</p>
      <Link href="/dashboard" className="text-xs text-buy hover:underline">
        Back to the dashboard
      </Link>
    </div>
  );
}
