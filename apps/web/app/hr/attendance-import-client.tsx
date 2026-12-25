'use client';
import { FileInput } from '@/components/pms/file-input';
import { GuardButton } from '@/components/pms/guard-button';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { attendanceCode, deptName, levelLabel, type OrgLevel, type OrgUnit } from '@lc/shared';
import type { AttendanceImportResult, Property } from '@/lib/api';
import { Alert } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { ui } from '@/lib/ui';

const dmy = (d: string | null | undefined) => (d ? d.split('-').reverse().join('/') : '');

/**
 * 15/12/2026: nhập bảng chấm công của công ty (sheet "Chấm công" trong file bảng lương). Mỗi ô ký hiệu (W, W/2, OFF, NOP…)
 * thành một ngày chấm công; tuỳ chọn cập nhật chức vụ, ngày nhận việc, khối / cấp / bộ phận theo file. Xem trước rồi mới ghi.
 */
export function ImportAttendanceDialog({ props }: { props: Property[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [profile, setProfile] = useState(true);
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState('');
  const [res, setRes] = useState<AttendanceImportResult | null>(null);
  const name = (id: string | null) => (id ? props.find((p) => p.id === id)?.shortName ?? props.find((p) => p.id === id)?.name ?? id : '');

  const send = async (dryRun: boolean, applyProfile = profile) => {
    if (!file) return;
    setPending(true);
    setErr('');
    const fd = new FormData();
    fd.append('file', file);
    fd.append('dryRun', String(dryRun));
    fd.append('applyProfile', String(applyProfile));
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
  const blocked = !res || res.errors.length > 0 || res.lines.every((l) => !l.code);
  const changes = res?.lines.filter((l) => Object.keys(l.profile).length) ?? [];

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setRes(null); setErr(''); setFile(null); } }}>
      <DialogTrigger className={ui.ghost}>Nhập bảng công từ Excel</DialogTrigger>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Nhập bảng chấm công từ file Excel</DialogTitle>
          <DialogDescription>Đọc sheet &quot;Chấm công&quot; theo ký hiệu của công ty (W, W/2, N, OFF, NOP, AL, CL…). Mỗi ô thành một ngày chấm công, lịch ca còn trống được xếp theo mã ca. Ngày đã chấm bằng máy, ngày nghỉ theo đơn đã duyệt và tháng đã khoá bảng công được giữ nguyên.</DialogDescription>
        </DialogHeader>
        {!res?.committed && (
          <div className="grid gap-3 text-sm">
            <div className="space-y-1"><span className="block">File bảng công (.xlsx, có sheet &quot;Chấm công&quot;; nếu cùng file có sheet &quot;Bảng lương&quot; thì nhận mã nhân viên theo họ tên)</span><FileInput aria-label="File bảng công" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setRes(null); }} /></div>
            <label className="flex items-center gap-2"><input type="checkbox" checked={profile} onChange={(e) => { setProfile(e.target.checked); if (res) void send(true, e.target.checked); }} />Cập nhật hồ sơ theo file: chức vụ, ngày nhận việc, số điện thoại, khối (văn phòng điều hành / cơ sở), cấp và bộ phận</label>
          </div>
        )}
        {err && <Alert variant="destructive" className="text-sm">{err}</Alert>}
        {res && (
          <div className="max-h-[55vh] space-y-3 overflow-y-auto text-sm">
            {res.committed && <Alert className="text-sm">Đã nhập {res.toWrite} ngày công của {res.lines.filter((l) => l.code).length} nhân viên, kỳ {dmy(res.from)} – {dmy(res.to)}{changes.length ? `, cập nhật ${changes.length} hồ sơ` : ''}.</Alert>}
            <p className="text-muted-foreground">Sheet &quot;{res.sheet}&quot;, kỳ công {dmy(res.from)} – {dmy(res.to)}. {res.toWrite} ngày sẽ ghi{res.kept ? `, ${res.kept} ngày giữ nguyên (đã chấm máy hoặc có đơn nghỉ)` : ''}. Ký hiệu: {Object.entries(res.counts).map(([c, n]) => `${c} ${n}`).join(', ')}.</p>
            {res.errors.map((e) => <Alert key={e} variant="destructive" className="text-sm">{e}</Alert>)}
            {res.unmatched.length > 0 && <Alert variant="destructive" className="text-sm">Không tìm thấy hồ sơ (bỏ qua): {res.unmatched.map((u) => `hàng ${u.row} ${u.fullName}`).join(', ')}</Alert>}
            {res.warnings.length > 0 && <Alert className="text-sm"><ul className="list-disc pl-4">{res.warnings.map((w) => <li key={w}>{w}</li>)}</ul></Alert>}
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-xs tabular-nums">
                <thead className="bg-muted/50"><tr><th className="p-2 text-left">Nhân viên</th><th className="p-2 text-left">Cơ sở</th><th className="p-2 text-right">Ngày có ký hiệu</th><th className="p-2 text-right">Công</th><th className="p-2 text-right">File ghi</th><th className="p-2 text-left">Cập nhật hồ sơ</th></tr></thead>
                <tbody>
                  {res.lines.map((l) => (
                    <tr key={l.row} className="border-t align-top">
                      <td className="p-2">{l.code ?? <span className="text-destructive">chưa có hồ sơ</span>} {l.fullName}<div className="text-muted-foreground">{l.position}</div></td>
                      <td className="p-2">{name(l.propertyId)}</td>
                      <td className="p-2 text-right">{l.days}</td>
                      <td className="p-2 text-right font-medium">{l.workDays}</td>
                      <td className={`p-2 text-right ${l.fileWorkDays !== null && Math.abs(l.fileWorkDays - l.workDays) > 0.01 ? 'text-destructive' : ''}`}>{l.fileWorkDays ?? ''}</td>
                      <td className="p-2">
                        {l.profile.orgUnit && <div>{l.profile.orgUnit === 'HQ' ? 'Văn phòng điều hành' : 'Cơ sở'} · {levelLabel(l.profile.orgUnit as OrgUnit, l.profile.orgLevel as OrgLevel)} · {deptName(l.profile.department ?? '')}</div>}
                        {l.profile.position && <div>Chức vụ: {l.profile.position}</div>}
                        {l.profile.startDate && <div>Vào làm: {dmy(l.profile.startDate)}</div>}
                        {l.profile.phone && <div>Điện thoại</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">Công đếm theo ký hiệu: {['W', 'W/2', 'NOP', 'OFF', 'AL', 'UP'].map((c) => `${c} = ${attendanceCode(c)?.workDays ?? 0}`).join(', ')}. Ô &quot;W+3&quot; là W kèm 3 giờ tăng ca (quản lý nhập thì tính là đã duyệt). Danh mục đầy đủ ở tab Ca làm việc.</p>
          </div>
        )}
        {!res?.committed && (
          <DialogFooter className="gap-2">
            <GuardButton className={ui.ghost} disabled={pending} missing={[!file && 'tệp']} onClick={() => send(true)}>{pending && !res ? 'Đang đọc…' : 'Xem trước'}</GuardButton>
            <button className={ui.primary} disabled={pending || blocked} onClick={() => send(false)}>{pending && res ? 'Đang nhập…' : 'Nhập vào PMS'}</button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
