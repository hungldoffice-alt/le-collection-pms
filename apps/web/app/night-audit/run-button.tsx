'use client';
import { useConfirm } from '@/components/pms/confirm';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { runNightAudit } from './actions';

export function RunAuditButton({ propertyId, businessDate, ready, pendingArrivals, warningCount = 0 }: { propertyId: string; businessDate: string; ready: boolean; pendingArrivals: number; warningCount?: number }) {
  const router = useRouter();
  const ask = useConfirm();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [checked, setAck] = useState(false);
  const ack = warningCount === 0 || checked;
  const run = async (markNoShows: boolean) => {
    const ok = await ask({ action: 'fo.night_audit', subject: `Ngày kinh doanh ${businessDate}`, typeToConfirm: businessDate, details: ['Ghi tiền phòng đêm nay vào folio, chuyển sang ngày kinh doanh mới. Không hoàn tác được.', ...(markNoShows ? [`Đánh ${pendingArrivals} khách chưa đến là no-show.`] : []), ...(warningCount ? [`Còn ${warningCount} cảnh báo chưa xử lý.`] : [])] });
    if (!ok) return;
    setBusy(true);
    setErr(null);
    const r = await runNightAudit(propertyId, markNoShows);
    setBusy(false);
    if (r.error) setErr(r.error);
    else router.refresh();
  };
  return (
    <div className="space-y-3">
      {warningCount > 0 && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={checked} onChange={(e) => setAck(e.target.checked)} />
          Tôi đã xem {warningCount} cảnh báo và vẫn muốn chốt ngày
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={busy || !ready || !ack} onClick={() => run(false)}>Chốt ngày</Button>
        {pendingArrivals > 0 && (
          <Button variant="outline" disabled={busy || !ack} onClick={() => run(true)}>Chốt ngày, đánh {pendingArrivals} khách không đến là no-show</Button>
        )}
        {err && <span className="text-sm text-destructive">{err}</span>}
      </div>
    </div>
  );
}
