'use client';
import { FileInput } from '@/components/pms/file-input';
import { GuardButton } from '@/components/pms/guard-button';
import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useConfirm } from '@/components/pms/confirm';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { createManifest, recordLog, resolveExceedance, returnedManifest, savePlant, transferManifest, voidManifest } from './actions';

export type Limits = { phMin: number | null; phMax: number | null; bod5: number | null; cod: number | null; tss: number | null; nh4: number | null; totalN: number | null; totalP: number | null; coliform: number | null; oilGrease: number | null };
export type Plant = { id: string; code: string; name: string; kind: string; standard: string; column: string | null; designCapacityM3: number | null; permitRef: string | null; isActive: boolean; limits: Limits };

const LAB: [keyof Limits, string, string][] = [
  ['bod5', 'BOD5', 'mg/L'], ['cod', 'COD', 'mg/L'], ['tss', 'TSS', 'mg/L'], ['nh4', 'Amoni (NH4+ theo N)', 'mg/L'],
  ['totalN', 'Tổng N', 'mg/L'], ['totalP', 'Tổng P', 'mg/L'], ['coliform', 'Coliform', 'MPN/100 mL'], ['oilGrease', 'Dầu mỡ động thực vật', 'mg/L'],
];
const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
const okNum = (v: string) => v.trim() === '' || Number.isFinite(Number(v.replace(',', '.')));
const dec = (v: string) => v.replace(/[^\d.,]/g, '');

/** Khai báo / sửa trạm: QCVN 14:2025 cột A/B/C, hoặc giới hạn theo giấy phép môi trường (chặt hơn thì ghi đè) */
export function PlantForm({ propertyId, plant }: { propertyId: string; plant?: Plant }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(plant?.code ?? '');
  const [name, setName] = useState(plant?.name ?? '');
  const [kind, setKind] = useState(plant?.kind ?? 'DOMESTIC');
  const [standard, setStandard] = useState(plant?.standard ?? 'QCVN14_2025');
  const [column, setColumn] = useState(plant?.column ?? 'B');
  const [cap, setCap] = useState(plant?.designCapacityM3 != null ? String(plant.designCapacityM3) : '');
  const [permit, setPermit] = useState(plant?.permitRef ?? '');
  const [lim, setLim] = useState<Record<string, string>>({});
  const [active, setActive] = useState(plant?.isActive ?? true);
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  if (!open) return <button className={plant ? ui.small : ui.ghost} onClick={() => setOpen(true)}>{plant ? 'Sửa' : 'Khai báo trạm xử lý'}</button>;
  const valid = /^[A-Z0-9_-]{2,20}$/.test(code) && name.trim().length >= 2 && okNum(cap) && Object.values(lim).every(okNum) && (standard !== 'CUSTOM' || permit.trim().length >= 2);
  return (
    <form
      className="w-full space-y-2 rounded-lg border border-border p-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const body: Record<string, unknown> = { code, name: name.trim(), kind, standard, column: standard === 'QCVN14_2025' ? column : null, designCapacityM3: numOrNull(cap), permitRef: permit.trim() || null, isActive: active };
          const keyMap: Record<string, string> = { phMin: 'phMin', phMax: 'phMax', bod5: 'bod5Max', cod: 'codMax', tss: 'tssMax', nh4: 'nh4Max', totalN: 'totalNMax', totalP: 'totalPMax', coliform: 'coliformMax', oilGrease: 'oilGreaseMax' };
          for (const [k, v] of Object.entries(lim)) if (v.trim() !== '') body[keyMap[k]] = numOrNull(v);
          const r = await savePlant(propertyId, plant?.id ?? null, body);
          setErr(r.error ?? '');
          if (!r.error) setOpen(false);
        });
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-xs">Mã trạm<input className={cn(ui.input, 'block w-32')} value={code} disabled={!!plant} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="HTXL-01" /></label>
        <label className="block text-xs">Tên<input className={cn(ui.input, 'block w-64')} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></label>
        <label className="block text-xs">Loại nước thải
          <select className={cn(ui.input, 'block w-56')} value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="DOMESTIC">Sinh hoạt (khu nghỉ, khách sạn)</option><option value="LAUNDRY">Xưởng giặt</option><option value="OTHER">Khác</option>
          </select>
        </label>
        <label className="block text-xs">Công suất thiết kế (m³/ngày)<input inputMode="decimal" className={cn(ui.input, 'block w-28 text-right')} value={cap} onChange={(e) => setCap(dec(e.target.value))} /></label>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-xs">Quy chuẩn
          <select className={cn(ui.input, 'block w-72')} value={standard} onChange={(e) => setStandard(e.target.value)}>
            <option value="QCVN14_2025">QCVN 14:2025/BTNMT (nước thải sinh hoạt)</option><option value="CUSTOM">Theo giấy phép môi trường (tự khai)</option>
          </select>
        </label>
        {standard === 'QCVN14_2025' && (
          <label className="block text-xs">Cột áp dụng
            <select className={cn(ui.input, 'block w-72')} value={column} onChange={(e) => setColumn(e.target.value)}>
              <option value="A">Cột A: xả vào nguồn nước dùng cấp nước sinh hoạt</option><option value="B">Cột B: chưa xác định vùng, nguồn khác</option><option value="C">Cột C: hệ thống thoát nước có xử lý tập trung</option>
            </select>
          </label>
        )}
        <label className="block text-xs">Số giấy phép môi trường<input className={cn(ui.input, 'block w-48')} value={permit} onChange={(e) => setPermit(e.target.value)} maxLength={120} /></label>
        {plant && <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />Đang vận hành</label>}
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground">Giới hạn chặt hơn theo giấy phép (bỏ trống = theo quy chuẩn)</summary>
        <div className="mt-2 flex flex-wrap gap-2">
          {([['phMin', 'pH tối thiểu'], ['phMax', 'pH tối đa'], ...LAB.map(([k, l]) => [k, l])] as [string, string][]).map(([k, l]) => (
            <label key={k} className="block text-xs">{l}<input inputMode="decimal" className={cn(ui.input, 'block w-24 text-right', !okNum(lim[k] ?? '') && 'border-destructive')} value={lim[k] ?? ''} onChange={(e) => setLim((x) => ({ ...x, [k]: dec(e.target.value) }))} /></label>
          ))}
        </div>
      </details>
      <div className="flex gap-2">
        <GuardButton className={ui.primary} disabled={busy} missing={[!valid]}>{plant ? 'Lưu trạm' : 'Thêm trạm'}</GuardButton>
        <button type="button" className={ui.ghost} onClick={() => setOpen(false)}>Đóng</button>
      </div>
      {standard === 'CUSTOM' && !permit.trim() && <p className="text-xs text-muted-foreground">Giới hạn tự khai cần số giấy phép môi trường.</p>}
      {err && <p className="text-xs text-destructive">{err}</p>}
    </form>
  );
}

/** Nhật ký ngày: lưu lượng, pH đo tại chỗ, hoá chất; số đo phòng thí nghiệm khi có phiếu kết quả. Ghi rồi không sửa, sai thì ghi bản sửa. */
export function LogForm({ plants, today, correct }: { plants: Plant[]; today: string; correct?: { id: string; plantId: string; logDate: string } }) {
  const [plantId, setPlant] = useState(correct?.plantId ?? plants[0]?.id ?? '');
  const [logDate, setDate] = useState(correct?.logDate ?? today);
  const [v, setV] = useState<Record<string, string>>({});
  const [labRef, setLabRef] = useState('');
  const [chem, setChem] = useState('');
  const [chemQty, setChemQty] = useState('');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const set = (k: string, x: string) => setV((o) => ({ ...o, [k]: dec(x) }));
  const hasLab = LAB.some(([k]) => (v[k] ?? '').trim() !== '');
  const valid = plantId && logDate && (v.discharge ?? '').trim() !== '' && Object.values(v).every(okNum) && (!hasLab || labRef.trim().length > 0) && (!correct || reason.trim().length >= 10) && (!chem.trim() || okNum(chemQty));
  const field = (k: string, label: string, w = 'w-24') => (
    <label key={k} className="block text-xs">{label}<input inputMode="decimal" className={cn(ui.input, 'block text-right', w, !okNum(v[k] ?? '') && 'border-destructive')} value={v[k] ?? ''} onChange={(e) => set(k, e.target.value)} /></label>
  );
  return (
    <form
      className="space-y-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const body: Record<string, unknown> = { logDate, dischargeM3: numOrNull(v.discharge ?? ''), influentPh: numOrNull(v.influentPh ?? ''), effluentPh: numOrNull(v.effluentPh ?? ''), labRef: labRef.trim() || null, note: note.trim() || null };
          for (const [k] of LAB) if ((v[k] ?? '').trim() !== '') body[k] = numOrNull(v[k]);
          if (chem.trim() && chemQty.trim()) body.chemicals = [{ name: chem.trim(), qty: numOrNull(chemQty), unit: 'kg' }];
          if (correct) Object.assign(body, { correctsId: correct.id, correctionReason: reason.trim() });
          const r = await recordLog(plantId, body);
          if (r.error) return setMsg({ err: r.error });
          const ex = r.data?.exceeded.length ?? 0;
          setMsg({ ok: ex ? `Đã ghi. Vượt chuẩn ${ex} chỉ tiêu: đã mở phiếu sửa chữa và báo quản lý.` : 'Đã ghi nhật ký' });
          setV({}); setLabRef(''); setChem(''); setChemQty(''); setNote(''); setReason('');
        });
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        {!correct && (
          <label className="block text-xs">Trạm
            <select className={cn(ui.input, 'block w-48')} value={plantId} onChange={(e) => setPlant(e.target.value)}>{plants.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}</select>
          </label>
        )}
        {!correct && <label className="block text-xs">Ngày<div className="w-36"><DateInput value={logDate} onChange={(e) => setDate(e.target.value)} className={ui.input} /></div></label>}
        {field('discharge', 'Lưu lượng xả (m³)', 'w-28')}
        {field('influentPh', 'pH vào')}
        {field('effluentPh', 'pH ra')}
        <label className="block text-xs">Hoá chất đã dùng<input className={cn(ui.input, 'block w-36')} value={chem} onChange={(e) => setChem(e.target.value)} placeholder="Chlorine" maxLength={80} /></label>
        <label className="block text-xs">Số kg<input inputMode="decimal" className={cn(ui.input, 'block w-20 text-right')} value={chemQty} onChange={(e) => setChemQty(dec(e.target.value))} /></label>
      </div>
      <details className="text-xs" open={hasLab}>
        <summary className="cursor-pointer text-muted-foreground">Kết quả phòng thí nghiệm (khi có phiếu)</summary>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          {LAB.map(([k, l, u]) => field(k, `${l} (${u})`, 'w-28'))}
          <label className="block text-xs">Số phiếu kết quả<input className={cn(ui.input, 'block w-40', hasLab && !labRef.trim() && 'border-destructive')} value={labRef} onChange={(e) => setLabRef(e.target.value)} maxLength={80} /></label>
        </div>
      </details>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-xs">Ghi chú<input className={cn(ui.input, 'block w-80')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} /></label>
        {correct && <label className="block text-xs">Lý do sửa (từ 10 ký tự)<input className={cn(ui.input, 'block w-80')} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></label>}
        <GuardButton className={ui.primary} disabled={busy} missing={[!valid]}>{correct ? 'Ghi bản sửa' : 'Ghi nhật ký'}</GuardButton>
      </div>
      {hasLab && !labRef.trim() && <p className="text-xs text-muted-foreground">Có số đo phòng thí nghiệm thì ghi số phiếu kết quả.</p>}
      {msg.ok && <p className="text-xs text-success">{msg.ok}</p>}
      {msg.err && <p className="text-xs text-destructive">{msg.err}</p>}
    </form>
  );
}

export function CorrectLog({ log, plants }: { log: { id: string; plantId: string; logDate: string }; plants: Plant[] }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button className={ui.small} onClick={() => setOpen(true)}>Ghi bản sửa</button>;
  return (
    <div className="mt-2 rounded-md border border-border p-2">
      <LogForm plants={plants} today={log.logDate} correct={log} />
      <button className={cn(ui.ghost, 'mt-1')} onClick={() => setOpen(false)}>Đóng</button>
    </div>
  );
}

export function ResolveExceedance({ id, subject }: { id: string; subject: string }) {
  const ask = useConfirm();
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input className={cn(ui.input, 'w-72')} placeholder="Biện pháp khắc phục đã làm" aria-label="Biện pháp khắc phục" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} />
      <GuardButton className={ui.small} disabled={busy} missing={[text.trim().length < 10 && 'nội dung (ít nhất 10 ký tự)']} onClick={async () => {
        if (!(await ask({ action: 'env.exceedance_resolve', subject, details: [text.trim()] }))) return;
        start(async () => setErr((await resolveExceedance(id, text.trim())).error ?? ''));
      }}>Đóng sự cố</GuardButton>
      {err && <span className="block text-xs text-destructive">{err}</span>}
    </span>
  );
}

const HAZ = [
  ['FLUORESCENT', 'Bóng đèn huỳnh quang, đèn có thuỷ ngân', '16 01 06'], ['BATTERY', 'Pin các loại', ''], ['LEAD_ACID_BATTERY', 'Ắc quy chì', '19 06 01'],
  ['CHEMICAL_CONTAINER', 'Bao bì dính hoá chất (tẩy rửa, hồ bơi)', ''], ['WASTE_OIL', 'Dầu nhớt thải (máy phát, xe)', '17 02 03'], ['INK_TONER', 'Hộp mực in thải', '08 02 04'],
  ['ELECTRONIC', 'Thiết bị điện, điện tử thải', ''], ['MEDICAL', 'Chất thải y tế (phòng sơ cứu)', ''], ['OTHER', 'Khác', ''],
] as const;

export function HazForm({ propertyId, today }: { propertyId: string; today: string }) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState('FLUORESCENT');
  const [code, setCode] = useState('16 01 06');
  const [desc, setDesc] = useState('');
  const [kg, setKg] = useState('');
  const [units, setUnits] = useState('');
  const [from, setFrom] = useState(today);
  const [loc, setLoc] = useState('');
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  if (!open) return <button className={ui.ghost} onClick={() => setOpen(true)}>Ghi lô chất thải nguy hại</button>;
  const valid = /^\d{2} \d{2} \d{2}$/.test(code) && desc.trim().length >= 3 && Number(kg.replace(',', '.')) > 0 && (!units || /^\d+$/.test(units)) && from;
  return (
    <form
      className="flex flex-wrap items-end gap-2 rounded-lg border border-border p-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await createManifest(propertyId, { category, wasteCode: code, description: desc.trim(), quantityKg: Number(kg.replace(',', '.')), unitCount: units ? Number(units) : null, storedFrom: from, storageLocation: loc.trim() || null });
          setErr(r.error ?? '');
          if (!r.error) { setOpen(false); setDesc(''); setKg(''); setUnits(''); }
        });
      }}
    >
      <label className="block text-xs">Loại
        <select className={cn(ui.input, 'block w-64')} value={category} onChange={(e) => { setCategory(e.target.value); const h = HAZ.find((x) => x[0] === e.target.value)?.[2]; if (h) setCode(h); }}>
          {HAZ.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <label className="block text-xs">Mã CTNH<input className={cn(ui.input, 'block w-28', !/^\d{2} \d{2} \d{2}$/.test(code) && 'border-destructive')} value={code} onChange={(e) => setCode(e.target.value)} placeholder="16 01 06" maxLength={8} /></label>
      <label className="block text-xs">Mô tả<input className={cn(ui.input, 'block w-64')} value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={300} /></label>
      <label className="block text-xs">Khối lượng (kg)<input inputMode="decimal" className={cn(ui.input, 'block w-24 text-right')} value={kg} onChange={(e) => setKg(dec(e.target.value))} /></label>
      <label className="block text-xs">Số cái<input inputMode="numeric" className={cn(ui.input, 'block w-20 text-right')} value={units} onChange={(e) => setUnits(e.target.value.replace(/\D/g, ''))} /></label>
      <label className="block text-xs">Bắt đầu lưu giữ<div className="w-36"><DateInput value={from} onChange={(e) => setFrom(e.target.value)} className={ui.input} /></div></label>
      <label className="block text-xs">Nơi lưu giữ<input className={cn(ui.input, 'block w-44')} value={loc} onChange={(e) => setLoc(e.target.value)} maxLength={200} /></label>
      <GuardButton className={ui.primary} disabled={busy} missing={[!valid]}>Ghi lô</GuardButton>
      <button type="button" className={ui.ghost} onClick={() => setOpen(false)}>Đóng</button>
      <p className="w-full text-xs text-muted-foreground">Mã CTNH theo danh mục chất thải (Thông tư 02/2022/TT-BTNMT); mã gợi ý theo loại, kiểm lại trước khi ghi.</p>
      {err && <p className="w-full text-xs text-destructive">{err}</p>}
    </form>
  );
}

export function HazTransfer({ id, code, today }: { id: string; code: string; today: string }) {
  const ask = useConfirm();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [name, setName] = useState('');
  const [lic, setLic] = useState('');
  const [no, setNo] = useState('');
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  if (!open) return <button className={ui.small} onClick={() => setOpen(true)}>Chuyển giao</button>;
  const valid = date && name.trim().length >= 2 && lic.trim().length >= 2 && no.trim().length >= 2;
  return (
    <div className="mt-1 flex flex-wrap items-end gap-2 text-sm">
      <label className="block text-xs">Ngày chuyển giao<div className="w-36"><DateInput value={date} onChange={(e) => setDate(e.target.value)} className={ui.input} /></div></label>
      <label className="block text-xs">Đơn vị thu gom<input className={cn(ui.input, 'block w-56')} value={name} onChange={(e) => setName(e.target.value)} maxLength={200} /></label>
      <label className="block text-xs">Số giấy phép xử lý CTNH<input className={cn(ui.input, 'block w-40')} value={lic} onChange={(e) => setLic(e.target.value)} maxLength={80} /></label>
      <label className="block text-xs">Số chứng từ chuyển giao<input className={cn(ui.input, 'block w-36')} value={no} onChange={(e) => setNo(e.target.value)} maxLength={80} /></label>
      <GuardButton className={ui.small} disabled={busy} missing={[!valid]} onClick={async () => {
        if (!(await ask({ action: 'env.haz_transfer', subject: code, details: [`${name.trim()}, giấy phép ${lic.trim()}`, `Chứng từ ${no.trim()}`, 'Ghi rồi không sửa được; chỉ ghi thêm ngày nhận lại liên chứng từ và bản scan'] }))) return;
        start(async () => { const r = await transferManifest(id, { transferDate: date, collectorName: name.trim(), collectorLicenseNo: lic.trim(), manifestNo: no.trim() }); setErr(r.error ?? ''); if (!r.error) setOpen(false); });
      }}>Ghi chuyển giao</GuardButton>
      <button className={ui.ghost} onClick={() => setOpen(false)}>Đóng</button>
      {err && <span className="w-full text-xs text-destructive">{err}</span>}
    </div>
  );
}

export function HazReturned({ id, today }: { id: string; today: string }) {
  const [date, setDate] = useState(today);
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  return (
    <span className="mt-1 inline-flex flex-wrap items-end gap-1">
      <div className="w-36"><DateInput value={date} onChange={(e) => setDate(e.target.value)} className={ui.input} aria-label="Ngày nhận lại liên chứng từ" /></div>
      <GuardButton className={ui.small} disabled={busy} missing={[!date && 'ngày']} onClick={() => start(async () => setErr((await returnedManifest(id, date)).error ?? ''))}>Đã nhận lại liên chứng từ</GuardButton>
      {err && <span className="block text-xs text-destructive">{err}</span>}
    </span>
  );
}

export function HazScan({ id }: { id: string }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const file = ref.current?.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await fetch(`/maintenance/environment/scan?id=${id}`, { method: 'POST', body: fd });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) setMsg({ err: b.message ?? 'Tải lên không được' });
      else { setMsg({ ok: 'Đã lưu bản scan' }); router.refresh(); }
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="mt-1 inline-flex flex-wrap items-center gap-1">
      <FileInput ref={ref} label="Chọn bản scan chứng từ" accept="image/jpeg,image/png,image/webp,application/pdf" />
      <button className={ui.small} disabled={busy} onClick={send}>{busy ? 'Đang tải…' : 'Lưu bản scan'}</button>
      {msg.ok && <span className="text-xs text-success">{msg.ok}</span>}
      {msg.err && <span className="text-xs text-destructive">{msg.err}</span>}
    </span>
  );
}

export function HazVoid({ id, code }: { id: string; code: string }) {
  const ask = useConfirm();
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  return (
    <span>
      <button className={ui.small} disabled={busy} onClick={async () => {
        const ok = await ask({ action: 'env.haz_void', subject: `Huỷ lô ${code} (ghi nhầm)`, details: ['Chỉ huỷ lô đang lưu giữ ghi nhầm; lô đã chuyển giao không huỷ được'], danger: true });
        if (!ok?.reason) return;
        start(async () => setErr((await voidManifest(id, ok.reason!)).error ?? ''));
      }}>Huỷ lô</button>
      {err && <span className="block text-xs text-destructive">{err}</span>}
    </span>
  );
}
