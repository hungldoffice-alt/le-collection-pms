'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { IC_RECEIVER_DEPTS, IC_SERVICE_LABEL, IC_SERVICES } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { addIcRate, generateIc, issueIc, voidIc } from './actions';

type Opt = { id: string; name: string };
const DEPT_LABEL: Record<string, string> = { ROOMS: 'Phòng', FB: 'F&B', SPA: 'Spa', MINIBAR: 'Minibar', OOD: 'Bộ phận khác', AG: 'Hành chính', SM: 'Kinh doanh', POM: 'Bảo trì', EWW: 'Điện nước' };

/** Thêm giá nội bộ (không sửa được; đổi giá = thêm giá có ngày hiệu lực mới) */
export function RateForm({ props, linen, today }: { props: Opt[]; linen: { code: string; name: string }[]; today: string }) {
  const [f, setF] = useState({ providerPropertyId: props[0]?.id ?? '', service: 'WATER_20L', itemKey: '*', unitPrice: '', receiverDept: '', effectiveFrom: today });
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-md bg-muted p-2 text-xs">
      <label className="block">Cơ sở cung cấp<select className={cn(ui.input, 'w-48')} value={f.providerPropertyId} onChange={(e) => setF({ ...f, providerPropertyId: e.target.value })}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className="block">Dịch vụ<select className={cn(ui.input, 'w-40')} value={f.service} onChange={(e) => setF({ ...f, service: e.target.value, itemKey: '*' })}>{IC_SERVICES.map((s) => <option key={s} value={s}>{IC_SERVICE_LABEL[s]}</option>)}</select></label>
      {f.service === 'LAUNDRY_PIECE' && (
        <label className="block">Loại đồ vải<select className={cn(ui.input, 'w-44')} value={f.itemKey} onChange={(e) => setF({ ...f, itemKey: e.target.value })}><option value="*">Mọi loại (giá chung)</option>{linen.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select></label>
      )}
      <label className="block">Đơn giá (đồng)<input inputMode="numeric" className={cn(ui.input, 'w-28')} value={groupDigits(f.unitPrice)} onChange={(e) => setF({ ...f, unitPrice: e.target.value.replace(/\D/g, '') })} /></label>
      <label className="block">Bộ phận bên nhận<select className={cn(ui.input, 'w-32')} value={f.receiverDept} onChange={(e) => setF({ ...f, receiverDept: e.target.value })}><option value="">Mặc định</option>{IC_RECEIVER_DEPTS.map((d) => <option key={d} value={d}>{DEPT_LABEL[d] ?? d}</option>)}</select></label>
      <label className="block">Hiệu lực từ<DateInput className={cn(ui.input, 'w-32')} value={f.effectiveFrom} onChange={(e) => setF({ ...f, effectiveFrom: e.target.value })} /></label>
      <GuardButton className={ui.primary} disabled={busy} missing={[!f.unitPrice && 'đơn giá', !f.providerPropertyId && 'cơ sở']} onClick={() => start(async () => {
        const r = await addIcRate({ ...f, itemKey: f.itemKey === '*' ? undefined : f.itemKey, receiverDept: f.receiverDept || undefined });
        setMsg(r.error ?? 'Đã thêm giá');
        if (!r.error) setF({ ...f, unitPrice: '' });
      })}>Thêm giá</GuardButton>
      {msg && <span role="status" className="w-full text-muted-foreground">{msg}</span>}
    </div>
  );
}

/** Lập hoá đơn nháp cho một kỳ từ chứng từ gốc (lượt giao bình, phiếu giặt đã nhận) */
export function GenerateForm({ props, from, to }: { props: Opt[]; from: string; to: string }) {
  const [f, setF] = useState({ fromPropertyId: props[0]?.id ?? '', periodFrom: from, periodTo: to });
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  const name = (id: string) => props.find((p) => p.id === id)?.name ?? id;
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <label className="block text-xs">Cơ sở cung cấp<select className={cn(ui.input, 'w-48')} value={f.fromPropertyId} onChange={(e) => setF({ ...f, fromPropertyId: e.target.value })}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className="block text-xs">Từ ngày<DateInput className={cn(ui.input, 'w-32')} value={f.periodFrom} onChange={(e) => setF({ ...f, periodFrom: e.target.value })} /></label>
      <label className="block text-xs">Đến ngày<DateInput className={cn(ui.input, 'w-32')} value={f.periodTo} onChange={(e) => setF({ ...f, periodTo: e.target.value })} /></label>
      <GuardButton className={ui.primary} disabled={busy} missing={[!f.fromPropertyId && 'cơ sở']} onClick={() => start(async () => {
        const r = await generateIc(f);
        if (r.error) return setMsg(r.error);
        const c = r.data?.created ?? [];
        const s = r.data?.skipped ?? [];
        setMsg([c.length ? `Đã lập ${c.length} hoá đơn nháp: ${c.map((x) => `${x.invoiceNo} (${money(x.total)})`).join(', ')}` : 'Không có chứng từ mới chưa lập hoá đơn trong kỳ', ...s.map((x) => `${name(x.toPropertyId)}: ${x.reason}`)].join('. '));
      })}>Lập hoá đơn nháp</GuardButton>
      {msg && <p role="status" className="w-full text-xs text-muted-foreground">{msg}</p>}
    </div>
  );
}

export function InvoiceActions({ id, invoiceNo, status, total, route }: { id: string; invoiceNo: string; status: string; total: string; route: string }) {
  const ask = useConfirm();
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  if (status === 'VOID') return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {status === 'DRAFT' && (
        <button className={ui.small} disabled={busy} onClick={async () => {
          if (!(await ask({ action: 'gl.ic_issue', subject: `${invoiceNo} · ${route}`, details: [`Tổng ${money(total)}`, 'Ghi Nợ 632 bên nhận, Có 5113 bên cung cấp, ngày cuối kỳ. Toàn chuỗi loại trừ khoản này.'] }))) return;
          start(async () => setMsg((await issueIc(id)).error ?? 'Đã phát hành'));
        }}>Phát hành</button>
      )}
      <button className={ui.small} disabled={busy} onClick={async () => {
        const ok = await ask({ action: 'gl.ic_void', subject: `${invoiceNo} · ${route}`, details: [status === 'ISSUED' ? 'Đã ghi sổ: lập chứng từ đảo ngày hôm nay.' : 'Bỏ hoá đơn nháp.', 'Chứng từ gốc được lập lại ở hoá đơn sau.'] });
        if (!ok) return;
        start(async () => setMsg((await voidIc(id, ok.reason ?? '')).error ?? 'Đã huỷ'));
      }}>Huỷ</button>
      {msg && <span role="status" className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}
