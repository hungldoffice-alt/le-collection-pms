'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { META_CHANNEL_LABEL, META_CHANNELS, META_COST_MODEL_LABEL, META_COST_MODELS, parseDmy, type MetaChannel } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { saveMetaCosts, saveMetaSetting } from './actions';

type Opt = { id: string; name: string };

export function SettingForm({ pid, channel, model, commissionBp }: { pid: string; channel: MetaChannel; model: string | null; commissionBp: number }) {
  const [m, setM] = useState(model ?? 'CPC');
  const [c, setC] = useState(String(commissionBp / 100));
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs">
      <select aria-label={`Cách tính phí ${META_CHANNEL_LABEL[channel]}`} className={cn(ui.input, 'w-48')} value={m} onChange={(e) => setM(e.target.value)}>{META_COST_MODELS.map((x) => <option key={x} value={x}>{META_COST_MODEL_LABEL[x]}</option>)}</select>
      {m === 'COMMISSION' && <label className="inline-flex items-center gap-1">Hoa hồng %<input className={cn(ui.input, 'w-16')} value={c} onChange={(e) => setC(e.target.value)} /></label>}
      <button className={ui.small} disabled={busy} onClick={() => start(async () => setMsg((await saveMetaSetting({ propertyId: pid, channel, costModel: m, commissionBp: m === 'COMMISSION' ? Math.round(Number(c.replace(',', '.') || 0) * 100) : undefined })).error ?? 'Đã lưu'))}>Lưu</button>
      {msg && <span role="status" className="text-muted-foreground">{msg}</span>}
    </span>
  );
}

/** Nhập chi phí theo ngày (từ báo cáo của Google / Tripadvisor), hoặc dán CSV: dd/mm/yyyy;lượt bấm;lượt hiển thị;chi phí */
export function CostEntry({ props, today }: { props: Opt[]; today: string }) {
  const [f, setF] = useState({ propertyId: props[0]?.id ?? '', channel: 'GOOGLE_HOTEL_ADS' as MetaChannel, date: today, clicks: '', impressions: '', cost: '' });
  const [csv, setCsv] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  const importCsv = () => start(async () => {
    const rows: { date: string; clicks: number; impressions?: number; cost: string }[] = [];
    const bad: number[] = [];
    csv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((l, i) => {
      const [d, clicks, imp, cost] = l.split(/[;\t]/).map((x) => x.trim());
      const iso = parseDmy(d ?? '') || (/^\d{4}-\d{2}-\d{2}$/.test(d ?? '') ? d : '');
      const c = (cost ?? '').replace(/\D/g, '');
      if (!iso || !/^\d+$/.test(clicks ?? '') || !c) bad.push(i + 1);
      else rows.push({ date: iso, clicks: Number(clicks), impressions: imp && /^\d+$/.test(imp) ? Number(imp) : undefined, cost: c });
    });
    if (bad.length) return setMsg(`Dòng không đọc được: ${bad.join(', ')} (dạng: dd/mm/yyyy;lượt bấm;lượt hiển thị;chi phí)`);
    const r = await saveMetaCosts({ propertyId: f.propertyId, channel: f.channel, rows, source: 'CSV' });
    setMsg(r.error ?? `Đã nhập ${rows.length} ngày`);
    if (!r.error) setCsv('');
  });
  return (
    <div className="space-y-2 rounded-md bg-muted p-3 text-xs">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Cơ sở<select className={cn(ui.input, 'w-48')} value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value })}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="block">Kênh<select className={cn(ui.input, 'w-40')} value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value as MetaChannel })}>{META_CHANNELS.map((c) => <option key={c} value={c}>{META_CHANNEL_LABEL[c]}</option>)}</select></label>
        <label className="block">Ngày<DateInput className={cn(ui.input, 'w-32')} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
        <label className="block">Lượt bấm<input inputMode="numeric" className={cn(ui.input, 'w-20')} value={f.clicks} onChange={(e) => setF({ ...f, clicks: e.target.value.replace(/\D/g, '') })} /></label>
        <label className="block">Lượt hiển thị<input inputMode="numeric" className={cn(ui.input, 'w-24')} value={f.impressions} onChange={(e) => setF({ ...f, impressions: e.target.value.replace(/\D/g, '') })} /></label>
        <label className="block">Chi phí (đồng)<input inputMode="numeric" className={cn(ui.input, 'w-28')} value={groupDigits(f.cost)} onChange={(e) => setF({ ...f, cost: e.target.value.replace(/\D/g, '') })} /></label>
        <GuardButton className={ui.primary} disabled={busy} missing={[!f.clicks && 'số lượt bấm', !f.cost && 'chi phí']} onClick={() => start(async () => {
          const r = await saveMetaCosts({ propertyId: f.propertyId, channel: f.channel, rows: [{ date: f.date, clicks: Number(f.clicks), impressions: f.impressions ? Number(f.impressions) : undefined, cost: f.cost }], source: 'MANUAL' });
          setMsg(r.error ?? 'Đã lưu');
          if (!r.error) setF({ ...f, clicks: '', impressions: '', cost: '' });
        })}>Lưu ngày</GuardButton>
      </div>
      <details>
        <summary className="cursor-pointer">Dán nhiều ngày (CSV)</summary>
        <textarea aria-label="Số liệu meta-search dạng CSV" value={csv} onChange={(e) => setCsv(e.target.value)} rows={4} placeholder={'01/12/2026;120;8000;450000'} className="mt-2 w-full rounded-md border border-border p-2 font-mono text-xs" />
        <GuardButton className={ui.ghost} disabled={busy} missing={[!csv.trim() && 'nội dung dán']} onClick={importCsv}>Nhập CSV</GuardButton>
      </details>
      {msg && <p role="status" className="text-muted-foreground">{msg}</p>}
    </div>
  );
}
