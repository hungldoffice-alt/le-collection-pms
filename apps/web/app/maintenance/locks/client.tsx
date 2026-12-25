'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addReading, clearFault, importReadings, saveLock, scanLocks } from './actions';

function useAct() {
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<{ error?: string; data?: unknown }>, ok: (d: unknown) => string, done?: () => void) =>
    start(async () => {
      setErr('');
      setMsg('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else {
        setMsg(ok(r.data));
        done?.();
      }
    });
  const note = (err || msg) && <p role={err ? 'alert' : undefined} className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || msg}</p>;
  return { act, pending, note };
}

export function ScanNow({ pid }: { pid: string }) {
  const { act, pending, note } = useAct();
  return (
    <span className="flex items-center gap-2">
      <button type="button" className={ui.ghost} disabled={pending} onClick={() => act(() => scanLocks(pid), (d) => { const x = d as { opened: number; escalated: number }; return `Đã quét: mở ${x.opened} lỗi mới, nâng ưu tiên ${x.escalated}`; })}>Quét ngay</button>
      {note}
    </span>
  );
}

export function LockDevice({ pid, roomId, current }: { pid: string; roomId: string; current: { deviceId: string; vendor: string | null; isActive: boolean } | null }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ deviceId: current?.deviceId ?? '', vendor: current?.vendor ?? '', isActive: current?.isActive ?? true });
  const { act, pending, note } = useAct();
  if (!open) return <button className="ml-2 text-xs underline" onClick={() => setOpen(true)}>{current ? 'Sửa' : 'Khai khoá'}</button>;
  return (
    <div className="mt-1 space-y-1">
      <div className="flex gap-1">
        <input className={cn(ui.input, 'w-32')} placeholder="Mã khoá" value={f.deviceId} onChange={(e) => setF({ ...f, deviceId: e.target.value.trim() })} aria-label="Mã khoá" />
        <input className={cn(ui.input, 'w-24')} placeholder="Hãng" value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })} aria-label="Hãng khoá" />
      </div>
      <label className="flex items-center gap-1"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />Theo dõi khoá này</label>
      <div className="flex gap-1">
        <GuardButton className={ui.small} disabled={pending} missing={[!/^[A-Za-z0-9:_-]{3,60}$/.test(f.deviceId) && 'mã thiết bị hợp lệ']} onClick={() => act(() => saveLock(pid, roomId, { deviceId: f.deviceId, vendor: f.vendor.trim() || undefined, isActive: f.isActive }), () => 'Đã lưu', () => setOpen(false))}>Lưu</GuardButton>
        <button className="text-xs" onClick={() => setOpen(false)}>Thôi</button>
      </div>
      {note}
    </div>
  );
}

export function ClearFault({ id, label }: { id: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const { act, pending, note } = useAct();
  const ask = useConfirm();
  if (!open) return <button className="text-xs underline" onClick={() => setOpen(true)}>Đã xử lý xong</button>;
  const go = async () => {
    const r = await ask({ action: 'hk.lock_clear', subject: label, details: ['Tín hiệu cuối của khoá phải ổn (đã có tín hiệu mới, pin trên ngưỡng). Phiếu kỹ thuật gắn kèm sẽ đóng theo.'] });
    if (r) act(() => clearFault(id, text.trim()), () => 'Đã đóng lỗi');
  };
  return (
    <div className="space-y-1">
      <input className={ui.input} placeholder="Đã làm gì (thay pin, cắm lại gateway…)" value={text} onChange={(e) => setText(e.target.value)} aria-label="Ghi chú xử lý" />
      <div className="flex gap-1">
        <GuardButton className={ui.small} disabled={pending} missing={[text.trim().length < 5 && 'nội dung (ít nhất 5 ký tự)']} onClick={go}>Xác nhận</GuardButton>
        <button className="text-xs" onClick={() => setOpen(false)}>Thôi</button>
      </div>
      {note}
    </div>
  );
}

export function ReadingForm({ pid, rooms }: { pid: string; rooms: string[] }) {
  const [f, setF] = useState({ roomNumber: rooms[0] ?? '', batteryPct: '' });
  const { act, pending, note } = useAct();
  return (
    <div className="space-y-2 rounded-lg border p-4 text-sm">
      <div className="font-medium">Ghi tín hiệu tại phòng</div>
      <p className="text-xs text-muted-foreground">Kỹ thuật kiểm tra trực tiếp: khoá đang hoạt động, ghi % pin đọc trên khoá hoặc ứng dụng hãng.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-xs">Phòng
          <select className={cn(ui.input, 'block w-28')} value={f.roomNumber} onChange={(e) => setF({ ...f, roomNumber: e.target.value })}>{rooms.map((r) => <option key={r} value={r}>{r}</option>)}</select>
        </label>
        <label className="block text-xs">% pin
          <input className={cn(ui.input, 'block w-24')} inputMode="numeric" value={f.batteryPct} onChange={(e) => setF({ ...f, batteryPct: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
        </label>
        <GuardButton className={ui.primary} disabled={pending || (f.batteryPct !== '' && Number(f.batteryPct) > 100)} missing={[!f.roomNumber && 'số phòng']} onClick={() => act(() => addReading(pid, { roomNumber: f.roomNumber, ...(f.batteryPct !== '' ? { batteryPct: Number(f.batteryPct) } : {}) }), () => 'Đã ghi tín hiệu')}>Ghi</GuardButton>
      </div>
      {!rooms.length && <p className="text-xs text-muted-foreground">Chưa phòng nào khai khoá.</p>}
      {note}
    </div>
  );
}

export function ImportReadings({ pid }: { pid: string }) {
  const [csv, setCsv] = useState('');
  const { act, pending, note } = useAct();
  return (
    <div className="space-y-2 rounded-lg border p-4 text-sm">
      <div className="font-medium">Dán tín hiệu xuất từ phần mềm khoá</div>
      <p className="text-xs text-muted-foreground">Mỗi dòng: mã khoá hoặc số phòng, % pin, giờ tín hiệu (tuỳ chọn, dạng 2026-12-13T10:30:00+07:00). Phân cách bằng dấu phẩy.</p>
      <textarea className={cn(ui.input, 'h-28 font-mono text-xs')} value={csv} onChange={(e) => setCsv(e.target.value)} aria-label="Dữ liệu tín hiệu" placeholder={'101,85\n102,15,2026-12-13T09:00:00+07:00'} />
      <GuardButton className={ui.primary} disabled={pending} missing={[csv.trim().length < 3 && 'nội dung dán (ít nhất 3 ký tự)']} onClick={() => act(() => importReadings(pid, csv), (d) => { const x = d as { saved: number; errors: { row: number; message: string }[]; opened: number }; return `Đã nhận ${x.saved} dòng${x.errors.length ? `, bỏ ${x.errors.length} dòng (${x.errors.slice(0, 3).map((e) => `dòng ${e.row}: ${e.message}`).join('; ')})` : ''}${x.opened ? `, mở ${x.opened} lỗi mới` : ''}`; }, () => setCsv(''))}>Nhập</GuardButton>
      {note}
    </div>
  );
}
