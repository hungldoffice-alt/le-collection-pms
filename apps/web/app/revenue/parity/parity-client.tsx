'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { fmtDate, parseDmy } from '@lc/shared';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { ackParity, saveOtaRates, scanParity } from './actions';

type Ch = { code: string; label: string };
type Rt = { roomTypeId: string; code: string; name: string };

/** Nhập giá OTA theo lưới hạng phòng × đêm cho một kênh, hoặc dán CSV: mã hạng;kênh;dd/mm/yyyy;giá */
export function OtaRateEntry({ pid, channels, types, dates, initial }: { pid: string; channels: Ch[]; types: Rt[]; dates: string[]; initial: Record<string, string> }) {
  const [ch, setCh] = useState(channels[0]?.code ?? '');
  const [v, setV] = useState<Record<string, string>>(initial);
  const [csv, setCsv] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const key = (t: string, d: string, c = ch) => `${t}|${d}|${c}`;
  const changed = Object.entries(v).filter(([k, x]) => x && x !== initial[k]);
  const save = () => start(async () => {
    const rates = changed.map(([k, rate]) => { const [roomTypeId, stayDate, channel] = k.split('|'); return { roomTypeId, stayDate, channel, rate }; });
    const r = await saveOtaRates(pid, rates, 'MANUAL');
    setMsg(r.error ?? `Đã lưu ${rates.length} giá, đã quét lại cảnh báo`);
  });
  const importCsv = () => start(async () => {
    const rates: { roomTypeId: string; stayDate: string; channel: string; rate: string }[] = [];
    const bad: number[] = [];
    csv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((l, i) => {
      const [code, chan, d, rate] = l.split(/[;,\t]/).map((x) => x.trim());
      const t = types.find((x) => x.code.toLowerCase() === (code ?? '').toLowerCase());
      const c = channels.find((x) => x.code.toLowerCase() === (chan ?? '').toLowerCase() || x.label.toLowerCase() === (chan ?? '').toLowerCase());
      const iso = parseDmy(d ?? '') || (/^\d{4}-\d{2}-\d{2}$/.test(d ?? '') ? d : '');
      const amount = (rate ?? '').replace(/\D/g, '');
      if (!t || !c || !iso || !amount) bad.push(i + 1);
      else rates.push({ roomTypeId: t.roomTypeId, stayDate: iso, channel: c.code, rate: amount });
    });
    if (bad.length) return setMsg(`Dòng không đọc được: ${bad.join(', ')} (dạng: mã hạng;kênh;dd/mm/yyyy;giá)`);
    const r = await saveOtaRates(pid, rates, 'CSV');
    setMsg(r.error ?? `Đã nhập ${rates.length} giá từ CSV`);
    if (!r.error) setCsv('');
  });
  return (
    <div className="space-y-2">
      <label className="block text-xs">Kênh<select className={cn(ui.input, 'w-48')} value={ch} onChange={(e) => setCh(e.target.value)}>{channels.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</select></label>
      <div tabIndex={0} role="region" aria-label="Bảng giá theo kênh" className="overflow-x-auto rounded-lg border border-border">
        <table className="text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground"><tr><th className="px-2 py-1.5 text-left">Hạng</th>{dates.map((d) => <th key={d} className="px-1 py-1.5">{fmtDate(d).slice(0, 5)}</th>)}</tr></thead>
          <tbody>
            {types.map((t) => (
              <tr key={t.roomTypeId} className="border-t border-border">
                <td className="whitespace-nowrap px-2 py-1">{t.code}</td>
                {dates.map((d) => (
                  <td key={d} className="px-1 py-1"><input aria-label={`${t.code} ${fmtDate(d)}`} inputMode="numeric" className="w-24 rounded border border-border px-1 py-0.5 text-right tabular-nums" value={v[key(t.roomTypeId, d)] ?? ''} onChange={(e) => setV((o) => ({ ...o, [key(t.roomTypeId, d)]: e.target.value.replace(/\D/g, '') }))} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <GuardButton className={ui.primary} disabled={pending} blocked={(!changed.length && 'Chưa có thay đổi nào để lưu.')} onClick={save}>Lưu {changed.length || ''} giá</GuardButton>
      <details className="text-sm">
        <summary className="cursor-pointer">Dán giá từ bảng tính (CSV)</summary>
        <textarea aria-label="Giá kênh dạng CSV (loại phòng;kênh;ngày;giá)" value={csv} onChange={(e) => setCsv(e.target.value)} rows={5} placeholder={'DLX;AGODA;20/12/2026;1500000'} className="mt-2 w-full rounded-md border border-border p-2 font-mono text-xs" />
        <GuardButton className={ui.ghost} disabled={pending} missing={[!csv.trim() && 'nội dung dán']} onClick={importCsv}>Nhập CSV</GuardButton>
      </details>
      {msg && <p role="status" className="text-xs text-muted-foreground">{msg}</p>}
    </div>
  );
}

export function AckAlert({ pid, id }: { pid: string; id: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  if (!open) return <button className={ui.small} onClick={() => setOpen(true)}>Ghi nhận</button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input aria-label="Đã xử lý thế nào" className={cn(ui.input, 'w-56')} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Đã báo kênh sửa giá / đổi giá web…" />
      <GuardButton className={ui.small} disabled={pending} missing={[note.trim().length < 5 && 'ghi chú (ít nhất 5 ký tự)']} onClick={() => start(async () => { const r = await ackParity(pid, id, note.trim()); setMsg(r.error ?? ''); if (!r.error) setOpen(false); })}>Lưu</GuardButton>
      {msg && <span role="alert" className="text-xs text-destructive">{msg}</span>}
    </span>
  );
}

export function ScanButton({ pid }: { pid: string }) {
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.ghost} disabled={pending} onClick={() => start(async () => setMsg((await scanParity(pid)).error ?? 'Đã quét lại'))}>Quét lại cảnh báo</button>
      {msg && <span role="status" className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}
