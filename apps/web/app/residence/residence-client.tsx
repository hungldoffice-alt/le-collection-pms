'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { fmtDateTime } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useEffect, useState, useTransition } from 'react';
import { Sparkles } from 'lucide-react';
import type { ScannedId } from '@lc/shared';
import { IdScanButton } from '@/components/pms/id-scan';
import { AiIdScan } from '@/components/pms/ai-id-scan';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { aiStatus } from '@/app/ai/actions';
import type { AiStatus } from '@/app/ai/types';
import type { Occupant, OccupantForm, ResidenceReport, ResidenceStay } from '@/lib/api';
import { cn } from '@/lib/utils';
import { loadOccupants, markDeclared, saveOccupants } from './actions';
import { ui } from '@/lib/ui';

const input = ui.input;
const primary = ui.primary;
const ghost = ui.ghost;

export function ResidenceBoard({ report }: { report: ResidenceReport }) {
  const ready = report.stays.flatMap((s) => s.occupants).filter((o) => !o.declaredAt && o.missing.length === 0 && !o.anonymized);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const toggle = (id: string) => setSel((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  if (report.stays.length === 0) return <p className={ui.empty}>Không có khách lưu trú đêm này.</p>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <GuardButton className={ghost} blocked={!ready.length && 'Chưa có người nào đủ giấy tờ để khai báo. Bổ sung giấy tờ ở các dòng báo thiếu bên dưới.'} onClick={() => setSel(new Set(ready.map((o) => o.id)))}>{ready.length ? `Chọn ${ready.length} người sẵn sàng` : 'Chọn người sẵn sàng'}</GuardButton>
        <GuardButton className={primary} disabled={pending} blocked={(sel.size === 0 && 'Chưa chọn mục nào.')} onClick={() => start(async () => {
          const r = await markDeclared(report.propertyId, [...sel]);
          setMsg(r.error ?? `Đã đánh dấu ${r.data?.marked} người đã khai báo`);
          if (!r.error) setSel(new Set());
        })}>Đánh dấu đã khai báo ({sel.size})</GuardButton>
        {msg && <span className="text-muted-foreground">{msg}</span>}
      </div>
      {report.stays.map((s) => <StayCard key={s.id} stay={s} sel={sel} toggle={toggle} />)}
    </div>
  );
}

function StayCard({ stay, sel, toggle }: { stay: ResidenceStay; sel: Set<string>; toggle: (id: string) => void }) {
  const [form, setForm] = useState<OccupantForm | null>(null);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const bad = stay.short > 0 || stay.occupants.some((o) => o.missing.length > 0);
  return (
    <div className={cn('rounded-lg border p-3', bad ? 'border-destructive/30' : 'border-border')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-medium">Phòng {stay.rooms.join(', ')}</span>
          <span className="ml-2 text-sm text-muted-foreground">{stay.code} · {stay.guest} · {stay.checkIn.split('-').reverse().join('/')} → {stay.checkOut.split('-').reverse().join('/')} · {stay.headcount} khách</span>
          {stay.short > 0 && <span className="ml-2 rounded bg-destructive/10 px-1.5 py-0.5 text-xs text-destructive">thiếu {stay.short} người</span>}
        </div>
        {!form && (
          <button className={ghost} disabled={pending} onClick={() => start(async () => {
            const r = await loadOccupants(stay.id);
            if (r.error) setErr(r.error);
            else setForm(r.data ?? null);
          })}>{stay.occupants.length ? 'Sửa giấy tờ' : 'Nhập giấy tờ'}</button>
        )}
      </div>
      {err && <p className="text-sm text-destructive">{err}</p>}
      {form ? (
        <OccupantEditor form={form} onDone={() => setForm(null)} />
      ) : (
        stay.occupants.length > 0 && (
          <div className="overflow-x-auto mt-2"><table className="w-full text-sm">
            <tbody>
              {stay.occupants.map((o) => <OccupantRow key={o.id} o={o} checked={sel.has(o.id)} toggle={() => toggle(o.id)} />)}
            </tbody>
          </table></div>
        )
      )}
    </div>
  );
}

function OccupantRow({ o, checked, toggle }: { o: Occupant; checked: boolean; toggle: () => void }) {
  const ready = !o.declaredAt && o.missing.length === 0 && !o.anonymized;
  return (
    <tr className="border-t border-border">
      <td className="w-8 py-1.5">{ready && <input type="checkbox" checked={checked} onChange={toggle} />}</td>
      <td className="py-1.5"><span className="font-medium">{o.fullName}</span>{o.isPrimary && <span className="ml-1 text-xs text-muted-foreground">(khách chính)</span>}</td>
      <td>{o.gender ?? '—'}</td>
      <td>{o.dateOfBirth || '—'}</td>
      <td>{o.kind === 'VN' ? 'Việt Nam' : o.nationality}</td>
      <td className="font-mono text-xs">{o.idNumber ?? '—'}</td>
      <td className="text-right text-xs">
        {o.declaredAt ? <span className="text-success">Đã khai {fmtDateTime(o.declaredAt)}</span>
          : o.missing.length ? <span className="text-destructive">Thiếu: {o.missing.join(', ')}</span>
          : o.status === 'EXPORTED' && o.exportedAt ? <span className="text-warning">Đã xuất file {fmtDateTime(o.exportedAt)}, chưa khai trên cổng</span>
          : <span className="text-info">Sẵn sàng khai</span>}
      </td>
    </tr>
  );
}

type Draft = { roomId: string; isPrimary: boolean; fullName: string; gender: string; dateOfBirth: string; nationality: string; idType: string; idNumber: string; address: string; visaType: string; entryDate: string; entryPort: string };
const blank = (roomId: string): Draft => ({ roomId, isPrimary: false, fullName: '', gender: '', dateOfBirth: '', nationality: 'VN', idType: '', idNumber: '', address: '', visaType: '', entryDate: '', entryPort: '' });

export function OccupantEditor({ form, onDone }: { form: OccupantForm; onDone: () => void }) {
  const firstRoom = form.rooms[0]?.id ?? '';
  const init: Draft[] = form.occupants.length
    ? form.occupants.map((o) => ({ roomId: o.roomId ?? firstRoom, isPrimary: o.isPrimary, fullName: o.fullName, gender: o.genderCode ?? '', dateOfBirth: o.dateOfBirthIso ?? '', nationality: o.nationality, idType: o.idType ?? '', idNumber: o.idNumber ?? '', address: o.address ?? '', visaType: o.visaType ?? '', entryDate: o.entryDateIso ?? '', entryPort: o.entryPort ?? '' }))
    : form.suggested.map((s) => ({ ...blank(firstRoom), ...Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v ?? ''])) }) as Draft);
  const [rows, setRows] = useState<Draft[]>(init.length ? init : [{ ...blank(firstRoom), isPrimary: true }]);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const pid = form.reservation.propertyId;
  // Bộ AI: cơ sở bật đọc giấy tờ bằng AI thì có nút quét nhiều giấy tờ một lần (khách chính và người ở cùng)
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [batch, setBatch] = useState(false);
  useEffect(() => {
    let live = true;
    aiStatus(pid).then((s) => live && setAi(s?.ocr.available ? s : null)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [pid]);
  const set = (i: number, k: keyof Draft, v: string | boolean) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : k === 'isPrimary' && v ? { ...x, isPrimary: false } : x)));
  // Điền từ giấy tờ đã quét; giữ phòng, khách chính, thị thực đã nhập
  const fromScan = (d: Draft, x: ScannedId): Draft => ({ ...d, fullName: x.fullName, gender: x.gender ?? d.gender, dateOfBirth: x.dateOfBirth ?? d.dateOfBirth, nationality: x.nationality || d.nationality, idType: x.idType, idNumber: x.idNumber, address: x.address ?? (x.nationality === 'VN' ? d.address : ''), visaType: x.visaType ?? d.visaType, entryDate: x.entryDate ?? d.entryDate, entryPort: x.entryPort ?? d.entryPort });
  const scanInto = (i: number, x: ScannedId) => setRows((rs) => rs.map((d, j) => (j === i ? fromScan(d, x) : d)));
  // Quét người tiếp theo: điền vào dòng trống đầu tiên, không có thì thêm dòng
  const nextInto = (rs: Draft[], x: ScannedId): Draft[] => {
    // Cùng số giấy tờ thì cập nhật đúng người đó; không thì điền dòng trống đầu tiên (khách chính trước), hết dòng thì thêm
    const same = x.idNumber ? rs.findIndex((d) => d.idNumber.trim() === x.idNumber) : -1;
    const k = same >= 0 ? same : rs.findIndex((d) => !d.fullName.trim() && !d.idNumber.trim());
    return k >= 0 ? rs.map((d, j) => (j === k ? fromScan(d, x) : d)) : [...rs, fromScan({ ...blank(firstRoom), isPrimary: rs.length === 0 }, x)];
  };
  const scanNext = (x: ScannedId) => setRows((rs) => nextInto(rs, x));
  const applyAll = (list: ScannedId[]) => {
    setRows((rs) => list.reduce(nextInto, rs));
    setBatch(false);
  };
  const clean = (d: Draft) => Object.fromEntries(Object.entries(d).filter(([, v]) => v !== '')) as Record<string, unknown>;

  return (
    <div className="mt-3 space-y-3">
      {rows.map((d, i) => {
        const foreign = d.nationality !== 'VN';
        return (
          <div key={i} className="grid gap-2 rounded-md bg-muted p-3 sm:grid-cols-6">
            <label className="sm:col-span-2 text-xs">Họ và tên<input className={input} value={d.fullName} onChange={(e) => set(i, 'fullName', e.target.value)} /></label>
            <label className="text-xs">Giới tính
              <select className={input} value={d.gender} onChange={(e) => set(i, 'gender', e.target.value)}><option value="">—</option><option value="MALE">Nam</option><option value="FEMALE">Nữ</option><option value="OTHER">Khác</option></select>
            </label>
            <label className="text-xs">Ngày sinh<DateInput className={input} value={d.dateOfBirth} onChange={(e) => set(i, 'dateOfBirth', e.target.value)} /></label>
            <label className="text-xs">Quốc tịch (mã 2 chữ)<input className={input} maxLength={2} value={d.nationality} onChange={(e) => set(i, 'nationality', e.target.value.toUpperCase())} /></label>
            <label className="text-xs">Phòng
              <select className={input} value={d.roomId} onChange={(e) => set(i, 'roomId', e.target.value)}>{form.rooms.map((r) => <option key={r.id} value={r.id}>{r.number}</option>)}</select>
            </label>
            <label className="text-xs">Loại giấy tờ
              <select className={input} value={d.idType} onChange={(e) => set(i, 'idType', e.target.value)}><option value="">Tự nhận</option><option value="CCCD">CCCD/Định danh</option><option value="PASSPORT">Hộ chiếu</option><option value="OTHER">Khác (giấy khai sinh…)</option></select>
            </label>
            <label className="text-xs">Số giấy tờ{d.idNumber.includes('•') && <span className="text-muted-foreground"> (đang che, xoá và nhập lại số đủ nếu cần sửa)</span>}<input className={input} value={d.idNumber} onChange={(e) => set(i, 'idNumber', e.target.value)} /></label>
            {foreign ? (
              <>
                <label className="text-xs">Loại thị thực<input className={input} value={d.visaType} onChange={(e) => set(i, 'visaType', e.target.value)} placeholder="Miễn thị thực, DL…" /></label>
                <label className="text-xs">Ngày nhập cảnh<DateInput className={input} value={d.entryDate} onChange={(e) => set(i, 'entryDate', e.target.value)} /></label>
                <label className="text-xs">Cửa khẩu<input className={input} value={d.entryPort} onChange={(e) => set(i, 'entryPort', e.target.value)} placeholder="Sân bay Phú Quốc" /></label>
              </>
            ) : (
              <label className="sm:col-span-3 text-xs">Nơi thường trú<input className={input} value={d.address} onChange={(e) => set(i, 'address', e.target.value)} /></label>
            )}
            <div className="flex items-end gap-3 text-xs sm:col-span-6">
              <label className="flex items-center gap-1"><input type="radio" checked={d.isPrimary} onChange={() => set(i, 'isPrimary', true)} /> Khách chính</label>
              <IdScanButton propertyId={pid} label={d.idNumber ? 'Quét lại' : 'Quét giấy tờ'} onResult={(x) => scanInto(i, x)} />
              <button className="text-destructive" onClick={() => setRows((r) => r.filter((_, j) => j !== i))}>Xoá người này</button>
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-2">
        <IdScanButton propertyId={pid} label="Quét người tiếp theo" onResult={scanNext} />
        {ai && (
          <button type="button" className={cn(ui.small, 'gap-1.5')} onClick={() => setBatch(true)}><Sparkles className="size-4" aria-hidden />Quét nhiều giấy tờ (AI)</button>
        )}
        <button className={ghost} onClick={() => setRows((r) => [...r, blank(firstRoom)])}>+ Thêm người</button>
        <button className={primary} disabled={pending} onClick={() => start(async () => {
          setErr('');
          const r = await saveOccupants(form.reservation.id, rows.map(clean));
          if (r.error) setErr(r.error);
          else onDone();
        })}>Lưu</button>
        <button className={ghost} onClick={onDone}>Huỷ</button>
        <span className="text-xs text-muted-foreground">{form.reservation.adults} người lớn, {form.reservation.children} trẻ em trên đặt phòng</span>
      </div>
      {err && <p className="text-sm text-destructive">{err}</p>}
      {ai && (
        <Dialog open={batch} onOpenChange={setBatch}>
          <DialogContent className="sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>Quét nhiều giấy tờ bằng AI</DialogTitle>
              <DialogDescription>Chỉ dùng khi máy không đọc được mã QR / MRZ. Chụp giấy tờ của khách chính và người ở cùng; AI gộp theo từng người, lễ tân đối chiếu rồi áp dụng. Áp dụng xong bấm Lưu.</DialogDescription>
            </DialogHeader>
            {batch && <AiIdScan propertyId={pid} provider={ai.provider} multiple onApply={applyAll} />}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
