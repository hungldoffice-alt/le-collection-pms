'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { runNightAudit } from './actions';

export function RunAuditButton({ propertyId, ready, pendingArrivals }: { propertyId: string; ready: boolean; pendingArrivals: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (markNoShows: boolean) => {
    setBusy(true);
    setErr(null);
    const r = await runNightAudit(propertyId, markNoShows);
    setBusy(false);
    if (r.error) setErr(r.error);
    else router.refresh();
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button disabled={busy || !ready} onClick={() => run(false)}>Chốt ngày</Button>
      {pendingArrivals > 0 && (
        <Button variant="outline" disabled={busy} onClick={() => run(true)}>Chốt ngày, đánh {pendingArrivals} khách không đến là no-show</Button>
      )}
      {err && <span className="text-sm text-destructive">{err}</span>}
    </div>
  );
}
