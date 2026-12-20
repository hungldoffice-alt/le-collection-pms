'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { fmtDateTime } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { playChime } from '@/components/pms/chime';
import { useRealtime } from '@/lib/realtime';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { departureCheck, hkSocketTicket } from './actions';

export type PendingInspection = { reservationId: string; code: string; roomId: string; number: string; requestedAt: string; requestedBy: string | null };
type Item = { kind: 'MINIBAR' | 'DAMAGE'; description: string; gross: string };

/**
 * Phase 90: yêu cầu kiểm phòng khi khách trả phòng. Lễ tân bấm "Gọi kiểm phòng" là màn hình này nhận ngay (sự kiện
 * CHECKOUT_INSPECTION_REQUEST, có chuông). Một chạm "Không dùng gì", hoặc kê minibar / hư hỏng (ảnh chứng minh tuỳ chọn).
 */
export function CheckoutInspections({ pid, items, canCharge }: { pid: string; items: PendingInspection[]; canCharge: boolean }) {
  const router = useRouter();
  const [alert, setAlert] = useState('');
  useRealtime({
    rooms: [`property:${pid}`],
    ticket: hkSocketTicket,
    onReconnect: () => router.refresh(),
    handlers: {
      CHECKOUT_INSPECTION_REQUEST: (p: { rooms?: { number: string }[]; requestedBy?: string }) => {
        setAlert(`Lễ tân gọi kiểm phòng ${(p.rooms ?? []).map((r) => r.number).join(', ')}${p.requestedBy ? ` (${p.requestedBy})` : ''}`);
        playChime();
        router.refresh();
      },
    },
  });
  if (!items.length && !alert) return null;
  return (
    <section className="space-y-2 rounded-xl border border-sky-300 bg-sky-50/60 p-3">
      <h2 className="text-sm font-semibold">Kiểm phòng khách trả ({items.length})</h2>
      {alert && <p role="status" className="text-xs text-sky-900">{alert}</p>}
      <ul className="grid gap-2 lg:grid-cols-2 xl:grid-cols-3">{items.map((it) => <InspectionCard key={`${it.reservationId}|${it.roomId}`} it={it} canCharge={canCharge} />)}</ul>
    </section>
  );
}

function InspectionCard({ it, canCharge }: { it: PendingInspection; canCharge: boolean }) {
  const [busy, start] = useTransition();
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Item[]>([{ kind: 'MINIBAR', description: '', gross: '' }]);
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const ask = useConfirm();
  const done = (fn: () => Promise<{ error?: string }>) => start(async () => { setErr(''); const r = await fn(); if (r.error) setErr(r.error); });
  const valid = lines.filter((l) => l.description.trim().length >= 2 && /^\d+$/.test(l.gross) && Number(l.gross) > 0);
  const damage = valid.filter((l) => l.kind === 'DAMAGE');
  const upload = async (f: File) => {
    setUploading(true);
    setErr('');
    const fd = new FormData();
    fd.append('file', f);
    const r = await fetch(`/hk/damage-photo?r=${it.reservationId}`, { method: 'POST', body: fd });
    const j = (await r.json().catch(() => ({}))) as { photoId?: string; message?: string | string[] };
    setUploading(false);
    if (!r.ok || !j.photoId) return setErr(Array.isArray(j.message) ? j.message.join(', ') : j.message ?? 'Không tải được ảnh');
    setPhotoId(j.photoId);
  };
  const submit = async () => {
    if (damage.length && !(await ask({ action: 'hk.damage_charge', subject: `Phòng ${it.number} · ${it.code}`, details: damage.map((d) => `${d.description}: ${Number(d.gross).toLocaleString('vi-VN')} đ`) }))) return;
    done(() => departureCheck(it.reservationId, { roomId: it.roomId, minibar: valid.filter((l) => l.kind === 'MINIBAR').map(({ description, gross }) => ({ description, gross })), damages: damage.map(({ description, gross }) => ({ description, gross })), photoId: photoId ?? undefined }));
  };
  return (
    <li className="rounded-lg border bg-card p-3 text-sm">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-base font-semibold">Phòng {it.number}</span>
        <span className="text-xs text-muted-foreground">{it.requestedBy ?? 'Lễ tân'} gọi lúc {fmtDateTime(it.requestedAt)}</span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button className={cn(ui.primary, 'h-11')} disabled={busy} onClick={() => done(() => departureCheck(it.reservationId, { roomId: it.roomId, noConsumption: true }))}>Không dùng gì</button>
        {canCharge && <button className={cn(ui.ghost, 'h-11')} disabled={busy} onClick={() => setOpen((o) => !o)} aria-expanded={open}>Có minibar / hư hỏng</button>}
      </div>
      {open && (
        <div className="mt-3 space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-[6.5rem_1fr_6.5rem] gap-1">
              <select className={ui.input} value={l.kind} onChange={(e) => setLines((xs) => xs.map((x, j) => (j === i ? { ...x, kind: e.target.value as Item['kind'] } : x)))} aria-label="Loại">
                <option value="MINIBAR">Minibar</option>
                <option value="DAMAGE">Hư hỏng</option>
              </select>
              <input className={ui.input} placeholder={l.kind === 'MINIBAR' ? 'Bia, nước suối…' : 'Vỡ cốc, cháy khăn…'} value={l.description} onChange={(e) => setLines((xs) => xs.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} aria-label="Món" />
              <input className={ui.input} inputMode="numeric" placeholder="Số tiền" value={groupDigits(l.gross)} onChange={(e) => setLines((xs) => xs.map((x, j) => (j === i ? { ...x, gross: e.target.value.replace(/\D/g, '') } : x)))} aria-label="Số tiền" />
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <button className={ui.small} onClick={() => setLines((xs) => [...xs, { kind: 'MINIBAR', description: '', gross: '' }])}>Thêm dòng</button>
            <label className={cn(ui.small, 'cursor-pointer')}>
              {uploading ? 'Đang tải ảnh…' : photoId ? 'Đã có ảnh, chụp lại' : 'Chụp ảnh hư hỏng'}
              <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
            </label>
          </div>
          <button className={cn(ui.primary, 'h-11 w-full')} disabled={busy || uploading || valid.length === 0} onClick={submit}>Ghi vào folio của khách</button>
        </div>
      )}
      {err && <p role="alert" className="mt-1 text-xs text-destructive">{err}</p>}
    </li>
  );
}
