'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useId, useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { ackAlert, addSample, discardSample, recordStep } from './actions';

type Res = { error?: string };
function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<Res>, ok: string, after?: () => void) => start(async () => { const r = await fn(); setMsg(r.error ? { err: r.error } : { ok }); if (!r.error) after?.(); });
  const node = msg.err ? <p role="alert" className="text-sm text-destructive">{msg.err}</p> : msg.ok ? <p className="text-sm text-success">{msg.ok}</p> : null;
  return { busy, go, node };
}

/** Danh mục kiểm mặc định theo Quyết định 1246/QĐ-BYT (bếp sửa / thêm được từng lần) */
const CHECKLIST: Record<string, string[]> = {
  RECEIVING: ['Nguyên liệu có nguồn gốc, hoá đơn / phiếu giao', 'Còn hạn dùng, bao bì nguyên vẹn', 'Cảm quan: màu, mùi, độ tươi', 'Nhiệt độ hàng lạnh / đông khi nhận'],
  PROCESSING: ['Dụng cụ, thớt dao sống chín riêng', 'Nhân viên đủ bảo hộ, rửa tay', 'Nhiệt độ lõi món nấu đạt', 'Không để thức ăn chín ở nhiệt độ phòng quá 2 giờ'],
  SERVING: ['Cảm quan món trước khi chia', 'Dụng cụ chia, khay sạch', 'Món nóng giữ nóng, món lạnh giữ lạnh', 'Đã che đậy chống côn trùng, bụi'],
};

type CheckItem = { item: string; ok: boolean | null; note: string };
/** Không mục nào được chọn sẵn: người kiểm tự bấm Đạt hoặc Không đạt cho từng mục, vì sổ đã lưu không sửa được */
const blank = (step: string): CheckItem[] => CHECKLIST[step].map((item) => ({ item, ok: null, note: '' }));

export function StepForm({ pid, date, meal, step, label, outletId }: { pid: string; date: string; meal: string; step: string; label: string; outletId?: string }) {
  const { busy, go, node } = useRun();
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<CheckItem[]>(() => blank(step));
  const [tried, setTried] = useState(false);
  const [temp, setTemp] = useState('');
  const [notes, setNotes] = useState('');
  if (!open) return <button className={ui.small} onClick={() => setOpen(true)}>Ghi {label.split(':')[0].toLowerCase()}</button>;
  const set = (k: number, patch: Partial<CheckItem>) => setItems((xs) => xs.map((x, j) => (j === k ? { ...x, ...patch } : x)));
  const bad = items.filter((i) => i.ok === false);
  const left = items.filter((i) => i.ok === null).length;
  const firstLeft = items.findIndex((i) => i.ok === null);
  const firstNoNote = items.findIndex((i) => i.ok === false && !i.note.trim());
  // lưu xong thì trả form về trống: lần kiểm sau (ghi thêm khi ghi sai) cũng phải chọn lại từng mục
  const done = () => { setItems(blank(step)); setTried(false); setTemp(''); setNotes(''); setOpen(false); };
  return (
    <div className="space-y-2 rounded-lg border p-2 text-sm">
      <p className="font-medium">{label}</p>
      <p className="text-xs text-muted-foreground">Kiểm xong mục nào thì bấm Đạt hoặc Không đạt cho mục đó.</p>
      {items.map((it, k) => (
        <div key={k} className="space-y-1">
          <p id={`${uid}-${k}`}>{it.item}</p>
          <div role="radiogroup" aria-labelledby={`${uid}-${k}`} className={cn(ui.seg, tried && it.ok === null && 'ring-2 ring-destructive')}>
            <button type="button" role="radio" id={`${uid}-${k}-ok`} aria-checked={it.ok === true} className={cn(ui.segItem, 'min-h-11')} onClick={() => set(k, { ok: true })}>Đạt</button>
            <button type="button" role="radio" aria-checked={it.ok === false} className={cn(ui.segItem, 'min-h-11 aria-checked:text-destructive')} onClick={() => set(k, { ok: false })}>Không đạt</button>
          </div>
          {it.ok === false && <input id={`${uid}-${k}-note`} className={ui.input} placeholder="Không đạt: đã xử lý thế nào (loại bỏ, trả hàng, nấu lại…)" value={it.note} onChange={(e) => set(k, { note: e.target.value })} aria-label={`Xử lý: ${it.item}`} />}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <input className={cn(ui.input, 'w-32')} inputMode="decimal" placeholder="Nhiệt độ °C" value={temp} onChange={(e) => setTemp(e.target.value.replace(/[^\d.-]/g, ''))} aria-label="Nhiệt độ" />
        <input className={cn(ui.input, 'flex-1')} placeholder="Ghi chú" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Ghi chú" />
      </div>
      <div className="flex flex-wrap gap-2">
        <GuardButton
          className={ui.primary}
          disabled={busy}
          onClickCapture={() => setTried(true)}
          missing={[left > 0 && `kết quả của ${left} mục chưa chọn (bấm Đạt hoặc Không đạt)`, firstNoNote >= 0 && 'cách xử lý của mục không đạt']}
          focusId={firstLeft >= 0 ? `${uid}-${firstLeft}-ok` : firstNoNote >= 0 ? `${uid}-${firstNoNote}-note` : undefined}
          onClick={() => go(() => recordStep(pid, { logDate: date, meal, step, outletId, items: items.map((i) => ({ item: i.item, ok: i.ok === true, note: i.note || undefined })), tempC: temp === '' ? undefined : Number(temp), notes: notes || undefined }), bad.length ? 'Đã ghi (có mục không đạt, đã báo quản lý)' : 'Đã ghi', done)}
        >
          Lưu (không sửa được sau khi lưu)
        </GuardButton>
        <button className={ui.ghost} onClick={() => setOpen(false)}>Đóng</button>
      </div>
      {node}
    </div>
  );
}

export function SampleForm({ pid, date, meal, outletId }: { pid: string; date: string; meal: string; outletId?: string }) {
  const { busy, go, node } = useRun();
  const [dish, setDish] = useState('');
  const [temp, setTemp] = useState('');
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        <input className={cn(ui.input, 'w-44')} placeholder="Món lưu mẫu" value={dish} onChange={(e) => setDish(e.target.value)} aria-label="Món lưu mẫu" />
        <input className={cn(ui.input, 'w-24')} inputMode="decimal" placeholder="Tủ °C" value={temp} onChange={(e) => setTemp(e.target.value.replace(/[^\d.-]/g, ''))} aria-label="Nhiệt độ tủ lưu mẫu" />
        <GuardButton className={ui.small} disabled={busy} missing={[dish.trim().length < 2 && 'tên món (ít nhất 2 ký tự)']} onClick={() => go(() => addSample(pid, { logDate: date, meal, outletId, dishName: dish, storageTempC: temp === '' ? undefined : Number(temp) }), 'Đã ghi mẫu (lưu tối thiểu 24 giờ)', () => setDish(''))}>Lưu mẫu</GuardButton>
      </div>
      {node}
    </div>
  );
}

export function DiscardButton({ pid, id }: { pid: string; id: string }) {
  const { busy, go, node } = useRun();
  return <span>{<button className={ui.small} disabled={busy} onClick={() => go(() => discardSample(pid, id), 'Đã huỷ mẫu')}>Huỷ mẫu</button>}{node}</span>;
}

export function AckForm({ pid, id }: { pid: string; id: string }) {
  const { busy, go, node } = useRun();
  const [note, setNote] = useState('');
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <input className={cn(ui.input, 'w-56')} placeholder="Đã xử lý thế nào" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Cách xử lý" />
        <GuardButton className={ui.small} disabled={busy} missing={[note.trim().length < 5 && 'ghi chú (ít nhất 5 ký tự)']} onClick={() => go(() => ackAlert(pid, id, note), 'Đã xử lý cảnh báo')}>Xử lý</GuardButton>
      </div>
      {node}
    </div>
  );
}
