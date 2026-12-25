'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { fmtDate } from '@lc/shared';
import { vnd } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { useConfirm } from '@/components/pms/confirm';
import { lookupMember, rejectVelocityHold, releaseVelocityHold, runLoyaltyScan, saveLoyaltyRates, type MemberRow } from './actions';

const DEPT: Record<string, string> = { ROOMS: 'Tiền phòng', FB: 'Ăn uống', SPA: 'Spa' };
const pctText = (bp: number) => String(bp / 100).replace('.', ',');

/** Tỉ lệ tích điểm theo bộ phận (nhập %, lưu điểm cơ bản) */
export function RatesForm({ propertyId, rates, canEdit }: { propertyId: string; rates: Record<string, number>; canEdit: boolean }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(rates).map(([k, bp]) => [k, pctText(bp)])));
  const [err, setErr] = useState<string>();
  const [ok, setOk] = useState(false);
  const [busy, start] = useTransition();
  const parsed = Object.entries(v).map(([k, s]) => ({ usaliDept: k, rateBp: Math.round(Number(s.replace(',', '.')) * 100) }));
  const valid = parsed.every((r) => Number.isFinite(r.rateBp) && r.rateBp >= 0 && r.rateBp <= 2000);
  return (
    <div className="flex flex-wrap items-end gap-3">
      {Object.keys(v).map((k) => (
        <label key={k} className="block text-xs">{DEPT[k] ?? k} (%)
          <input inputMode="decimal" className={cn(ui.input, 'w-20')} disabled={!canEdit} value={v[k]} onChange={(e) => { setOk(false); setV({ ...v, [k]: e.target.value.replace(/[^\d,.]/g, '') }); }} />
        </label>
      ))}
      {canEdit && <GuardButton className={ui.small} disabled={busy} missing={[!valid]} onClick={() => start(async () => { const r = await saveLoyaltyRates(propertyId, parsed); setErr(r.error); setOk(!r.error); })}>Lưu tỉ lệ</GuardButton>}
      {!valid && <span className="text-xs text-destructive">Từ 0 đến 20%</span>}
      {ok && <span className="text-xs text-success">Đã lưu</span>}
      {err && <span className="text-xs text-destructive">{err}</span>}
    </div>
  );
}

/** Tra ví theo số điện thoại (số điện thoại hiện che bớt) */
export function MemberLookup() {
  const [phone, setPhone] = useState('');
  const [rows, setRows] = useState<MemberRow[]>();
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <div className="space-y-2">
      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await lookupMember(phone.trim()); setErr(r.error); setRows(r.rows); }); }}>
        <input className={cn(ui.input, 'w-48')} inputMode="tel" placeholder="Số điện thoại khách" aria-label="Số điện thoại khách" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} />
        <GuardButton className={ui.small} disabled={busy} missing={[phone.trim().length < 8 && 'số điện thoại (ít nhất 8 ký tự)']}>Tra ví</GuardButton>
      </form>
      {err && <p className="text-sm text-destructive">{err}</p>}
      {rows && rows.length === 0 && <p className="text-sm text-muted-foreground">Không có khách nào với số này.</p>}
      {rows && rows.length > 0 && (
        <ul className="space-y-1 text-sm">
          {rows.map((r) => (
            <li key={r.guestId}>
              <b>{r.fullName}</b> {r.phone}: {Number(r.points).toLocaleString('vi-VN')} điểm, trị giá {vnd(r.value)} ₫
              {r.nextExpiry && <span className="text-muted-foreground"> · {Number(r.nextExpiry.points).toLocaleString('vi-VN')} điểm hết hạn {fmtDate(r.nextExpiry.date)}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ScanButton() {
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.ghost} disabled={busy} onClick={() => start(async () => { const r = await runLoyaltyScan(); setErr(r.error); })}>{busy ? 'Đang tích điểm…' : 'Tích điểm, ghi bù trừ ngay'}</button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}

/** Phase 157: duyệt hoặc từ chối điểm bị giữ vì vượt trần tích điểm trong ngày */
export function VelocityHoldActions({ id, subject, points }: { id: string; subject: string; points: string }) {
  const ask = useConfirm();
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <input className={cn(ui.input, 'w-56')} placeholder="Ghi chú duyệt (đã kiểm gì)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Ghi chú duyệt" />
      <GuardButton className={ui.small} disabled={busy} missing={[note.trim().length < 5 && 'ghi chú (ít nhất 5 ký tự)']} onClick={async () => {
        const ok = await ask({ action: 'loy.velocity_release', subject, details: [`Cộng ${Number(points).toLocaleString('vi-VN')} điểm vào ví khách và ghi sổ nợ phải trả điểm`] });
        if (ok) start(async () => { const r = await releaseVelocityHold(id, note.trim()); setErr(r.error); });
      }}>Duyệt cộng điểm</GuardButton>
      <button className={ui.danger} disabled={busy} onClick={async () => {
        const ok = await ask({ action: 'loy.velocity_reject', subject, details: ['Khách không được cộng điểm của folio này'] });
        if (ok?.reason) start(async () => { const r = await rejectVelocityHold(id, ok.reason!); setErr(r.error); });
      }}>Từ chối</button>
      {err && <span className="w-full text-right text-xs text-destructive">{err}</span>}
    </div>
  );
}
