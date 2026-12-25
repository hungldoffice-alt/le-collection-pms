'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { createFctInvoice, setAgentFct } from '../actions';

export type FctAgent = { id: string; code: string; name: string; isForeign: boolean; fctVatBp: number; fctCitBp: number; fctGrossUp: boolean };

function useRun() {
  const router = useRouter();
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string }>, ok: string, done?: () => void) => start(async () => {
    const r = await fn();
    setMsg(r.error ?? ok);
    if (!r.error) { done?.(); router.refresh(); }
  });
  return { msg, busy, go };
}

/** Đánh dấu đối tác là nhà thầu nước ngoài (OTA không có pháp nhân VN) và tỷ lệ thuế */
export function AgentFctRow({ a }: { a: FctAgent }) {
  const { msg, busy, go } = useRun();
  const [f, setF] = useState({ isForeign: a.isForeign, vat: String(a.fctVatBp / 100), cit: String(a.fctCitBp / 100), grossUp: a.fctGrossUp });
  const dirty = f.isForeign !== a.isForeign || Number(f.vat) * 100 !== a.fctVatBp || Number(f.cit) * 100 !== a.fctCitBp || f.grossUp !== a.fctGrossUp;
  return (
    <tr className="border-t border-border">
      <td className="py-2">{a.code}<div className="text-xs text-muted-foreground">{a.name}</div></td>
      <td><label className="inline-flex items-center gap-1"><input type="checkbox" checked={f.isForeign} onChange={(e) => setF({ ...f, isForeign: e.target.checked })} />Nước ngoài</label></td>
      <td><input aria-label="VAT %" className={`${ui.input} w-20`} inputMode="decimal" value={f.vat} disabled={!f.isForeign} onChange={(e) => setF({ ...f, vat: e.target.value })} /></td>
      <td><input aria-label="TNDN %" className={`${ui.input} w-20`} inputMode="decimal" value={f.cit} disabled={!f.isForeign} onChange={(e) => setF({ ...f, cit: e.target.value })} /></td>
      <td><label className="inline-flex items-center gap-1"><input type="checkbox" checked={f.grossUp} disabled={!f.isForeign} onChange={(e) => setF({ ...f, grossUp: e.target.checked })} />Gộp thuế (gross-up)</label></td>
      <td className="text-right">
        <GuardButton className={ui.small} disabled={busy} blocked={(!dirty && 'Chưa có thay đổi nào để lưu.')} onClick={() => go(() => setAgentFct(a.id, { isForeign: f.isForeign, fctVatBp: Math.round(Number(f.vat) * 100), fctCitBp: Math.round(Number(f.cit) * 100), fctGrossUp: f.grossUp }), 'Đã lưu')}>Lưu</GuardButton>
        {msg && <div className="text-xs text-muted-foreground">{msg}</div>}
      </td>
    </tr>
  );
}

/** Ghi nhận hoá đơn hoa hồng của OTA nước ngoài: Nợ 6417 / Có 331, kèm bút toán thuế nhà thầu */
export function FctInvoiceForm({ agents, properties }: { agents: FctAgent[]; properties: { id: string; name: string }[] }) {
  const { msg, busy, go } = useRun();
  const [f, setF] = useState({ propertyId: properties[0]?.id ?? '', agentId: agents[0]?.id ?? '', invoiceNo: '', invoiceDate: '', commission: '' });
  if (agents.length === 0) return <p className="text-sm text-muted-foreground">Chưa có đối tác nào đánh dấu nước ngoài.</p>;
  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <h3 className="text-sm font-medium">Ghi hoá đơn hoa hồng OTA</h3>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-xs">Cơ sở<select className={ui.input} value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value })}>{properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="text-xs">Đối tác<select className={ui.input} value={f.agentId} onChange={(e) => setF({ ...f, agentId: e.target.value })}>{agents.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
        <label className="text-xs">Số hoá đơn<input className={ui.input} value={f.invoiceNo} onChange={(e) => setF({ ...f, invoiceNo: e.target.value })} /></label>
        <label className="text-xs">Ngày hoá đơn<DateInput value={f.invoiceDate} onChange={(e) => setF({ ...f, invoiceDate: e.target.value })} /></label>
        <label className="text-xs">Hoa hồng (VND)<input className={ui.input} inputMode="numeric" value={f.commission} onChange={(e) => setF({ ...f, commission: e.target.value.replace(/\D/g, '') })} /></label>
      </div>
      <div className="flex items-center gap-2">
        <GuardButton className={ui.primary} disabled={busy} missing={[!f.invoiceNo.trim() && 'số hoá đơn', !f.invoiceDate && 'ngày hoá đơn', !f.commission && 'hoa hồng']} onClick={() => go(() => createFctInvoice({ ...f, invoiceNo: f.invoiceNo.trim() }), 'Đã ghi sổ hoá đơn và thuế nhà thầu', () => setF({ ...f, invoiceNo: '', commission: '' }))}>Ghi sổ</GuardButton>
        {msg && <span className="text-sm text-muted-foreground">{msg}</span>}
      </div>
    </div>
  );
}
