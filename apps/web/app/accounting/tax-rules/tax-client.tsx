'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { SC_MODE_LABEL, TAX_BASE_LABEL, TAX_BASES, TAX_RULE_PRESETS, type ScMode, type TaxBase } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { createTaxRule, previewTax, retireTaxRule, type Split } from './actions';

type Opt = { id: string; name: string };
const pct = (bp: string) => Math.round(Number((bp || '0').replace(',', '.')) * 100);

/** Thêm quy tắc thuế cho một bộ phận (cả chuỗi hoặc một cơ sở), từ mẫu có sẵn hoặc tự đặt */
export function RuleForm({ props, depts, today }: { props: Opt[]; depts: { code: string; name: string }[]; today: string }) {
  const blank = { propertyId: '', department: 'SPA', effectiveFrom: today, scMode: 'PROPERTY' as ScMode, scPct: '5', vatPct: '', vatBase: 'TAX_ON_SERVICE_CHARGE' as TaxBase, excisePct: '0', exciseBase: 'TAX_ON_SERVICE_CHARGE' as TaxBase, levyPct: '0', levyPerUnit: '', passThrough: false, note: '' };
  const [f, setF] = useState(blank);
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  const ask = useConfirm();
  const preset = (key: string) => {
    const p = TAX_RULE_PRESETS.find((x) => x.key === key);
    if (!p) return;
    if ('passThrough' in p) setF({ ...f, passThrough: true, scMode: 'NONE', excisePct: '0', levyPct: '0', levyPerUnit: '', note: f.note || p.label });
    else setF({ ...f, passThrough: false, excisePct: String(p.exciseBp / 100), note: f.note || p.label });
  };
  const submit = async () => {
    const body: Record<string, unknown> = {
      propertyId: f.propertyId || undefined, department: f.department, effectiveFrom: f.effectiveFrom, note: f.note.trim(),
      scMode: f.passThrough ? 'NONE' : f.scMode, vatBase: f.vatBase, passThrough: f.passThrough || undefined,
    };
    if (!f.passThrough) {
      if (f.scMode === 'CUSTOM') body.scBp = pct(f.scPct);
      if (f.vatPct !== '') body.vatBp = pct(f.vatPct);
      if (pct(f.excisePct)) Object.assign(body, { exciseBp: pct(f.excisePct), exciseBase: f.exciseBase });
      if (pct(f.levyPct)) body.levyBp = pct(f.levyPct);
      if (f.levyPerUnit) body.levyPerUnit = f.levyPerUnit;
    }
    const scope = f.propertyId ? props.find((p) => p.id === f.propertyId)?.name : 'Cả chuỗi';
    if (!(await ask({ action: 'tax.rule_create', subject: `${depts.find((d) => d.code === f.department)?.name ?? f.department} · ${scope}`, details: ['Áp cho phát sinh từ ngày hiệu lực; phát sinh đã ghi không tính lại.', 'Quy tắc không sửa được; muốn đổi thì ngừng dùng rồi thêm quy tắc mới.'] }))) return;
    start(async () => {
      const r = await createTaxRule(body);
      setMsg(r.error ?? 'Đã thêm quy tắc');
      if (!r.error) setF(blank);
    });
  };
  return (
    <div className="space-y-2 rounded-md bg-muted p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span>Điền nhanh theo ví dụ:</span>
        {TAX_RULE_PRESETS.map((p) => <button key={p.key} type="button" className={ui.small} onClick={() => preset(p.key)}>{p.label}</button>)}
      </div>
      <p className="text-muted-foreground">Ví dụ chỉ điền sẵn các ô, không tự bật. Kế toán xác nhận dịch vụ có thuộc diện thuế tiêu thụ đặc biệt hay không trước khi lưu.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Áp cho<select className={cn(ui.input, 'w-48')} value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value })}><option value="">Cả chuỗi (mặc định)</option>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="block">Bộ phận<select className={cn(ui.input, 'w-48')} value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}>{depts.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}</select></label>
        <label className="block">Hiệu lực từ<DateInput className={cn(ui.input, 'w-32')} value={f.effectiveFrom} onChange={(e) => setF({ ...f, effectiveFrom: e.target.value })} /></label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={f.passThrough} onChange={(e) => setF({ ...f, passThrough: e.target.checked })} /> Chi hộ, thu hộ (không doanh thu, không thuế)</label>
      </div>
      {!f.passThrough && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="block">Phí phục vụ<select className={cn(ui.input, 'w-32')} value={f.scMode} onChange={(e) => setF({ ...f, scMode: e.target.value as ScMode })}>{(Object.keys(SC_MODE_LABEL) as ScMode[]).map((m) => <option key={m} value={m}>{SC_MODE_LABEL[m]}</option>)}</select></label>
          {f.scMode === 'CUSTOM' && <label className="block">Tỷ lệ phí (%)<input className={cn(ui.input, 'w-16')} value={f.scPct} onChange={(e) => setF({ ...f, scPct: e.target.value })} /></label>}
          <label className="block">TTĐB (%)<input className={cn(ui.input, 'w-16')} value={f.excisePct} onChange={(e) => setF({ ...f, excisePct: e.target.value })} /></label>
          <label className="block">TTĐB tính trên<select className={cn(ui.input, 'w-44')} value={f.exciseBase} onChange={(e) => setF({ ...f, exciseBase: e.target.value as TaxBase })}>{TAX_BASES.map((b) => <option key={b} value={b}>{TAX_BASE_LABEL[b]}</option>)}</select></label>
          <label className="block">VAT (%, trống = theo bộ phận)<input className={cn(ui.input, 'w-16')} value={f.vatPct} onChange={(e) => setF({ ...f, vatPct: e.target.value })} /></label>
          <label className="block">VAT tính trên<select className={cn(ui.input, 'w-44')} value={f.vatBase} onChange={(e) => setF({ ...f, vatBase: e.target.value as TaxBase })}>{TAX_BASES.map((b) => <option key={b} value={b}>{TAX_BASE_LABEL[b]}</option>)}</select></label>
          <label className="block">Phí thu hộ (%)<input className={cn(ui.input, 'w-16')} value={f.levyPct} onChange={(e) => setF({ ...f, levyPct: e.target.value })} /></label>
          <label className="block">Phí thu hộ / đơn vị (đồng)<input inputMode="numeric" className={cn(ui.input, 'w-24')} value={f.levyPerUnit} onChange={(e) => setF({ ...f, levyPerUnit: e.target.value.replace(/\D/g, '') })} /></label>
        </div>
      )}
      <label className="block">Căn cứ (văn bản, ghi chú)<input className={ui.input} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="VD: Luật Thuế TTĐB 66/2025/QH15, dịch vụ mát-xa" /></label>
      <GuardButton className={ui.primary} disabled={busy} missing={[f.note.trim().length < 3 && 'ghi chú (ít nhất 3 ký tự)']} onClick={submit}>Thêm quy tắc</GuardButton>
      {msg && <p role="status" className="text-muted-foreground">{msg}</p>}
    </div>
  );
}

export function RetireButton({ id, label }: { id: string; label: string }) {
  const ask = useConfirm();
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-1">
      <button className={ui.small} disabled={busy} onClick={async () => {
        if (!(await ask({ action: 'tax.rule_retire', subject: label, details: ['Phát sinh từ giờ tính theo quy tắc khác đang hiệu lực, hoặc cách tính mặc định nếu không còn quy tắc.'], danger: true }))) return;
        start(async () => setMsg((await retireTaxRule(id)).error ?? 'Đã ngừng dùng'));
      }}>Ngừng dùng</button>
      {msg && <span role="status" className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}

/** Thử tính: khách trả bao nhiêu thì tách ra giá, phí phục vụ, TTĐB, phí thu hộ, VAT thế nào */
export function Preview({ props, depts }: { props: Opt[]; depts: { code: string; name: string }[] }) {
  const [f, setF] = useState({ propertyId: props[0]?.id ?? '', department: 'SPA', gross: '1474200' });
  const [out, setOut] = useState<{ rule: { describe: string } | null; split: Split } | null>(null);
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  const rows: [string, string][] = out ? [
    ['Giá dịch vụ (doanh thu)', out.split.net], ['Phí phục vụ', out.split.serviceCharge], ['Thuế TTĐB', out.split.excise], ['Phí thu hộ', out.split.levy], ['VAT', out.split.vat], ['Khách trả', out.split.gross],
  ] : [];
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-end gap-2 text-xs">
        <label className="block">Cơ sở<select className={cn(ui.input, 'w-48')} value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value })}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="block">Bộ phận<select className={cn(ui.input, 'w-48')} value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}>{depts.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}</select></label>
        <label className="block">Khách trả (đồng)<input inputMode="numeric" className={cn(ui.input, 'w-32')} value={f.gross} onChange={(e) => setF({ ...f, gross: e.target.value.replace(/\D/g, '') })} /></label>
        <GuardButton className={ui.ghost} disabled={busy} missing={[!f.gross && 'số tiền']} onClick={() => start(async () => { const r = await previewTax(f.propertyId, f.department, f.gross); setErr(r.error ?? ''); setOut(r.data ?? null); })}>Tính thử</GuardButton>
      </div>
      {err && <p role="alert" className="text-destructive">{err}</p>}
      {out && (
        <div className="max-w-md space-y-1">
          <p className="text-xs text-muted-foreground">{out.rule ? `Quy tắc: ${out.rule.describe}` : 'Không có quy tắc: tính như mặc định (phí phục vụ theo cơ sở, VAT theo bộ phận)'}</p>
          <div className="overflow-x-auto"><table className="w-full"><tbody>{rows.map(([k, v]) => <tr key={k} className="border-t border-border"><td className="py-1">{k}</td><td className="text-right tabular-nums">{money(v)}</td></tr>)}</tbody></table></div>
        </div>
      )}
    </div>
  );
}
