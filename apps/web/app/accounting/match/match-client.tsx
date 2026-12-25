'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { approveVariance } from '../actions';

/** Quản lý ký duyệt chênh lệch: lý do ít nhất 10 ký tự, ghi nhật ký nhạy cảm; người lập hoá đơn không tự duyệt. */
export function ApproveVarianceButton({ id, self }: { id: string; self: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  if (self) return <p className="text-xs text-muted-foreground">Bạn lập hoá đơn này: nhờ quản lý khác duyệt chênh lệch.</p>;
  if (!open) return <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Duyệt chênh lệch</Button>;
  return (
    <div className="space-y-2">
      <Textarea aria-label="Lý do duyệt" placeholder="Ví dụ: NCC tăng giá theo thông báo ngày 01/12, đã đối chiếu báo giá" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <GuardButton as={Button} size="sm" disabled={pending} missing={[reason.trim().length < 10 && 'lý do (ít nhất 10 ký tự)']} onClick={() => start(async () => { const r = await approveVariance(id, reason.trim()); if (r.error) return setErr(r.error); setOpen(false); router.refresh(); })}>Duyệt, cho phép thanh toán</GuardButton>
        <Button size="sm" variant="outline" onClick={() => setOpen(false)}>Thôi</Button>
        {err && <span role="alert" className="text-xs text-destructive">{err}</span>}
      </div>
    </div>
  );
}
