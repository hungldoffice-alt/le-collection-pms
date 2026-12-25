'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { fmtDate, parseDmy } from '@lc/shared';
import { ui } from '@/lib/ui';
import { addCompset, saveCompsetRates, toggleCompset } from './actions';

export function AddCompset({ pid }: { pid: string }) {
  const [name, setName] = useState('');
  const [ref, setRef] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Tên khách sạn đối thủ" aria-label="Tên khách sạn đối thủ" className="w-56 rounded-md border border-border px-2 py-1.5" />
      <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Ghi chú tra giá (tên trên Agoda / Booking…)" aria-label="Ghi chú tra giá (tên trên Agoda / Booking…)" className="w-72 rounded-md border border-border px-2 py-1.5" />
      <GuardButton className={ui.ghost} disabled={pending} missing={[name.trim().length < 2 && 'tên (ít nhất 2 ký tự)']} onClick={() => start(async () => { const r = await addCompset(pid, name.trim(), ref.trim()); setMsg(r.error ?? 'Đã thêm'); if (!r.error) { setName(''); setRef(''); } })}>Thêm đối thủ</GuardButton>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </div>
  );
}

export function ToggleCompset({ pid, id, active }: { pid: string; id: string; active: boolean }) {
  const [pending, start] = useTransition();
  return <button className={ui.small} disabled={pending} onClick={() => start(async () => void (await toggleCompset(pid, id, !active)))}>{active ? 'Ngừng theo dõi' : 'Theo dõi lại'}</button>;
}

/** Nhập giá theo lưới ngày × đối thủ, hoặc dán CSV: tên đối thủ;dd/mm/yyyy;giá */
export function RateGrid({ pid, dates, compsets, initial }: { pid: string; dates: string[]; compsets: { id: string; name: string }[]; initial: Record<string, string> }) {
  const [v, setV] = useState<Record<string, string>>(initial);
  const [csv, setCsv] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const changed = Object.entries(v).filter(([k, x]) => x && x !== initial[k]);
  const save = () => start(async () => {
    const rates = changed.map(([k, rate]) => { const [compsetId, stayDate] = k.split('|'); return { compsetId, stayDate, rate }; });
    const r = await saveCompsetRates(pid, rates, 'MANUAL');
    setMsg(r.error ?? `Đã lưu ${rates.length} giá`);
  });
  const importCsv = () => start(async () => {
    const rates: { compsetId: string; stayDate: string; rate: string }[] = [];
    const bad: number[] = [];
    csv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((l, i) => {
      const [name, d, rate] = l.split(/[;,\t]/).map((x) => x.trim());
      const c = compsets.find((x) => x.name.toLowerCase() === (name ?? '').toLowerCase());
      const iso = parseDmy(d ?? '') || (/^\d{4}-\d{2}-\d{2}$/.test(d ?? '') ? d : '');
      const amount = (rate ?? '').replace(/\D/g, '');
      if (!c || !iso || !amount) bad.push(i + 1);
      else rates.push({ compsetId: c.id, stayDate: iso, rate: amount });
    });
    if (bad.length) return setMsg(`Dòng không đọc được: ${bad.join(', ')} (dạng: tên đối thủ;dd/mm/yyyy;giá)`);
    const r = await saveCompsetRates(pid, rates, 'CSV');
    setMsg(r.error ?? `Đã nhập ${rates.length} giá từ CSV`);
    if (!r.error) setCsv('');
  });
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground"><tr><th className="px-2 py-1.5 text-left">Đối thủ</th>{dates.map((d) => <th key={d} className="px-1 py-1.5">{fmtDate(d).slice(0, 5)}</th>)}</tr></thead>
          <tbody>
            {compsets.map((c) => (
              <tr key={c.id} className="border-t border-border">
                <td className="px-2 py-1 whitespace-nowrap">{c.name}</td>
                {dates.map((d) => (
                  <td key={d} className="px-1 py-1"><input aria-label={`${c.name} ${fmtDate(d)}`} inputMode="numeric" className="w-24 rounded border border-border px-1 py-0.5 text-right tabular-nums" value={v[`${c.id}|${d}`] ?? ''} onChange={(e) => setV((o) => ({ ...o, [`${c.id}|${d}`]: e.target.value.replace(/\D/g, '') }))} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <GuardButton className={ui.primary} disabled={pending} blocked={(!changed.length && 'Chưa có thay đổi nào để lưu.')} onClick={save}>Lưu {changed.length || ''} giá</GuardButton>
      <details className="text-sm">
        <summary className="cursor-pointer">Dán giá từ bảng tính (CSV)</summary>
        <textarea value={csv} onChange={(e) => setCsv(e.target.value)} rows={5} placeholder={'Đối thủ A;20/12/2026;1500000'} className="mt-2 w-full rounded-md border border-border p-2 font-mono text-xs" />
        <GuardButton className={ui.ghost} disabled={pending} missing={[!csv.trim() && 'nội dung dán']} onClick={importCsv}>Nhập CSV</GuardButton>
      </details>
      {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
    </div>
  );
}
