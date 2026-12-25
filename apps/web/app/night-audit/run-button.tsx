'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useConfirm } from '@/components/pms/confirm';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ResultTable, useLongTask } from '@/components/pms/long-task';
import { useUnsavedChanges } from '@/components/pms/unsaved';
import { vnd } from '@/lib/notice';
import { runNightAudit } from './actions';

const fmtDate = (d: string) => d.split('-').reverse().join('/');
const noShowCount = (v: unknown) => (Array.isArray(v) ? v.length : Number(v) || 0);

export function RunAuditButton({ propertyId, businessDate, ready, pendingArrivals, warningCount = 0 }: { propertyId: string; businessDate: string; ready: boolean; pendingArrivals: number; warningCount?: number }) {
  const router = useRouter();
  const ask = useConfirm();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [checked, setAck] = useState(false);
  const [open, setOpen] = useState(false);
  const [ranFor, setRanFor] = useState(businessDate);
  const task = useLongTask();
  const ack = warningCount === 0 || checked;
  // Phase 36: đang chốt ngày thì hỏi lại nếu đóng tab / tải lại trang / bấm sang màn hình khác
  useUnsavedChanges(task.state === 'running', `Kiểm toán đêm ngày ${fmtDate(businessDate)} đang chạy`);
  const run = async (markNoShows: boolean) => {
    const ok = await ask({ action: 'fo.night_audit', subject: `Ngày kinh doanh ${businessDate}`, typeToConfirm: businessDate, details: ['Ghi tiền phòng đêm nay vào folio, chuyển sang ngày kinh doanh mới. Không hoàn tác được.', ...(markNoShows ? [`Đánh ${pendingArrivals} khách chưa đến là no-show.`] : []), ...(warningCount ? [`Còn ${warningCount} cảnh báo chưa xử lý.`] : [])] });
    if (!ok) return;
    setBusy(true);
    setErr(null);
    setOpen(true);
    setRanFor(businessDate);
    const r = await task.run({
      steps: [
        { label: 'Kiểm tra khách đến, khách đi', ms: 800 },
        ...(markNoShows ? [{ label: `Đánh ${pendingArrivals} khách chưa đến là không đến`, ms: 800 }] : []),
        { label: 'Ghi tiền phòng đêm nay vào folio', ms: 2000 },
        { label: 'Khoá các khoản trong ngày, chuyển phòng sang Bẩn', ms: 1200 },
        { label: 'Ghi sổ kế toán (bút toán kiểm toán đêm)', ms: 1500 },
        { label: 'Chuyển sang ngày kinh doanh mới' },
      ],
      run: () => runNightAudit(propertyId, markNoShows),
      result: (d) => (
        <ResultTable
          rows={[
            ['Ngày kinh doanh mới', fmtDate(d.nextBusinessDate)],
            ['Chứng từ', d.voucherNo],
            ...(d.summary?.roomsOccupied != null ? [['Phòng có khách', `${d.summary.roomsOccupied}${d.summary.roomsAvailable ? ` / ${d.summary.roomsAvailable}` : ''}`] as [string, string]] : []),
            ...(d.summary?.roomChargesPosted != null ? [['Đêm phòng đã ghi', String(d.summary.roomChargesPosted)] as [string, string]] : []),
            ...(d.summary?.roomRevenueTonight ? [['Doanh thu phòng', vnd(d.summary.roomRevenueTonight)] as [string, string]] : []),
            ...(noShowCount(d.summary?.noShows) ? [['Khách không đến', String(noShowCount(d.summary?.noShows))] as [string, string]] : []),
          ]}
        />
      ),
    });
    setBusy(false);
    if (r.error) setErr(r.error);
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
        <GuardButton as={Button} disabled={busy} blocked={!ready ? 'Còn khách đến chưa nhận hoặc khách đi chưa trả. Xử lý hết danh sách tồn ở trên rồi mới chốt ngày.' : !ack && 'Tích ô đã xem cảnh báo trước khi chốt ngày.'} onClick={() => run(false)}>Chốt ngày</GuardButton>
        {pendingArrivals > 0 && (
          <GuardButton as={Button} variant="outline" className="h-auto min-h-11 max-w-full shrink whitespace-normal py-2 text-left" disabled={busy} blocked={!ack && 'Tích ô đã xem cảnh báo trước khi chốt ngày.'} onClick={() => run(true)}>Chốt ngày, đánh {pendingArrivals} khách không đến là no-show</GuardButton>
        )}
        {err && <span className="text-sm text-destructive">{err}</span>}
      </div>
      <Dialog open={open} onOpenChange={(o) => { if (task.state === 'running') return; setOpen(o); if (!o && task.state === 'done') router.refresh(); }}>
        <DialogContent className="sm:max-w-md" onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{task.state === 'done' ? 'Đã chốt ngày' : task.state === 'error' ? 'Chốt ngày không thành công' : 'Đang chốt ngày'}</DialogTitle>
            <DialogDescription>Ngày kinh doanh {fmtDate(ranFor)}</DialogDescription>
          </DialogHeader>
          {task.view}
          {task.state !== 'running' && (
            <DialogFooter>
              <Button variant={task.state === 'done' ? 'default' : 'outline'} onClick={() => { setOpen(false); if (task.state === 'done') router.refresh(); }}>Đóng</Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
