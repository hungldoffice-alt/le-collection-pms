'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useId, useState, useTransition } from 'react';
import type { LinenItem, LinenManifest } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { dispatchLinen, plantIntakeLinen, receiveLinen, saveLinenItem } from './actions';

const num = (v: string) => (/^\d+$/.test(v) ? Number(v) : 0);

/** Gửi giặt: chọn nơi giặt, ghi số lượng từng loại đồ vải */
export function DispatchForm({ propertyId, items, sisters = [] }: { propertyId: string; items: LinenItem[]; sisters?: { id: string; name: string }[] }) {
  const [counterpart, setCounterpart] = useState('Xưởng giặt');
  const [sister, setSister] = useState('');
  const [qty, setQty] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const lines = items.map((i) => ({ itemId: i.id, sentQty: num(qty[i.id] ?? '') })).filter((l) => l.sentQty > 0);
  return (
    <div className="space-y-3 rounded-lg border border-border p-3">
      <div className="font-medium">Gửi đồ đi giặt</div>
      {sisters.length > 0 && (
        <label className="block text-sm">Giặt ở xưởng của cơ sở chị em
          <select className={cn(ui.input, 'mt-1')} value={sister} onChange={(e) => { setSister(e.target.value); const s = sisters.find((x) => x.id === e.target.value); setCounterpart(s ? `Xưởng giặt ${s.name}` : 'Xưởng giặt'); }}>
            <option value="">Không: xưởng giặt bên ngoài</option>
            {sisters.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          {sister && <span className="mt-1 block text-xs text-muted-foreground">Cuối tháng kế toán lập hoá đơn nội bộ theo số đồ sạch nhận về.</span>}
        </label>
      )}
      <label className="block text-sm">Nơi giặt<input className={cn(ui.input, 'mt-1')} value={counterpart} onChange={(e) => setCounterpart(e.target.value)} /></label>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {items.map((i) => (
          <label key={i.id} className="text-sm">{i.name}<input inputMode="numeric" className={cn(ui.input, 'mt-1')} value={qty[i.id] ?? ''} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value.replace(/\D/g, '') })} placeholder="0" /></label>
        ))}
      </div>
      <input className={ui.input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú (không bắt buộc)" aria-label="Ghi chú (không bắt buộc)" />
      {err && <p className="text-sm text-destructive">{err}</p>}
      <GuardButton className={ui.primary} disabled={busy || counterpart.trim().length < 2} blocked={(!lines.length && 'Chưa có dòng nào để gửi.')} onClick={() => start(async () => { const r = await dispatchLinen(propertyId, counterpart, lines, note, sister); setErr(r.error); if (!r.error) { setQty({}); setNote(''); } })}>
        Ghi phiếu gửi ({lines.reduce((a, l) => a + l.sentQty, 0)} món)
      </GuardButton>
    </div>
  );
}

/** Nhận về: đếm đồ sạch, đồ hỏng và đồ xưởng giữ lại giặt lại từng loại; lệch thì phải ghi lý do */
export function ReceiveForm({ m }: { m: LinenManifest }) {
  type Row = { clean: string; damaged: string; rewash: string };
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<Record<string, Row>>(() => Object.fromEntries(m.lines.map((l) => [l.itemId, { clean: String(l.sentQty), damaged: '0', rewash: '0' }])));
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const short = m.lines.reduce((a, l) => a + l.sentQty - num(v[l.itemId].clean) - num(v[l.itemId].damaged) - num(v[l.itemId].rewash), 0);
  const set = (id: string, k: keyof Row, x: string) => setV({ ...v, [id]: { ...v[id], [k]: x.replace(/\D/g, '') } });
  if (!open) return <button className={ui.small} onClick={() => setOpen(true)}>Nhận về, đếm</button>;
  return (
    <div className="mt-2 space-y-2 rounded-md bg-muted/40 p-2">
      <div className="grid grid-cols-[1fr_4.5rem_4.5rem_4.5rem] gap-2 text-xs text-muted-foreground"><span /><span>Sạch</span><span>Hỏng</span><span>Giặt lại</span></div>
      {m.lines.map((l) => (
        <div key={l.itemId} className="grid grid-cols-[1fr_4.5rem_4.5rem_4.5rem] items-center gap-2 text-sm">
          <span>{l.item.name} <span className="text-muted-foreground">(gửi {l.sentQty})</span></span>
          <input aria-label="Sạch" inputMode="numeric" className={ui.input} value={v[l.itemId].clean} onChange={(e) => set(l.itemId, 'clean', e.target.value)} />
          <input aria-label="Hỏng" inputMode="numeric" className={ui.input} value={v[l.itemId].damaged} onChange={(e) => set(l.itemId, 'damaged', e.target.value)} />
          <input aria-label="Giặt lại" inputMode="numeric" className={ui.input} value={v[l.itemId].rewash} onChange={(e) => set(l.itemId, 'rewash', e.target.value)} />
        </div>
      ))}
      <div className="text-xs text-muted-foreground">Giặt lại: đồ còn vết bẩn xưởng giữ lại, về ở chuyến sau, không tính thiếu. Hỏng: loại khỏi sổ, tính hao hụt cho cơ sở. {short !== 0 && <b className="text-warning">{short > 0 ? `Thiếu ${short} món` : `Dư ${-short} món`}: ghi rõ lý do.</b>}</div>
      <input className={ui.input} value={note} onChange={(e) => setNote(e.target.value)} placeholder={short !== 0 ? 'Lý do lệch (ít nhất 10 ký tự)' : 'Ghi chú (không bắt buộc)'} />
      {err && <p className="text-sm text-destructive">{err}</p>}
      <button className={ui.primary} disabled={busy} onClick={() => start(async () => { const r = await receiveLinen(m.id, m.lines.map((l) => ({ itemId: l.itemId, receivedCleanQty: num(v[l.itemId].clean), damagedQty: num(v[l.itemId].damaged), rewashQty: num(v[l.itemId].rewash) })), note); setErr(r.error); })}>Xác nhận đã đếm</button>
    </div>
  );
}

/** Xưởng giặt (của cơ sở chị em hoặc người nhận ở xưởng) bấm khi nhận chuyến hàng */
export function PlantIntakeButton({ id }: { id: string }) {
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={busy} onClick={() => start(async () => { const r = await plantIntakeLinen(id); setErr(r.error); })}>Xưởng đã nhận</button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}

/** Thêm loại đồ vải vào danh mục chung của chuỗi. Nằm trong ngăn bên (AddSheet); lưu xong ô trống lại để nhập loại kế tiếp. */
export function LinenItemForm() {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const uid = useId();
  const codeOk = /^[A-Z0-9_.-]{2,30}$/.test(code.trim()); // cùng quy tắc với máy chủ (LinenItemDto)
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveLinenItem(code.trim(), name.trim()); setErr(r.error); if (!r.error) { setCode(''); setName(''); document.getElementById(`${uid}-code`)?.focus(); } }); }}>
      <label className="block text-sm text-muted-foreground" htmlFor={`${uid}-code`}>Mã (chữ in hoa không dấu, số, dấu - _ .)
        <input id={`${uid}-code`} className={ui.input} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="KHAN-TAM" maxLength={30} autoCapitalize="characters" />
      </label>
      <label className="block text-sm text-muted-foreground" htmlFor={`${uid}-name`}>Tên loại đồ vải
        <input id={`${uid}-name`} className={ui.input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Khăn tắm" maxLength={100} />
      </label>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <GuardButton className={ui.primary} disabled={busy} missing={[!codeOk && 'mã (2 đến 30 ký tự: chữ in hoa không dấu, số, dấu - _ .)', name.trim().length < 2 && 'tên loại đồ vải']} focusId={!codeOk ? `${uid}-code` : `${uid}-name`}>{busy ? 'Đang lưu…' : 'Thêm loại đồ vải'}</GuardButton>
      </div>
    </form>
  );
}
