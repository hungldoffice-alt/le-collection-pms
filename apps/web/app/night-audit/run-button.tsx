'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { API_URL } from '@/lib/api';

export function RunAuditButton({ propertyId, ready, pendingArrivals }: { propertyId: string; ready: boolean; pendingArrivals: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (markNoShows: boolean) => {
    setBusy(true);
    setErr(null);
    const r = await fetch(`${API_URL}/properties/${propertyId}/night-audit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ markNoShows }) });
    setBusy(false);
    if (!r.ok) setErr((await r.json().catch(() => ({})))?.message ?? `Lỗi ${r.status}`);
    else router.refresh();
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button disabled={busy || !ready} onClick={() => run(false)}>Chốt ngày</Button>
      {pendingArrivals > 0 && (
        <Button variant="outline" disabled={busy} onClick={() => run(true)}>Chốt ngày, đánh {pendingArrivals} khách không đến là no-show</Button>
      )}
      {err && <span className="text-sm text-red-700">{err}</span>}
    </div>
  );
}
