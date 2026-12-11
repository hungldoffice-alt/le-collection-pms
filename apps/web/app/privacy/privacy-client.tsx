'use client';
import { NumInput } from '@/components/ui/num-input';
import { useConfirm } from '@/components/pms/confirm';
import { useState, useTransition } from 'react';
import type { PrivacyGuest } from '@/lib/api';
import { anonymize, retention, setConsent } from './actions';
import { ui } from '@/lib/ui';

const ghost = ui.ghost;
const danger = ui.danger;
const dmy = (s: string) => s.split('-').reverse().join('/');

export function GuestRow({ g }: { g: PrivacyGuest }) {
  const [erase, setErase] = useState(false);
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
          <div className="font-medium">{g.fullName}{g.anonymizedAt && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs">đã ẩn danh {new Date(g.anonymizedAt).toLocaleDateString('vi-VN')}</span>}</div>
          <div className="text-xs text-muted-foreground">{[g.phone, g.email, g.idNumber && `giấy tờ ${g.idNumber}`, g.nationality].filter(Boolean).join(' · ') || '—'}</div>
          <div className="text-xs text-muted-foreground">{g.stays.map((s) => `${s.code} ${s.propertyId} ${dmy(s.checkIn)}→${dmy(s.checkOut)} (${s.status})`).join(' · ')}</div>
          {!g.anonymizedAt && <div className="text-xs">{g.consentAt ? `Đồng ý nhận tin từ ${new Date(g.consentAt).toLocaleDateString('vi-VN')}` : 'Chưa đồng ý nhận tin tiếp thị'}</div>}
        </div>
        {!g.anonymizedAt && (
          <div className="flex flex-wrap gap-2">
            <a className={ghost} href={`/privacy/${g.id}/export.json`}>Xuất dữ liệu</a>
            <button className={ghost} disabled={pending} onClick={() => act(() => setConsent(g.id, !g.consentAt), g.consentAt ? 'Đã ghi nhận rút lại đồng ý' : 'Đã ghi nhận đồng ý')}>{g.consentAt ? 'Rút đồng ý' : 'Ghi nhận đồng ý'}</button>
            <button className={ghost} disabled={pending || g.active} title={g.active ? 'Khách còn đặt phòng đang hiệu lực' : ''} onClick={() => setErase((v) => !v)}>Xoá (ẩn danh)</button>
          </div>
        )}
      </div>
      {erase && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-destructive/5 p-2">
          <span className="text-xs text-destructive">Không hoàn tác được. Tên, điện thoại, email, giấy tờ của khách và người đi cùng sẽ bị gỡ.</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do, vd: khách gửi email yêu cầu xoá ngày …" className="min-w-64 flex-1 rounded-md border border-border px-2 py-1 text-sm" />
          <button className={danger} disabled={pending || reason.trim().length < 5} onClick={() => act(() => anonymize(g.id, reason.trim()), 'Đã ẩn danh')}>Xác nhận ẩn danh</button>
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
        <NumInput type="number" min={6} max={240} value={months} onChange={(e) => { setMonths(+e.target.value || 36); setReady(false); }} className="w-24 rounded-md border border-border px-2 py-1.5" /> tháng
        <button className={ghost} disabled={pending} onClick={() => start(async () => {
          const r = await retention(months, true);
          setMsg(r.error ?? `Khách lưu trú cuối trước ${dmy(r.data!.cutoff)}: ${r.data!.candidates} người sẽ bị ẩn danh.`);
          setCount(r.data?.candidates ?? 0);
          setReady(!r.error && (r.data?.candidates ?? 0) > 0);
        })}>Chạy thử</button>
        <button className={danger} disabled={pending || !ready} onClick={async () => { if (!(await ask({ action: 'privacy.anonymize', subject: `${count} hồ sơ khách`, typeToConfirm: String(count), details: ['Xoá vĩnh viễn tên, liên hệ, giấy tờ của các khách này. Không khôi phục được.'] }))) return; start(async () => {
          const r = await retention(months, false);
          setMsg(r.error ?? `Đã ẩn danh ${r.data!.anonymized} khách.`);
          setReady(false);
        }); }}>Ẩn danh</button>
      </div>
      {msg && <p className="text-xs">{msg}</p>}
    </div>
  );
}
