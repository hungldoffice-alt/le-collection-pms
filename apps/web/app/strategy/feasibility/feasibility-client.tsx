'use client';
import { useState, useTransition } from 'react';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { simulate, type FeasResult } from './actions';

const SRC: Record<string, string> = { input: 'nhập', chain: 'số chuỗi', default: 'mặc định' };
const pct = (v: number | null) => (v === null ? '–' : `${(v * 100).toFixed(1).replace('.', ',')}%`);
const tr = (v: number) => `${(v / 1e6).toFixed(0)}tr`;

/** Phase 77: nhập thông số cơ sở dự kiến; ô bỏ trống lấy số bình quân của chuỗi */
export function FeasibilityForm() {
  const [f, setF] = useState({ rooms: '30', capex: '', adr: '', occupancy: '', rampMonths: '6', otherRevenuePct: '', directCostPct: '', commissionPct: '15', fixedMonthly: '' });
  const [res, setRes] = useState<FeasResult | null>(null);
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  const field = (k: keyof typeof f, label: string, hint?: string) => (
    <label className="text-sm">{label}<input className={cn(ui.input, 'mt-1')} inputMode="decimal" placeholder={hint ?? 'theo chuỗi'} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value.replace(/[^\d.,]/g, '') })} /></label>
  );
  const n = (v: string) => Number(v.replace(',', '.'));
  const run = () => start(async () => {
    const body: Record<string, unknown> = { rooms: Number(f.rooms), capex: f.capex.replace(/\D/g, '') || '0' };
    if (f.adr) body.adr = f.adr.replace(/\D/g, '');
    if (f.fixedMonthly) body.fixedMonthly = f.fixedMonthly.replace(/\D/g, '');
    if (f.occupancy) body.occupancy = n(f.occupancy) / 100;
    if (f.rampMonths) body.rampMonths = Number(f.rampMonths);
    if (f.otherRevenuePct) body.otherRevenuePct = n(f.otherRevenuePct) / 100;
    if (f.directCostPct) body.directCostPct = n(f.directCostPct) / 100;
    if (f.commissionPct) body.commissionPct = n(f.commissionPct) / 100;
    const r = await simulate(body);
    setErr(r.error ?? '');
    setRes(r.data ?? null);
  });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-3">
        {field('rooms', 'Số phòng', '30')}
        {field('capex', 'Vốn đầu tư + chi phí trước khai trương (VND)', 'vd 15000000000')}
        {field('adr', 'Giá phòng bình quân (VND)')}
        {field('occupancy', 'Công suất ổn định (%)')}
        {field('rampMonths', 'Số tháng đạt công suất', '6')}
        {field('otherRevenuePct', 'Doanh thu khác / doanh thu phòng (%)')}
        {field('directCostPct', 'Chi phí trực tiếp / doanh thu (%)')}
        {field('commissionPct', 'Hoa hồng OTA, đại lý (%)', '15')}
        {field('fixedMonthly', 'Chi phí cố định mỗi tháng (VND)')}
        <button className={cn(ui.primary, 'sm:col-span-3')} disabled={busy || !Number(f.rooms)} onClick={run}>Mô phỏng 36 tháng</button>
        {err && <p role="alert" className="text-sm text-destructive sm:col-span-3">{err}</p>}
      </div>
      {res && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">Công suất hoà vốn</div><div className="text-xl font-semibold">{pct(res.breakEvenOccupancy)}</div></div>
            <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">Thu hồi vốn</div><div className="text-xl font-semibold">{res.paybackMonth ? `tháng ${res.paybackMonth}` : 'chưa trong 36 tháng'}</div></div>
            <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">GOP tháng khi ổn định</div><div className="text-xl font-semibold">{money(res.stabilizedMonthlyGop)}</div></div>
            <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">Luỹ kế cuối kỳ (sau vốn)</div><div className="text-xl font-semibold">{money(res.months[res.months.length - 1].cumulative)}</div></div>
          </div>
          <p className="text-xs text-muted-foreground">Thông số dùng: giá {money(res.input.adr)} ({SRC[res.sources.adr]}), công suất {pct(res.input.occupancy)} ({SRC[res.sources.occupancy]}), doanh thu khác {pct(res.input.otherRevenuePct)} ({SRC[res.sources.otherRevenuePct]}), chi phí trực tiếp {pct(res.input.directCostPct)} ({SRC[res.sources.directCostPct]}), hoa hồng {pct(res.input.commissionPct)} ({SRC[res.sources.commissionPct]}), cố định {money(res.input.fixedMonthly)}/tháng ({SRC[res.sources.fixedMonthly]}).</p>
          <section>
            <h3 className="mb-1 font-medium">Độ nhạy: GOP tháng ổn định theo giá × công suất</h3>
            <div className="overflow-x-auto"><table className="text-sm">
              <thead><tr><th className="px-2 text-left text-muted-foreground">Giá \ công suất</th>{res.sensitivity[0].cells.map((c) => <th key={c.occupancy} className="px-2 text-right text-muted-foreground">{pct(c.occupancy)}</th>)}</tr></thead>
              <tbody>{res.sensitivity.map((r) => (
                <tr key={r.adrFactor} className="border-t border-border"><td className="px-2 py-1">{money(r.adr)} ({Math.round((r.adrFactor - 1) * 100) >= 0 ? '+' : ''}{Math.round((r.adrFactor - 1) * 100)}%)</td>
                  {r.cells.map((c) => <td key={c.occupancy} className={cn('px-2 text-right tabular-nums', c.monthlyGop < 0 && 'text-destructive')} title={c.paybackMonth ? `Thu hồi vốn tháng ${c.paybackMonth}` : 'Chưa thu hồi trong kỳ'}>{tr(c.monthlyGop)}</td>)}</tr>
              ))}</tbody>
            </table></div>
          </section>
          <details>
            <summary className="cursor-pointer text-sm font-medium">Dòng tiền từng tháng</summary>
            <div className="overflow-x-auto"><table className="mt-2 w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th>Tháng</th><th className="text-right">Công suất</th><th className="text-right">Doanh thu</th><th className="text-right">GOP</th><th className="text-right">Luỹ kế</th></tr></thead>
              <tbody>{res.months.map((m) => <tr key={m.month} className="border-t border-border"><td>{m.month}</td><td className="text-right tabular-nums">{pct(m.occupancy)}</td><td className="text-right tabular-nums">{money(m.revenue)}</td><td className={cn('text-right tabular-nums', m.gop < 0 && 'text-destructive')}>{money(m.gop)}</td><td className={cn('text-right tabular-nums', m.cumulative < 0 && 'text-destructive')}>{money(m.cumulative)}</td></tr>)}</tbody>
            </table></div>
          </details>
        </div>
      )}
    </div>
  );
}
