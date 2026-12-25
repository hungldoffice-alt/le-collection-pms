'use client';
import { FileInput } from '@/components/pms/file-input';
import { GuardButton } from '@/components/pms/guard-button';
import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { fmtDateTime, MEDIA_CATEGORY_LABEL, MEDIA_PRIVATE, type MediaCategoryCode } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { archiveMedia, reviewMedia, updateMedia } from './actions';

export type MediaRow = {
  id: string; propertyId: string; roomTypeId: string | null; category: MediaCategoryCode; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ARCHIVED';
  title: string | null; altText: string | null; mime: string; sizeBytes: number; width: number | null; height: number | null; hasThumb: boolean;
  uploadedBy: string; reviewedBy: string | null; reviewedAt: string | null; rejectReason: string | null; createdAt: string; sortOrder: number;
};
type RT = { id: string; code: string; name: string };
const STATUS_LABEL: Record<MediaRow['status'], string> = { PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Bị từ chối', ARCHIVED: 'Đã lưu trữ' };
const STATUS_TONE: Record<MediaRow['status'], string> = { PENDING: 'bg-warning/15 text-warning', APPROVED: 'bg-success/15 text-success', REJECTED: 'bg-destructive/15 text-destructive', ARCHIVED: 'bg-muted text-muted-foreground' };
const CATS = (Object.keys(MEDIA_CATEGORY_LABEL) as MediaCategoryCode[]).filter((c) => !MEDIA_PRIVATE.includes(c));
const mb = (n: number) => `${(n / 1048576).toFixed(n < 1048576 ? 2 : 1)} MB`;

/** Tải ảnh lên qua máy chủ web (/media/upload). Định dạng kiểm ở máy chủ theo nội dung tệp. */
export function UploadForm({ pid, roomTypes }: { pid: string; roomTypes: RT[] }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [cat, setCat] = useState<MediaCategoryCode>('ROOM_GALLERY');
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (!(fd.get('file') as File | null)?.size) return setMsg({ err: 'Chọn tệp' });
    for (const k of ['roomTypeId', 'title', 'altText']) if (!fd.get(k)) fd.delete(k);
    setBusy(true);
    setMsg({});
    try {
      const r = await fetch(`/media/upload?p=${encodeURIComponent(pid)}`, { method: 'POST', body: fd });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) return setMsg({ err: Array.isArray(body.message) ? body.message.join(', ') : body.message ?? 'Không tải lên được' });
      setMsg({ ok: 'Đã tải lên, chờ quản lý duyệt' });
      form.current?.reset();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <form ref={form} onSubmit={submit} className="flex flex-wrap items-end gap-2 text-sm">
      <label>Loại<select name="category" className={cn(ui.input, 'mt-1')} value={cat} onChange={(e) => setCat(e.target.value as MediaCategoryCode)}>{CATS.map((c) => <option key={c} value={c}>{MEDIA_CATEGORY_LABEL[c]}</option>)}</select></label>
      {cat === 'ROOM_GALLERY' && <label>Hạng phòng<select name="roomTypeId" className={cn(ui.input, 'mt-1')}><option value="">Chung cho cơ sở</option>{roomTypes.map((t) => <option key={t.id} value={t.id}>{t.code} · {t.name}</option>)}</select></label>}
      <label>Tên ảnh<input name="title" maxLength={200} className={cn(ui.input, 'mt-1 w-48')} /></label>
      <label>Mô tả cho khách (alt)<input name="altText" maxLength={300} className={cn(ui.input, 'mt-1 w-64')} placeholder="Phòng Deluxe hướng biển" /></label>
      <div><span className="mb-1 block">Tệp</span><FileInput name="file" accept={cat === 'ROOM_GALLERY' || cat === 'HERO' ? 'image/jpeg,image/png,image/webp' : 'image/jpeg,image/png,image/webp,application/pdf'} /></div>
      <button className={ui.primary} disabled={busy}>{busy ? 'Đang tải…' : 'Tải lên'}</button>
      {msg.err && <p role="alert" className="w-full text-destructive">{msg.err}</p>}
      {msg.ok && <p className="w-full text-success">{msg.ok}</p>}
      <p className="w-full text-xs text-muted-foreground">JPEG, PNG, WebP (thực đơn, sơ đồ, bộ nhận diện nhận thêm PDF). Ảnh trùng với ảnh đã có sẽ bị từ chối.</p>
    </form>
  );
}

function Card({ pid, m, roomTypes, canApprove }: { pid: string; m: MediaRow; roomTypes: RT[]; canApprove: boolean }) {
  const ask = useConfirm();
  const [busy, start] = useTransition();
  const [err, setErr] = useState('');
  const [reason, setReason] = useState('');
  const run = (f: () => Promise<{ error?: string }>) => start(async () => { const r = await f(); setErr(r.error ?? ''); });
  const src = `/media/file/${encodeURIComponent(pid)}/${m.id}${m.hasThumb ? '?thumb=1' : ''}`;
  const rt = roomTypes.find((t) => t.id === m.roomTypeId);
  return (
    <li className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <a href={`/media/file/${encodeURIComponent(pid)}/${m.id}`} target="_blank" rel="noreferrer" className="block aspect-[4/3] overflow-hidden rounded-md bg-muted">
        {m.mime === 'application/pdf'
          ? <span className="flex h-full items-center justify-center text-muted-foreground">Tệp PDF</span>
          // eslint-disable-next-line @next/next/no-img-element
          : <img src={src} alt={m.altText ?? m.title ?? ''} loading="lazy" className="h-full w-full object-cover" />}
      </a>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-medium">{m.title ?? MEDIA_CATEGORY_LABEL[m.category]}</span>
        <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-2xs', STATUS_TONE[m.status])}>{STATUS_LABEL[m.status]}</span>
      </div>
      <p className="text-xs text-muted-foreground">{MEDIA_CATEGORY_LABEL[m.category]}{rt && ` · ${rt.code}`} · {m.width && m.height ? `${m.width}×${m.height} · ` : ''}{mb(m.sizeBytes)}</p>
      <p className="text-2xs text-muted-foreground">{m.uploadedBy} · {fmtDateTime(m.createdAt)}{m.reviewedBy && ` · duyệt bởi ${m.reviewedBy}`}</p>
      {m.rejectReason && <p className="text-xs text-destructive">Lý do: {m.rejectReason}</p>}
      {m.status !== 'ARCHIVED' && (
        <div className="flex flex-wrap gap-1">
          {canApprove && m.status !== 'APPROVED' && <button className={ui.small} disabled={busy} onClick={() => run(() => reviewMedia(pid, m.id, 'APPROVE'))}>Duyệt</button>}
          {canApprove && m.status !== 'REJECTED' && (
            <>
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do từ chối" aria-label="Lý do từ chối" className={cn(ui.input, 'h-touch w-32 text-xs')} />
              <GuardButton className={ui.small} disabled={busy} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => run(() => reviewMedia(pid, m.id, 'REJECT', reason))}>Từ chối</GuardButton>
            </>
          )}
          <button className={ui.small} disabled={busy} onClick={() => run(() => updateMedia(pid, m.id, { sortOrder: Math.max(0, m.sortOrder - 1) }))} title="Đưa lên trước">↑</button>
          <button className={ui.small} disabled={busy} onClick={() => start(async () => { if (!(await ask({ action: 'sm.media_archive', subject: m.title ?? MEDIA_CATEGORY_LABEL[m.category] }))) return; setErr((await archiveMedia(pid, m.id)).error ?? ''); })}>Lưu trữ</button>
        </div>
      )}
      {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
    </li>
  );
}

export function MediaGrid({ pid, rows, roomTypes, canApprove }: { pid: string; rows: MediaRow[]; roomTypes: RT[]; canApprove: boolean }) {
  return <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{rows.map((m) => <Card key={m.id} pid={pid} m={m} roomTypes={roomTypes} canApprove={canApprove} />)}</ul>;
}
