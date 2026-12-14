'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { AttendanceCode, AttendanceCodeKind, AttendanceImportResult } from '@/lib/api';
import { Alert } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { ui } from '@/lib/ui';
import { saveAttendanceCode } from './actions';

export const KIND_VI: Record<AttendanceCodeKind, string> = { WORK: 'Đi làm', OFF: 'Nghỉ tuần', HOLIDAY: 'Nghỉ lễ, Tết', LEAVE: 'Nghỉ phép / nghỉ chế độ' };
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/**
 * 15/12/2026: nhập bảng chấm công ký hiệu từ file Excel của công ty (sheet "Chấm công …", kỳ công 27 → 26).
 * Nhận nhân viên theo mã (cột MSNV) hoặc họ tên; ngày nhân viên tự chấm giờ vào/ra và ngày có đơn nghỉ đã duyệt được giữ nguyên.
 */
export function AttendanceImportDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState('');
  const [res, setRes] = useState<AttendanceImportResult | null>(null);

  const send = async (dryRun: boolean) => {
    if (!file) return;
    setPending(true);
    setErr('');
    const fd = new FormData();
    fd.append('file', file);
    fd.append('dryRun', String(dryRun));
    try {
      const r = await fetch('/hr/attendance-import', { method: 'POST', body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErr(Array.isArray(j.message) ? j.message.join(', ') : (j.message ?? `Lỗi ${r.status}`));
        return;
      }
      setRes(j as AttendanceImportResult);
      if (!dryRun) router.refresh();
    } finally {
      setPending(false);
    }
  };
  const symbols = res ? [...new Set(res.rows.flatMap((r) => Object.keys(r.counts)))].sort() : [];

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setRes(null); setErr(''); setFile(null); } }}>
      <DialogTrigger className={ui.ghost}>Nhập từ file Excel</DialogTrigger>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Nhập bảng chấm công từ file Excel</DialogTitle>
          <DialogDescription>Đọc sheet &quot;Chấm công …&quot; theo ký hiệu (W, W/2, OFF, NOP, AL…). Nhân viên nhận theo mã ở cột MSNV, không có mã thì theo họ tên. Ngày nhân viên đã tự chấm giờ vào/ra và ngày có đơn nghỉ đã duyệt được giữ nguyên. Tháng đã khoá bảng công thì không ghi.</DialogDescription>
        </DialogHeader>
        {!res?.imported && (
          <label className="space-y-1 text-sm">File chấm công (.xlsx)<input className={ui.input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setRes(null); }} /></label>
        )}
        {err && <Alert variant="destructive" className="text-sm">{err}</Alert>}
        {res && (
          <div className="max-h-[55vh] space-y-3 overflow-y-auto text-sm">
            {res.imported && <Alert className="text-sm">Đã ghi {res.totals.cells} ô chấm công của {res.totals.employees} nhân viên, kỳ {dm(res.from)} – {dm(res.to)}.</Alert>}
            <p className="text-muted-foreground">Sheet &quot;{res.sheet}&quot;, kỳ công {dm(res.from)} – {dm(res.to)}: {res.totals.employees} nhân viên, {res.totals.cells} ô, {res.totals.workDays.toLocaleString('vi-VN')} công.</p>
            {res.errors.map((e) => <Alert key={e} variant="destructive" className="text-sm">{e}</Alert>)}
            {res.unmatched.length > 0 && <Alert className="text-sm">Bỏ qua {res.unmatched.length} dòng chưa có hồ sơ nhân viên (hoặc ngoài phạm vi quyền của bạn): {res.unmatched.map((u) => `${u.fullName}${u.code ? ` (${u.code})` : ''}`).join(', ')}. Tạo hồ sơ rồi nhập lại nếu cần.</Alert>}
            {res.warnings.length > 0 && <details><summary className="cursor-pointer text-muted-foreground">{res.warnings.length} ghi chú khi đọc file</summary><ul className="mt-1 list-disc pl-5 text-muted-foreground">{res.warnings.slice(0, 30).map((w) => <li key={w}>{w}</li>)}</ul></details>}
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-right tabular-nums">
                <thead className="bg-muted/50 text-xs"><tr><th className="p-2 text-left">Nhân viên</th><th className="p-2">Công</th>{symbols.map((s) => <th key={s} className="p-2">{s}</th>)}<th className="p-2">Ghi đè</th><th className="p-2">Giữ nguyên</th></tr></thead>
                <tbody>
                  {res.rows.map((r) => (
                    <tr key={r.employeeId} className="border-t">
                      <td className="p-2 text-left"><div className="font-medium">{r.fullName}</div><div className="text-xs text-muted-foreground">{r.code} · {r.orgUnit === 'HQ' ? 'Văn phòng điều hành' : r.propertyId} · hàng {r.row}</div></td>
                      <td className="p-2 font-medium">{r.workDays.toLocaleString('vi-VN')}</td>
                      {symbols.map((s) => <td key={s} className="p-2">{r.counts[s] || ''}</td>)}
                      <td className="p-2">{r.replaced || ''}</td>
                      <td className="p-2">{r.kept || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        <DialogFooter>
          {!res?.imported && <button className={ui.ghost} disabled={!file || pending} onClick={() => send(true)}>{pending && !res ? 'Đang đọc…' : 'Xem trước'}</button>}
          {res && !res.imported && <button className={ui.primary} disabled={pending || res.errors.length > 0 || res.totals.cells === 0} onClick={() => send(false)}>Ghi {res.totals.cells} ô chấm công</button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 15/12/2026: thêm / sửa ký hiệu chấm công (danh mục dùng chung cả chuỗi, chỉ nhân sự toàn chuỗi) */
export function AttendanceCodeDialog({ code }: { code?: AttendanceCode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const blank = { code: '', name: '', nameEn: '', kind: 'WORK' as AttendanceCodeKind, workDays: '1', paid: true, payRatePct: '100', night: false, leaveTypeCode: '', isActive: true };
  const init = code ? { code: code.code, name: code.name, nameEn: code.nameEn ?? '', kind: code.kind, workDays: String(Number(code.workDays)), paid: code.paid, payRatePct: String(code.payRatePct), night: code.night, leaveTypeCode: code.leaveTypeCode ?? '', isActive: code.isActive } : blank;
  const [f, setF] = useState(init);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const ok = /^[A-Z0-9/+]{1,8}$/.test(f.code) && f.name.trim().length >= 2;
  const save = () =>
    start(async () => {
      setErr('');
      const r = await saveAttendanceCode(f.code, { name: f.name.trim(), ...(f.nameEn.trim() ? { nameEn: f.nameEn.trim() } : {}), kind: f.kind, workDays: f.kind === 'WORK' ? Number(f.workDays) : 0, paid: f.paid, payRatePct: Number(f.payRatePct || 0), night: f.night, ...(f.leaveTypeCode ? { leaveTypeCode: f.leaveTypeCode } : {}), isActive: f.isActive });
      if (r.error) return setErr(r.error);
      setOpen(false);
      router.refresh();
    });
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setErr(''); if (o) setF(init); }}>
      <DialogTrigger className={code ? ui.small : ui.ghost}>{code ? 'Sửa' : 'Thêm ký hiệu'}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{code ? `Ký hiệu ${code.code}` : 'Thêm ký hiệu chấm công'}</DialogTitle><DialogDescription>Dùng chung cho mọi cơ sở và văn phòng điều hành. Hệ số lương theo Bộ luật Lao động 2019 (Điều 98): ngày thường 150%, nghỉ tuần 200%, lễ Tết 300% chưa kể lương ngày lễ, làm đêm thêm ít nhất 30%.</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1">Ký hiệu<input className={ui.input} disabled={!!code} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9/+]/g, '').slice(0, 8) })} /></label>
          <label className="space-y-1">Loại<select className={ui.input} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as AttendanceCodeKind })}>{Object.entries(KIND_VI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="space-y-1 sm:col-span-2">Tên<input className={ui.input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="space-y-1 sm:col-span-2">Tên tiếng Anh<input className={ui.input} value={f.nameEn} onChange={(e) => setF({ ...f, nameEn: e.target.value })} /></label>
          {f.kind === 'WORK' && <label className="space-y-1">Số công<select className={ui.input} value={f.workDays} onChange={(e) => setF({ ...f, workDays: e.target.value })}><option value="1">1 công</option><option value="0.5">0,5 công</option></select></label>}
          <label className="space-y-1">Hệ số lương (%)<input className={ui.input} inputMode="numeric" value={f.payRatePct} onChange={(e) => setF({ ...f, payRatePct: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></label>
          {f.kind !== 'WORK' && <label className="space-y-1">Loại nghỉ liên kết<input className={ui.input} placeholder="AL, CL, SL…" value={f.leaveTypeCode} onChange={(e) => setF({ ...f, leaveTypeCode: e.target.value.toUpperCase().slice(0, 10) })} /></label>}
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.paid} onChange={(e) => setF({ ...f, paid: e.target.checked })} />Công ty trả lương ngày này</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.night} onChange={(e) => setF({ ...f, night: e.target.checked })} />Ca đêm</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />Đang dùng</label>
        </div>
        {err && <Alert variant="destructive" className="text-sm">{err}</Alert>}
        <DialogFooter><button className={ui.primary} disabled={!ok || pending} onClick={save}>Lưu</button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
