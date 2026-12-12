'use client';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addReview, approveResponse, draftResponse, markPublished, rejectResponse } from './actions';

export const SOURCES: Record<string, { label: string; scale: 5 | 10 }> = {
  GOOGLE: { label: 'Google', scale: 5 }, BOOKING: { label: 'Booking.com', scale: 10 }, AGODA: { label: 'Agoda', scale: 10 },
  EXPEDIA: { label: 'Expedia', scale: 10 }, TRIPADVISOR: { label: 'Tripadvisor', scale: 5 }, TRAVELOKA: { label: 'Traveloka', scale: 10 },
  AIRBNB: { label: 'Airbnb', scale: 5 }, SURVEY: { label: 'Khảo sát sau lưu trú', scale: 5 }, OTHER: { label: 'Khác', scale: 5 },
};

function useRun() {
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string }>, after?: () => void) => start(async () => { const r = await fn(); setErr(r.error); if (!r.error) after?.(); });
  return { err, busy, go };
}

/** Ghi tay một đánh giá từ kênh OTA / Google (chưa kết nối API kênh) */
export function AddReviewForm({ pid }: { pid: string }) {
  const init = { source: 'GOOGLE', externalId: '', rating: '', title: '', body: '', reviewerName: '', reviewedAt: '', language: 'vi' };
  const [v, setV] = useState(init);
  const { err, busy, go } = useRun();
  const bind = (k: keyof typeof v) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value }) });
  const scale = SOURCES[v.source]?.scale ?? 5;
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="grid gap-2 sm:grid-cols-4">
        <label className="text-xs">Kênh<select className={ui.input} {...bind('source')}>{Object.entries(SOURCES).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}</select></label>
        <label className="text-xs">Điểm (thang {scale})<input className={ui.input} inputMode="decimal" {...bind('rating')} /></label>
        <label className="text-xs">Ngày đánh giá<DateInput className={ui.input} {...bind('reviewedAt')} /></label>
        <label className="text-xs">Ngôn ngữ<select className={ui.input} {...bind('language')}>{['vi', 'en', 'ko', 'zh', 'ru', 'ja', 'fr', 'de', 'other'].map((l) => <option key={l}>{l}</option>)}</select></label>
        <label className="text-xs">Mã đánh giá trên kênh<input className={ui.input} {...bind('externalId')} /></label>
        <label className="text-xs">Tên hiển thị trên kênh<input className={ui.input} {...bind('reviewerName')} /></label>
        <label className="text-xs sm:col-span-2">Tiêu đề<input className={ui.input} {...bind('title')} /></label>
      </div>
      <label className="block text-xs">Nội dung<textarea className={cn(ui.input, 'min-h-20')} {...bind('body')} /></label>
      <div className="flex items-center gap-2">
        <button className={ui.primary} disabled={busy} onClick={() => go(() => addReview(pid, {
          source: v.source, scale, rating: Number(v.rating.replace(',', '.')), reviewedAt: v.reviewedAt, language: v.language, body: v.body,
          ...(v.title ? { title: v.title } : {}), ...(v.externalId ? { externalId: v.externalId } : {}), ...(v.reviewerName ? { reviewerName: v.reviewerName } : {}),
        }), () => setV(init))}>Ghi đánh giá</button>
        {err && <span className="text-destructive">{err}</span>}
      </div>
    </div>
  );
}

/** Soạn phản hồi, duyệt, đánh dấu đã đăng. Không tự đăng lên kênh: nhân viên dán phản hồi đã duyệt lên kênh rồi bấm Đã đăng. */
export function ReviewActions({ id, status, draft, canApprove, needsApproval }: { id: string; status: string; draft: string | null; canApprove: boolean; needsApproval: boolean }) {
  const [text, setText] = useState(draft ?? '');
  const [reason, setReason] = useState('');
  const { err, busy, go } = useRun();
  const editable = status !== 'PUBLISHED';
  const canPublish = status === 'APPROVED' || (status === 'DRAFT' && !needsApproval);
  return (
    <div className="space-y-2">
      {editable && <textarea className={cn(ui.input, 'min-h-16')} placeholder="Soạn phản hồi cho khách (tối thiểu 10 ký tự)" value={text} onChange={(e) => setText(e.target.value)} />}
      <div className="flex flex-wrap items-center gap-2">
        {editable && <button className={ui.small} disabled={busy} onClick={() => go(() => draftResponse(id, text))}>{needsApproval ? 'Lưu và gửi quản lý duyệt' : 'Lưu phản hồi'}</button>}
        {status === 'PENDING_MANAGER_APPROVAL' && canApprove && (
          <>
            <button className={ui.small} disabled={busy} onClick={() => go(() => approveResponse(id))}>Duyệt</button>
            <input className={cn(ui.input, 'w-56')} placeholder="Lý do trả lại" value={reason} onChange={(e) => setReason(e.target.value)} />
            <button className={ui.small} disabled={busy} onClick={() => go(() => rejectResponse(id, reason))}>Trả lại</button>
          </>
        )}
        {canPublish && <button className={ui.small} disabled={busy} onClick={() => go(() => markPublished(id))}>Đã đăng lên kênh</button>}
        {err && <span className="text-destructive">{err}</span>}
      </div>
    </div>
  );
}
