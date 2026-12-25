'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { PRIVACY_REQUEST_LABEL, fmtDate, fmtDateTime } from '@lc/shared';
import { NumInput } from '@/components/ui/num-input';
import { useConfirm } from '@/components/pms/confirm';
import { useState, useTransition } from 'react';
import type { PrivacyGuest } from '@/lib/api';
import { anonymize, completePrivacyRequest, createPrivacyRequest, rejectPrivacyRequest, retention, setConsent } from './actions';
import { CHANNEL_LABEL, type PrivacyRequestKind, type PrivacyRequestRow } from './types';
import { ui } from '@/lib/ui';

const ghost = ui.ghost;
const danger = ui.danger;
const dmy = (s: string | null | undefined) => fmtDate(s);

export function GuestRow({ g }: { g: PrivacyGuest }) {
  const [erase, setErase] = useState(false);
  const [reqOpen, setReqOpen] = useState(false);
  const [kind, setKind] = useState<PrivacyRequestKind>('ERASURE');
  const [channel, setChannel] = useState('EMAIL');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<{ error?: string }>, ok: string) => start(async () => {
    const r = await fn();
    setMsg(r.error ?? ok);
    if (!r.error) setErase(false);
  });
  return (
    <div className="rounded-lg border border-border p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-medium">{g.fullName}{g.anonymizedAt && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs">đã ẩn danh {fmtDate(g.anonymizedAt)}</span>}</div>
          <div className="text-xs text-muted-foreground">{[g.phone, g.email, g.idNumber && `giấy tờ ${g.idNumber}`, g.nationality].filter(Boolean).join(' · ') || '—'}</div>
          <div className="text-xs text-muted-foreground">{g.stays.map((s) => `${s.code} ${s.propertyId} ${dmy(s.checkIn)}→${dmy(s.checkOut)} (${s.status})`).join(' · ')}</div>
          {!g.anonymizedAt && <div className="text-xs">{g.consentAt ? `Đồng ý nhận tin từ ${fmtDate(g.consentAt)}` : 'Chưa đồng ý nhận tin tiếp thị'}</div>}
        </div>
        {!g.anonymizedAt && (
          <div className="flex flex-wrap gap-2">
            <button className={ghost} disabled={pending} onClick={() => setReqOpen((v) => !v)}>Ghi nhận yêu cầu</button>
            <a className={ghost} href={`/privacy/${g.id}/export.json`}>Xuất dữ liệu</a>
            <button className={ghost} disabled={pending} onClick={() => act(() => setConsent(g.id, !g.consentAt), g.consentAt ? 'Đã ghi nhận rút lại đồng ý' : 'Đã ghi nhận đồng ý')}>{g.consentAt ? 'Rút đồng ý' : 'Ghi nhận đồng ý'}</button>
            <button className={ghost} disabled={pending || g.active} title={g.active ? 'Khách còn đặt phòng đang hiệu lực' : ''} onClick={() => setErase((v) => !v)}>Xoá (ẩn danh)</button>
          </div>
        )}
      </div>
      {reqOpen && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-muted/50 p-2">
          <select aria-label="Loại yêu cầu" value={kind} onChange={(e) => setKind(e.target.value as PrivacyRequestKind)} className="rounded-md border border-border px-2 py-1 text-sm">
            {(Object.keys(PRIVACY_REQUEST_LABEL) as PrivacyRequestKind[]).map((k) => <option key={k} value={k}>{PRIVACY_REQUEST_LABEL[k]}</option>)}
          </select>
          <select aria-label="Kênh tiếp nhận" value={channel} onChange={(e) => setChannel(e.target.value)} className="rounded-md border border-border px-2 py-1 text-sm">
            {Object.entries(CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú (không ghi số giấy tờ)" aria-label="Ghi chú (không ghi số giấy tờ)" className="min-w-48 flex-1 rounded-md border border-border px-2 py-1 text-sm" />
          <button className={ghost} disabled={pending} onClick={() => act(async () => { const r = await createPrivacyRequest(g.id, kind, channel, note.trim()); if (!r.error) setReqOpen(false); return r; }, 'Đã ghi nhận yêu cầu, hạn xử lý 72 giờ')}>Lưu yêu cầu</button>
        </div>
      )}
      {erase && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-destructive/5 p-2">
          <span className="text-xs text-destructive">Không hoàn tác được. Tên, điện thoại, email, giấy tờ của khách và người đi cùng sẽ bị gỡ.</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do, vd: khách gửi email yêu cầu xoá ngày …" className="min-w-64 flex-1 rounded-md border border-border px-2 py-1 text-sm" />
          <GuardButton className={danger} disabled={pending} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => act(() => anonymize(g.id, reason.trim()), 'Đã ẩn danh')}>Xác nhận ẩn danh</GuardButton>
        </div>
      )}
      {msg && <p className="mt-1 text-xs text-muted-foreground">{msg}</p>}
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
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  if (!rows.length) return <p className="text-sm text-muted-foreground">Chưa có yêu cầu nào. Khi khách gửi yêu cầu xoá, xem dữ liệu hoặc rút đồng ý, tìm khách bên dưới và bấm "Ghi nhận yêu cầu".</p>;
  const resolve = (r: PrivacyRequestRow, done: boolean) => {
    const note = (notes[r.id] ?? '').trim();
    void (async () => {
      if (done && r.kind === 'ERASURE' && !(await ask({ action: 'privacy.anonymize', subject: r.guestName, details: ['Hoàn tất yêu cầu xoá sẽ ẩn danh khách và người đi cùng. Không khôi phục được.'] }))) return;
      start(async () => {
        const res = done ? await completePrivacyRequest(r.id, note) : await rejectPrivacyRequest(r.id, note);
        setMsg(res.error ?? (done ? 'Đã hoàn tất yêu cầu' : 'Đã từ chối yêu cầu'));
      });
    })();
  };
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr><th className="px-2 py-1.5">Khách</th><th className="px-2 py-1.5">Yêu cầu</th><th className="px-2 py-1.5">Nhận lúc</th><th className="px-2 py-1.5">Hạn</th><th className="px-2 py-1.5">Trạng thái</th><th className="px-2 py-1.5">Xử lý</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={`border-t border-border align-top ${r.overdue ? 'bg-destructive/5' : ''}`}>
                <td className="px-2 py-1.5">{r.guestName}</td>
                <td className="px-2 py-1.5">{PRIVACY_REQUEST_LABEL[r.kind]}<div className="text-xs text-muted-foreground">{CHANNEL_LABEL[r.channel] ?? r.channel}{r.note ? `, ${r.note}` : ''}</div></td>
                <td className="px-2 py-1.5 whitespace-nowrap">{fmtDateTime(r.requestedAt)}<div className="text-xs text-muted-foreground">{r.receivedBy}</div></td>
                <td className={`px-2 py-1.5 whitespace-nowrap ${r.overdue ? 'font-medium text-destructive' : ''}`}>{fmtDateTime(r.dueAt)}{r.hoursLeft !== null && <div className="text-xs">{r.overdue ? `quá hạn ${-r.hoursLeft} giờ` : `còn ${r.hoursLeft} giờ`}</div>}</td>
                <td className="px-2 py-1.5">{r.status === 'OPEN' ? 'Đang mở' : r.status === 'DONE' ? 'Hoàn tất' : 'Từ chối'}{r.handledAt && <div className="text-xs text-muted-foreground">{r.handledBy}, {fmtDateTime(r.handledAt)}{r.resultNote ? `: ${r.resultNote}` : ''}</div>}</td>
                <td className="px-2 py-1.5">
                  {r.status === 'OPEN' && (
                    <div className="flex flex-wrap gap-1">
                      <input value={notes[r.id] ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} placeholder="Kết quả / lý do" aria-label="Kết quả / lý do" className="w-40 rounded-md border border-border px-2 py-1 text-xs" />
                      <button className={ghost} disabled={pending || (notes[r.id] ?? '').trim().length < 5} onClick={() => resolve(r, true)}>Hoàn tất</button>
                      <button className={ghost} disabled={pending || (notes[r.id] ?? '').trim().length < 5} onClick={() => resolve(r, false)}>Từ chối</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {msg && <p className="text-xs">{msg}</p>}
    </div>
  );
}
