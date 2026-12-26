'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { PRIVACY_REQUEST_LABEL, fmtDate, fmtDateTime } from '@lc/shared';
import { NumInput } from '@/components/ui/num-input';
import { useConfirm } from '@/components/pms/confirm';
import { useState, useTransition } from 'react';
import type { PrivacyGuest } from '@/lib/api';
import { anonymize, completePrivacyRequest, createPrivacyRequest, rejectPrivacyRequest, retention, setConsent } from './actions';
import { CHANNEL_LABEL, type PrivacyRequestKind, type PrivacyRequestRow } from './types';
import { StatusBadge } from '@/components/pms/status';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

const ghost = ui.ghost;
const danger = ui.danger;
const dmy = (s: string | null | undefined) => fmtDate(s);

export function GuestRow({ g, names }: { g: PrivacyGuest; names: Record<string, string> }) {
  const [erase, setErase] = useState(false);
  const [reqOpen, setReqOpen] = useState(false);
  const [kind, setKind] = useState<PrivacyRequestKind>('ERASURE');
  const [channel, setChannel] = useState('EMAIL');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<{ error?: string }>, ok: string) => start(async () => {
    const r = await fn();
    setMsg(r.error ? { ok: false, text: r.error } : { ok: true, text: ok });
    if (!r.error) setErase(false);
  });
  return (
    <div className="rounded-lg border border-border p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-medium">{g.fullName}{g.anonymizedAt && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs">đã ẩn danh {fmtDate(g.anonymizedAt)}</span>}</div>
          <div className="text-xs text-muted-foreground">{[g.phone, g.email, g.idNumber && `giấy tờ ${g.idNumber}`, g.nationality].filter(Boolean).join(' · ') || '—'}</div>
          {/* Mỗi lần ở một dòng: tên cơ sở và trạng thái viết bằng chữ, không hiện mã (LE_GARDEN, CONFIRMED) */}
          {g.stays.length > 0 && (
            <ul className="mt-1 space-y-1 text-xs text-muted-foreground">
              {g.stays.map((s) => <li key={s.code} className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><span>{s.code} · {names[s.propertyId] ?? s.propertyId} · {dmy(s.checkIn)} đến {dmy(s.checkOut)}</span><StatusBadge status={s.status} /></li>)}
            </ul>
          )}
          {!g.anonymizedAt && <div className="text-xs">{g.consentAt ? `Đồng ý nhận tin từ ${fmtDate(g.consentAt)}` : 'Chưa đồng ý nhận tin tiếp thị'}</div>}
        </div>
        {!g.anonymizedAt && (
          <div className="flex flex-wrap gap-2">
            <button className={ghost} disabled={pending} onClick={() => setReqOpen((v) => !v)}>Ghi nhận yêu cầu</button>
            <a className={ghost} href={`/privacy/${g.id}/export.json`}>Xuất dữ liệu</a>
            <button className={ghost} disabled={pending} onClick={() => act(() => setConsent(g.id, !g.consentAt), g.consentAt ? 'Đã ghi nhận rút lại đồng ý' : 'Đã ghi nhận đồng ý')}>{g.consentAt ? 'Rút đồng ý' : 'Ghi nhận đồng ý'}</button>
            <GuardButton className={ghost} disabled={pending} blocked={g.active && 'Khách còn đặt phòng đang hiệu lực nên chưa ẩn danh được.'} onClick={() => setErase((v) => !v)}>Xoá (ẩn danh)</GuardButton>
          </div>
        )}
      </div>
      {reqOpen && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-muted/50 p-2">
          <select aria-label="Loại yêu cầu" value={kind} onChange={(e) => setKind(e.target.value as PrivacyRequestKind)} className={cn(ui.input, 'w-auto max-w-full')}>
            {(Object.keys(PRIVACY_REQUEST_LABEL) as PrivacyRequestKind[]).map((k) => <option key={k} value={k}>{PRIVACY_REQUEST_LABEL[k]}</option>)}
          </select>
          <select aria-label="Kênh tiếp nhận" value={channel} onChange={(e) => setChannel(e.target.value)} className={cn(ui.input, 'w-auto max-w-full')}>
            {Object.entries(CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú (không ghi số giấy tờ)" aria-label="Ghi chú (không ghi số giấy tờ)" className={cn(ui.input, 'min-w-48 flex-1')} />
          <button className={ghost} disabled={pending} onClick={() => act(async () => { const r = await createPrivacyRequest(g.id, kind, channel, note.trim()); if (!r.error) setReqOpen(false); return r; }, 'Đã ghi nhận yêu cầu, hạn xử lý 72 giờ')}>Lưu yêu cầu</button>
        </div>
      )}
      {erase && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-destructive/5 p-2">
          <span className="text-xs text-destructive">Không hoàn tác được. Tên, điện thoại, email, giấy tờ của khách và người đi cùng sẽ bị gỡ.</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do, vd: khách gửi email yêu cầu xoá ngày …" aria-label="Lý do ẩn danh" className={cn(ui.input, 'min-w-0 flex-1 basis-64')} />
          <GuardButton className={danger} disabled={pending} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => act(() => anonymize(g.id, reason.trim()), 'Đã ẩn danh')}>Xác nhận ẩn danh</GuardButton>
        </div>
      )}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={cn('mt-1 text-sm', msg.ok ? 'text-success' : 'font-medium text-destructive')}>{msg.text}</p>}
    </div>
  );
}

export function RetentionPanel() {
  const ask = useConfirm();
  const [months, setMonths] = useState(36);
  const [msg, setMsg] = useState('');
  const [ready, setReady] = useState(false);
  const [count, setCount] = useState(0);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="font-medium">Hết thời hạn lưu trữ (quản trị viên)</div>
      <p className="text-xs text-muted-foreground">Ẩn danh mọi khách có lần lưu trú cuối cách đây hơn số tháng dưới đây và không còn đặt phòng hiệu lực. Chạy thử trước để xem số lượng.</p>
      <div className="flex flex-wrap items-center gap-2">
        <NumInput aria-label="Thời hạn lưu (tháng)" type="number" min={6} max={240} value={months} onChange={(e) => { setMonths(+e.target.value || 36); setReady(false); }} className="w-24 rounded-md border border-border px-2 py-1.5" /> tháng
        <button className={ghost} disabled={pending} onClick={() => start(async () => {
          const r = await retention(months, true);
          setMsg(r.error ?? `Khách lưu trú cuối trước ${dmy(r.data!.cutoff)}: ${r.data!.candidates} người sẽ bị ẩn danh.`);
          setCount(r.data?.candidates ?? 0);
          setReady(!r.error && (r.data?.candidates ?? 0) > 0);
        })}>Chạy thử</button>
        <GuardButton className={danger} disabled={pending} blocked={!ready && 'Bấm Chạy thử trước để biết bao nhiêu hồ sơ sẽ bị ẩn danh.'} onClick={async () => { if (!(await ask({ action: 'privacy.anonymize', subject: `${count} hồ sơ khách`, typeToConfirm: String(count), details: ['Xoá vĩnh viễn tên, liên hệ, giấy tờ của các khách này. Không khôi phục được.'] }))) return; start(async () => {
          const r = await retention(months, false);
          setMsg(r.error ?? `Đã ẩn danh ${r.data!.anonymized} khách.`);
          setReady(false);
        }); }}>Ẩn danh</GuardButton>
      </div>
      {msg && <p className="text-xs">{msg}</p>}
    </div>
  );
}

/** Phase 97: sổ yêu cầu của khách, hạn 72 giờ; quá hạn tô đỏ. Hoàn tất yêu cầu xoá sẽ ẩn danh khách. */
export function PrivacyRequests({ rows }: { rows: PrivacyRequestRow[] }) {
  const ask = useConfirm();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (!rows.length) return <p className={ui.empty}>Chưa có yêu cầu nào. Khi khách gửi yêu cầu xoá, xem dữ liệu hoặc rút đồng ý, tìm khách bên dưới và bấm "Ghi nhận yêu cầu".</p>;
  const resolve = (r: PrivacyRequestRow, done: boolean) => {
    const note = (notes[r.id] ?? '').trim();
    void (async () => {
      if (done && r.kind === 'ERASURE' && !(await ask({ action: 'privacy.anonymize', subject: r.guestName, details: ['Hoàn tất yêu cầu xoá sẽ ẩn danh khách và người đi cùng. Không khôi phục được.'] }))) return;
      start(async () => {
        const res = done ? await completePrivacyRequest(r.id, note) : await rejectPrivacyRequest(r.id, note);
        setMsg(res.error ? { ok: false, text: res.error } : { ok: true, text: done ? `Đã hoàn tất yêu cầu của ${r.guestName}` : `Đã từ chối yêu cầu của ${r.guestName}` });
      });
    })();
  };
  const statusText = (r: PrivacyRequestRow) => (r.status === 'OPEN' ? 'Đang mở' : r.status === 'DONE' ? 'Hoàn tất' : 'Từ chối');
  const due = (r: PrivacyRequestRow) => (r.hoursLeft === null ? '' : r.overdue ? `quá hạn ${-r.hoursLeft} giờ` : `còn ${r.hoursLeft} giờ`);
  // Ô ghi kết quả và hai nút xử lý, dùng chung cho thẻ (điện thoại) và bảng. Nút luôn bấm được: thiếu kết quả / lý do thì nói rõ ngay dưới nút.
  const actions = (r: PrivacyRequestRow, wide: boolean) => {
    const missing = [(notes[r.id] ?? '').trim().length < 5 && 'kết quả / lý do (ít nhất 5 ký tự)'];
    return (
      <div className="flex flex-wrap items-center gap-2">
        <input value={notes[r.id] ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} placeholder="Kết quả / lý do" aria-label="Kết quả / lý do" maxLength={500} className={cn(ui.input, wide ? 'basis-full' : 'w-48')} />
        <GuardButton className={ghost} disabled={pending} missing={missing} onClick={() => resolve(r, true)}>Hoàn tất</GuardButton>
        <GuardButton className={ghost} disabled={pending} missing={missing} onClick={() => resolve(r, false)}>Từ chối</GuardButton>
      </div>
    );
  };
  return (
    <div className="space-y-2">
      {/* Điện thoại: mỗi yêu cầu một thẻ. Bảng 6 cột ở 390px bóp cột "Yêu cầu" còn mỗi dòng một chữ và đẩy nút xử lý ra ngoài màn hình. */}
      <ul className="space-y-2 sm:hidden">
        {rows.map((r) => (
          <li key={r.id} className={cn('space-y-2 rounded-lg border border-border p-3 text-sm', r.overdue ? 'bg-destructive/5' : 'bg-card')}>
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 font-medium">{r.guestName}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{statusText(r)}</span>
            </div>
            <div>{PRIVACY_REQUEST_LABEL[r.kind]}<div className="text-xs text-muted-foreground">{CHANNEL_LABEL[r.channel] ?? r.channel}{r.note ? `, ${r.note}` : ''}</div></div>
            <div className="text-xs text-muted-foreground">Nhận {fmtDateTime(r.requestedAt)} ({r.receivedBy})</div>
            <div className={cn('text-xs', r.overdue ? 'font-medium text-destructive' : 'text-muted-foreground')}>Hạn {fmtDateTime(r.dueAt)}{due(r) && `, ${due(r)}`}</div>
            {r.handledAt && <div className="text-xs text-muted-foreground">{r.handledBy}, {fmtDateTime(r.handledAt)}{r.resultNote ? `: ${r.resultNote}` : ''}</div>}
            {r.status === 'OPEN' && actions(r, true)}
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto rounded-lg border border-border sm:block">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr><th className="px-2 py-1.5">Khách</th><th className="min-w-[14rem] px-2 py-1.5">Yêu cầu</th><th className="px-2 py-1.5">Nhận lúc</th><th className="px-2 py-1.5">Hạn</th><th className="px-2 py-1.5">Trạng thái</th><th className="px-2 py-1.5">Xử lý</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={`border-t border-border align-top ${r.overdue ? 'bg-destructive/5' : ''}`}>
                <td className="min-w-[9rem] px-2 py-1.5">{r.guestName}</td>
                <td className="px-2 py-1.5">{PRIVACY_REQUEST_LABEL[r.kind]}<div className="text-xs text-muted-foreground">{CHANNEL_LABEL[r.channel] ?? r.channel}{r.note ? `, ${r.note}` : ''}</div></td>
                <td className="px-2 py-1.5 whitespace-nowrap">{fmtDateTime(r.requestedAt)}<div className="text-xs text-muted-foreground">{r.receivedBy}</div></td>
                <td className={`px-2 py-1.5 whitespace-nowrap ${r.overdue ? 'font-medium text-destructive' : ''}`}>{fmtDateTime(r.dueAt)}{r.hoursLeft !== null && <div className="text-xs">{due(r)}</div>}</td>
                <td className="px-2 py-1.5">{statusText(r)}{r.handledAt && <div className="text-xs text-muted-foreground">{r.handledBy}, {fmtDateTime(r.handledAt)}{r.resultNote ? `: ${r.resultNote}` : ''}</div>}</td>
                <td className="px-2 py-1.5">{r.status === 'OPEN' && actions(r, false)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={cn('text-sm', msg.ok ? 'text-success' : 'font-medium text-destructive')}>{msg.text}</p>}
    </div>
  );
}
