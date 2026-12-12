'use client';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { saveReviewLinks } from './actions';

const KEYS = [['google', 'Google'], ['tripadvisor', 'Tripadvisor'], ['booking', 'Booking.com'], ['agoda', 'Agoda'], ['expedia', 'Expedia']] as const;

/** Khách chấm 4–5 sao (và giới thiệu 9–10 nếu trả lời) thấy các nút này sau khi gửi khảo sát; điểm thấp thì không, chỉ báo quản lý */
export function ReviewLinksForm({ pid, initial, canEdit }: { pid: string; initial: Record<string, string>; canEdit: boolean }) {
  const [v, setV] = useState<Record<string, string>>(initial);
  const [err, setErr] = useState<string>();
  const [ok, setOk] = useState(false);
  const [busy, start] = useTransition();
  return (
    <details className="rounded-xl border bg-card p-4 text-sm">
      <summary className="cursor-pointer font-medium">Mời khách hài lòng đánh giá công khai ({Object.values(initial).filter(Boolean).length} liên kết)</summary>
      <p className="mt-2 text-muted-foreground">Khách chấm 4–5 sao thấy nút mở trang đánh giá; khách chấm thấp không thấy, góp ý chuyển riêng cho quản lý.</p>
      <div className="mt-3 grid gap-2">
        {KEYS.map(([k, label]) => (
          <label key={k} className="grid gap-1 sm:grid-cols-[8rem_1fr] sm:items-center">{label}<input disabled={!canEdit} className={cn(ui.input)} value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} placeholder="https://" /></label>
        ))}
      </div>
      {canEdit && <button className={cn(ui.primary, 'mt-3')} disabled={busy} onClick={() => start(async () => { const r = await saveReviewLinks(pid, v); setErr(r.error); setOk(!r.error); })}>Lưu liên kết</button>}
      {ok && <p className="mt-2 text-success">Đã lưu.</p>}
      {err && <p className="mt-2 text-destructive">{err}</p>}
    </details>
  );
}
