'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { fmtDateTime } from '@lc/shared';
import { PrintPreviewButton } from '@/components/pms/print-preview';
import { useState, useTransition } from 'react';
import { INCIDENT_CATEGORY_VI, INCIDENT_STATUS_VI, type KeyCredential, type StayIncident } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { useConfirm } from '@/components/pms/confirm';
import { addIncident, reissueKeys, reissueStayPasses, updateIncident } from '../actions';

const SEV_VI = { LOW: 'Nhẹ', MEDIUM: 'Vừa', HIGH: 'Nặng' } as const;
const time = (s: string) => fmtDateTime(s);

/** Phase 30: sự cố trong kỳ ở: ghi nhận, đang xử lý, đóng kèm cách bù đắp cho khách */
export function IncidentsPanel({ resId, list, rooms, canEdit, canResolve }: { resId: string; list: StayIncident[]; rooms: string[]; canEdit: boolean; canResolve: boolean }) {
  const [adding, setAdding] = useState(false);
  const [cat, setCat] = useState('ROOM');
  const [sev, setSev] = useState('MEDIUM');
  const [room, setRoom] = useState(rooms.length === 1 ? rooms[0] : '');
  const [desc, setDesc] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const open = list.filter((i) => i.status !== 'RESOLVED');
  return (
    <section className="rounded-xl border bg-card p-4" aria-labelledby="incidents-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="incidents-h" className="font-medium">Sự cố trong kỳ ở {open.length > 0 && <span className="text-destructive">({open.length} chưa xử lý)</span>}</h2>
        {canEdit && !adding && <button className={ui.small} onClick={() => setAdding(true)}>Ghi sự cố</button>}
      </div>
      {adding && (
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <label className="text-sm">Loại<select className={cn(ui.input, 'mt-1')} value={cat} onChange={(e) => setCat(e.target.value)}>{Object.entries(INCIDENT_CATEGORY_VI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="text-sm">Mức độ<select className={cn(ui.input, 'mt-1')} value={sev} onChange={(e) => setSev(e.target.value)}>{Object.entries(SEV_VI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          {rooms.length > 1 && <label className="text-sm">Phòng<select className={cn(ui.input, 'mt-1')} value={room} onChange={(e) => setRoom(e.target.value)}><option value="">Cả đặt phòng</option>{rooms.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>}
          <label className="text-sm sm:col-span-3">Mô tả<textarea className={cn(ui.input, 'mt-1 min-h-16')} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Ví dụ: điều hoà phòng 203 không mát, khách phàn nàn lúc 22:00" /></label>
          <div className="flex gap-2 sm:col-span-3">
            <GuardButton className={ui.primary} disabled={busy} missing={[desc.trim().length < 5 && 'mô tả (ít nhất 5 ký tự)']} onClick={() => start(async () => { const r = await addIncident(resId, { category: cat, severity: sev, description: desc.trim(), roomNumber: room || undefined }); setErr(r.error); if (!r.error) { setAdding(false); setDesc(''); } })}>Lưu sự cố</GuardButton>
            <button className={ui.small} onClick={() => setAdding(false)}>Huỷ</button>
          </div>
        </div>
      )}
      {err && <p className="mt-2 text-sm text-destructive">{err}</p>}
      {list.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">Chưa có sự cố nào.</p>
      ) : (
        <ul className="mt-3 divide-y text-sm">
          {list.map((i) => <IncidentRow key={i.id} resId={resId} i={i} canResolve={canResolve} />)}
        </ul>
      )}
    </section>
  );
}

function IncidentRow({ resId, i, canResolve }: { resId: string; i: StayIncident; canResolve: boolean }) {
  const [note, setNote] = useState(i.recoveryNote ?? '');
  const [comp, setComp] = useState(i.compensation ?? '');
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const save = (status: string) => start(async () => setErr((await updateIncident(resId, i.id, { status, recoveryNote: note.trim() || undefined, compensation: comp || undefined })).error));
  return (
    <li className="space-y-2 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span><span className="font-medium">{INCIDENT_CATEGORY_VI[i.category] ?? i.category}</span>{i.roomNumber && ` · phòng ${i.roomNumber}`} · {SEV_VI[i.severity]} · {time(i.createdAt)} · {i.reportedBy}</span>
        <span className={cn('text-xs font-medium', i.status === 'RESOLVED' ? 'text-success' : 'text-destructive')}>{INCIDENT_STATUS_VI[i.status]}</span>
      </div>
      <p>{i.description}</p>
      {i.status === 'RESOLVED' ? (
        <p className="text-muted-foreground">Đã xử lý: {i.recoveryNote}{i.compensation ? ` · bù đắp ${Number(i.compensation).toLocaleString('vi-VN')} ₫` : ''}{i.resolvedBy ? ` · ${i.resolvedBy}` : ''}</p>
      ) : canResolve ? (
        <div className="grid gap-2 sm:grid-cols-[1fr_10rem_auto_auto]">
          <input className={ui.input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Đã làm gì cho khách (bắt buộc khi đóng)" aria-label="Cách xử lý" />
          <input className={ui.input} inputMode="numeric" value={groupDigits(comp)} onChange={(e) => setComp(e.target.value.replace(/\D/g, ''))} placeholder="Bù đắp (₫)" aria-label="Giá trị bù đắp" />
          {i.status === 'OPEN' && <button className={ui.small} disabled={busy} onClick={() => save('IN_PROGRESS')}>Đang xử lý</button>}
          <GuardButton className={ui.small} disabled={busy} missing={[note.trim().length < 10 && 'ghi chú (ít nhất 10 ký tự)']} onClick={() => save('RESOLVED')}>Đóng sự cố</GuardButton>
        </div>
      ) : null}
      {err && <p className="text-destructive">{err}</p>}
    </li>
  );
}

/** Phase 31: thẻ phòng đã cấp; cấp lại khi mất thẻ */
export function KeysPanel({ resId, keys, canReissue }: { resId: string; keys: KeyCredential[]; canReissue: boolean }) {
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const active = keys.filter((k) => k.status === 'ACTIVE');
  return (
    <section className="rounded-xl border bg-card p-4" aria-labelledby="keys-h">
      <h2 id="keys-h" className="font-medium">Thẻ phòng</h2>
      <p className="mt-1 text-xs text-muted-foreground">Cấp khi nhận phòng, hết hạn sau giờ trả phòng; thu hồi ngay khi đổi phòng, trả phòng. Chưa nối khoá cửa: PMS chỉ ghi nhận.</p>
      {keys.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Chưa cấp thẻ.</p> : (
        <ul className="mt-2 space-y-1 text-sm">
          {keys.map((k) => (
            <li key={k.id} className={cn(k.status === 'REVOKED' && 'text-muted-foreground line-through')}>
              Phòng {k.roomNumber} · hiệu lực đến {time(k.validUntil)} · cấp {time(k.issuedAt)}{k.issuedBy ? ` bởi ${k.issuedBy}` : ''}{k.status === 'REVOKED' ? ` · đã thu hồi (${k.revokeReason})` : ''}
            </li>
          ))}
        </ul>
      )}
      {canReissue && active.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input className={cn(ui.input, 'max-w-xs')} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do cấp lại (mất thẻ...)" aria-label="Lý do cấp lại" />
          <GuardButton className={ui.small} disabled={busy} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => start(async () => { const r = await reissueKeys(resId, reason.trim()); setErr(r.error); if (!r.error) setReason(''); })}>Thu hồi và cấp lại</GuardButton>
        </div>
      )}
      {err && <p className="mt-2 text-sm text-destructive">{err}</p>}
    </section>
  );
}

export type StayPassRow = { id: string; room: string; token: string | null; path: string | null; issuedAt: string; revokedAt: string | null; revokeReason: string | null };
const REVOKE_VI: Record<string, string> = { move_room: 'đổi phòng', check_out: 'trả phòng', cancel: 'huỷ đặt phòng', no_show: 'không đến', reissue: 'cấp lại' };

/** Phase 116: QR dịch vụ phòng theo lượt ở (thay QR dán trong phòng); in phiếu đưa khách khi nhận phòng, cấp lại khi mất phiếu */
export function StayPassPanel({ resId, passes, qr, canReissue }: { resId: string; passes: StayPassRow[]; qr: Record<string, string>; canReissue: boolean }) {
  const ask = useConfirm();
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const active = passes.filter((p) => !p.revokedAt);
  return (
    <section className="rounded-xl border bg-card p-4" aria-labelledby="staypass-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="staypass-h" className="font-medium">QR dịch vụ phòng</h2>
        {active.length > 0 && <PrintPreviewButton className={ui.small} doc={{ title: 'Phiếu QR dịch vụ phòng', href: `/reservations/${resId}/stay-pass`, langs: true }}>In phiếu QR</PrintPreviewButton>}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">Mỗi phòng một mã riêng cho lượt ở này. Mã hết hiệu lực khi đổi phòng, trả phòng hoặc cấp lại, nên khách cũ không gửi được yêu cầu.</p>
      {active.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Mã được cấp khi nhận phòng.</p> : (
        <ul className="mt-2 flex flex-wrap gap-3">
          {active.map((p) => (
            <li key={p.id} className="flex w-32 flex-col items-center gap-1 rounded-lg border p-2 text-center text-xs">
              {p.token && qr[p.token] && <div className="w-24" dangerouslySetInnerHTML={{ __html: qr[p.token] }} />}
              <span className="font-semibold">Phòng {p.room}</span>
              <span className="text-muted-foreground">cấp {fmtDateTime(p.issuedAt)}</span>
            </li>
          ))}
        </ul>
      )}
      {passes.some((p) => p.revokedAt) && (
        <p className="mt-2 text-xs text-muted-foreground">Đã thu hồi: {passes.filter((p) => p.revokedAt).map((p) => `phòng ${p.room} (${REVOKE_VI[p.revokeReason ?? ''] ?? p.revokeReason})`).join(', ')}</p>
      )}
      {canReissue && active.length > 0 && (
        <button
          className={cn(ui.small, 'mt-3')}
          disabled={busy}
          onClick={async () => {
            if (!(await ask({ action: 'fo.stay_pass_reissue', subject: active.map((p) => `Phòng ${p.room}`).join(', '), details: ['Mã đang dùng hết hiệu lực ngay, trang khách đang mở sẽ báo hết hạn.', 'In phiếu mới đưa khách.'], confirmLabel: 'Cấp lại QR' }))) return;
            start(async () => { const r = await reissueStayPasses(resId); setErr(r.error); });
          }}
        >
          Cấp lại QR
        </button>
      )}
      {err && <p className="mt-2 text-sm text-destructive">{err}</p>}
    </section>
  );
}
