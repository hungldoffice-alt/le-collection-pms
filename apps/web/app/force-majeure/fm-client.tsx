'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { declareEvent, endEvent, fmCancel, fmDefer, fmExtend } from './actions';
import { FM_KIND } from './kinds';


function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string; data?: unknown }>, ok: string | ((d: unknown) => string), after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.error) setMsg({ err: r.error });
      else {
        setMsg({ ok: typeof ok === 'string' ? ok : ok(r.data) });
        after?.();
      }
    });
  return { msg, busy, go };
}
const Msg = ({ m }: { m: { ok?: string; err?: string } }) => (m.err ? <span className="text-destructive">{m.err}</span> : m.ok ? <span className="text-success">{m.ok}</span> : null);

export function DeclareForm({ props }: { props: { id: string; name: string }[] }) {
  const init = { propertyId: props[0]?.id ?? '', kind: 'TYPHOON', title: '', startDate: '', endDate: '', distressRate: '', creditDays: '365', reason: '' };
  const [v, setV] = useState(init);
  const { msg, busy, go } = useRun();
  const bind = (k: keyof typeof v) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value }) });
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-xs">Cơ sở<select className={ui.input} {...bind('propertyId')}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="text-xs">Loại<select className={ui.input} {...bind('kind')}>{Object.entries(FM_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="text-xs">Tên sự kiện<input className={ui.input} placeholder="Bão số 9, sân bay đóng cửa" {...bind('title')} /></label>
        <label className="text-xs">Từ ngày<DateInput className={ui.input} {...bind('startDate')} /></label>
        <label className="text-xs">Đến ngày<DateInput className={ui.input} {...bind('endDate')} /></label>
        <label className="text-xs">Giá hỗ trợ tối đa / đêm (₫, để trống = không trần)<input className={ui.input} inputMode="numeric" {...bind('distressRate')} /></label>
        <label className="text-xs">Giữ cọc làm tín dụng (ngày)<input className={ui.input} inputMode="numeric" {...bind('creditDays')} /></label>
        <label className="text-xs sm:col-span-2">Căn cứ (công văn, thông báo của hãng, ít nhất 10 ký tự)<input className={ui.input} {...bind('reason')} /></label>
      </div>
      <div className="flex items-center gap-2">
        <GuardButton className={ui.primary} disabled={busy || !v.startDate || !v.endDate} missing={[!v.title && 'tiêu đề', v.reason.trim().length < 10 && 'lý do (ít nhất 10 ký tự)']} onClick={() => go(() => declareEvent(v.propertyId, {
          kind: v.kind, title: v.title, startDate: v.startDate, endDate: v.endDate, reason: v.reason, creditDays: Number(v.creditDays || 365), ...(v.distressRate ? { distressRate: v.distressRate.replace(/\D/g, '') } : {}),
        }), 'Đã khai báo sự kiện', () => setV(init))}>Khai báo</GuardButton>
        <Msg m={msg} />
      </div>
    </div>
  );
}

export function EndButton({ pid, id }: { pid: string; id: string }) {
  const { msg, busy, go } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={busy} onClick={() => go(() => endEvent(pid, id), 'Đã kết thúc')}>Kết thúc</button>
      <Msg m={msg} />
    </span>
  );
}

/** Ba thao tác của lễ tân trong thời gian sự kiện có hiệu lực */
export function FmActions({ pid, events }: { pid: string; events: { id: string; title: string; distressRate: string | null }[] }) {
  const [ev, setEv] = useState(events[0]?.id ?? '');
  const [tab, setTab] = useState<'cancel' | 'defer' | 'extend'>('cancel');
  const [v, setV] = useState({ code: '', kind: 'CANCEL', fee: '0', checkOut: '', rate: '', reason: '' });
  const { msg, busy, go } = useRun();
  const bind = (k: keyof typeof v) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value }) });
  const cur = events.find((e) => e.id === ev);
  const ready = v.code.trim().length > 2 && v.reason.trim().length >= 10;
  return (
    <div className="space-y-3 rounded-lg border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs">Sự kiện<select className={ui.input} value={ev} onChange={(e) => setEv(e.target.value)}>{events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select></label>
        {(['cancel', 'defer', 'extend'] as const).map((t) => (
          <button key={t} className={cn(ui.small, tab === t && 'border-primary text-primary')} onClick={() => setTab(t)}>{t === 'cancel' ? 'Huỷ / không đến miễn phí' : t === 'defer' ? 'Giữ cọc làm tín dụng' : 'Gia hạn giá hỗ trợ'}</button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-xs">Mã đặt phòng<input className={ui.input} placeholder="GDN-…" {...bind('code')} /></label>
        {tab === 'cancel' && <>
          <label className="text-xs">Thao tác<select className={ui.input} {...bind('kind')}><option value="CANCEL">Huỷ đặt phòng</option><option value="NO_SHOW">Đánh không đến</option></select></label>
          <label className="text-xs">Phí vẫn thu (₫, 0 = miễn toàn bộ)<input className={ui.input} inputMode="numeric" {...bind('fee')} /></label>
        </>}
        {tab === 'extend' && <>
          <label className="text-xs">Ngày đi mới<DateInput className={ui.input} {...bind('checkOut')} /></label>
          <label className="text-xs">Giá hỗ trợ / đêm (₫){cur?.distressRate ? ` tối đa ${Number(cur.distressRate).toLocaleString('vi-VN')}` : ''}<input className={ui.input} inputMode="numeric" {...bind('rate')} /></label>
        </>}
        <label className="text-xs sm:col-span-3">Lý do (số chuyến bay / tàu bị huỷ, ít nhất 10 ký tự)<input className={ui.input} {...bind('reason')} /></label>
      </div>
      <div className="flex items-center gap-2">
        {tab === 'cancel' && <GuardButton className={ui.primary} disabled={busy} missing={[!ready]} onClick={() => go(() => fmCancel(pid, ev, v.code, v.kind as 'CANCEL' | 'NO_SHOW', v.fee.replace(/\D/g, ''), v.reason), 'Đã ghi, phần phí miễn được gắn với sự kiện')}>Xác nhận</GuardButton>}
        {tab === 'defer' && <GuardButton className={ui.primary} disabled={busy} missing={[!ready]} onClick={() => go(() => fmDefer(pid, ev, v.code, v.reason), (d) => { const x = d as { held: string; creditUntil: string }; return `Giữ ${Number(x.held).toLocaleString('vi-VN')} ₫ làm tín dụng đến ${x.creditUntil.split('-').reverse().join('/')}`; })}>Giữ cọc</GuardButton>}
        {tab === 'extend' && <GuardButton className={ui.primary} disabled={busy || !v.checkOut} missing={[!ready, !v.rate && 'giá']} onClick={() => go(() => fmExtend(pid, ev, v.code, v.checkOut, v.rate.replace(/\D/g, ''), v.reason), (d) => `Đã gia hạn ${(d as { nights: number }).nights} đêm với giá hỗ trợ`)}>Gia hạn</GuardButton>}
        <Msg m={msg} />
      </div>
    </div>
  );
}
