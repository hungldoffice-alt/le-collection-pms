'use client';
import { MonthInput } from '@/components/pms/month-input';
import { FileInput } from '@/components/pms/file-input';
import { GuardButton } from '@/components/pms/guard-button';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { PayrollImportResult, Property } from '@/lib/api';
import { Alert } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';

const PIT_SHORT: Record<string, string> = { PROGRESSIVE: 'lũy tiến', FLAT10: '10%', NONE: '' };

/**
 * 15/12/2026: nhập bảng lương từ file Excel của công ty. Thu nhập (lương, công, tăng ca, NOP, phụ cấp, thưởng, tạm ứng) lấy theo file;
 * PMS tự tính phần luật định: BH người lao động + doanh nghiệp, KPCĐ, thuế TNCN, bù tăng ca lên mức luật định. Xem trước rồi mới ghi.
 */
export function ImportPayrollDialog({ month, props }: { month: string; props: Property[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [m, setM] = useState(month);
  const [insureAll, setInsureAll] = useState(false);
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState('');
  const [res, setRes] = useState<PayrollImportResult | null>(null);
  const name = (id: string) => props.find((p) => p.id === id)?.name ?? id;

  const send = async (dryRun: boolean, insure = insureAll) => {
    if (!file) return;
    setPending(true);
    setErr('');
    const fd = new FormData();
    fd.append('file', file);
    fd.append('month', m);
    fd.append('dryRun', String(dryRun));
    fd.append('insureAllOfficial', String(insure));
    try {
      const r = await fetch('/payroll/import', { method: 'POST', body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErr(Array.isArray(j.message) ? j.message.join(', ') : (j.message ?? `Lỗi ${r.status}`));
        return;
      }
      setRes(j as PayrollImportResult);
      if (!dryRun) router.refresh();
    } finally {
      setPending(false);
    }
  };
  const blocked = !res || res.errors.length > 0 || res.unmatched.length > 0 || res.properties.some((p) => p.replaces && p.replaces.status !== 'DRAFT');

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setRes(null); setErr(''); setFile(null); } }}>
      <DialogTrigger className={ui.ghost}>Nhập từ file Excel</DialogTrigger>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Nhập bảng lương từ file Excel</DialogTitle>
          <DialogDescription>Lương, ngày công, tăng ca, công lễ, phụ cấp, thưởng, tạm ứng lấy đúng theo file. PMS tự tính phần theo luật: BHXH, BHYT, BHTN, KPCĐ, thuế TNCN và bù tiền tăng ca lên mức luật định. Mỗi cơ sở thành một bảng lương nháp; người nhập không tự duyệt được.</DialogDescription>
        </DialogHeader>
        {!res?.imported && (
          <div className="grid gap-3 text-sm sm:grid-cols-[1fr_10rem]">
            <div className="space-y-1"><span className="block">File bảng lương (.xlsx, sheet "Bảng lương")</span><FileInput aria-label="File bảng lương" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setRes(null); }} /></div>
            <div className="space-y-1"><span className="block">Tháng lương</span><MonthInput aria-label="Tháng lương" required value={m} onChange={(e) => { setM(e.target.value); setRes(null); }} /></div>
            <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" checked={insureAll} onChange={(e) => { setInsureAll(e.target.checked); if (res) void send(true, e.target.checked); }} />Tính BH bắt buộc cho mọi nhân viên chính thức (kể cả dòng file ghi Bảo hiểm = Không)</label>
          </div>
        )}
        {err && <Alert variant="destructive" className="text-sm">{err}</Alert>}
        {res && (
          <div className="max-h-[55vh] space-y-3 overflow-y-auto text-sm">
            {res.imported && <Alert className="text-sm">Đã nhập {res.totals.lines} phiếu lương vào {res.runs?.length ?? 0} bảng lương nháp tháng {res.month.slice(5)}/{res.month.slice(0, 4)}. Người khác có quyền duyệt kiểm tra rồi bấm Duyệt và ghi sổ.</Alert>}
            {res.title && <p className="text-muted-foreground">{res.title}</p>}
            {res.errors.map((e) => <Alert key={e} variant="destructive" className="text-sm">{e}</Alert>)}
            {res.unmatched.length > 0 && <Alert variant="destructive" className="text-sm">Chưa có hồ sơ nhân viên (tạo ở Nhân sự đúng mã rồi nhập lại): {res.unmatched.map((u) => `${u.code} ${u.fullName}`).join(', ')}</Alert>}
            {res.uninsuredOfficial.length > 0 && <Alert className="text-sm">Luật BHXH bắt buộc đóng BH cho người có hợp đồng từ đủ 1 tháng. {res.uninsuredOfficial.length} nhân viên chính thức chưa tính BH: {res.uninsuredOfficial.join(', ')}.</Alert>}
            {res.empty.length > 0 && <p className="text-muted-foreground">Bỏ qua (không có lương tháng này): {res.empty.map((e) => e.code).join(', ')}</p>}
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-right tabular-nums">
                <thead className="bg-muted/50 text-xs"><tr><th className="p-2 text-left">Cơ sở</th><th className="p-2">Phiếu</th><th className="p-2">Thực lĩnh theo file</th><th className="p-2">Bù tăng ca</th><th className="p-2">BH NLĐ</th><th className="p-2">Thuế TNCN</th><th className="p-2">Thực lĩnh PMS</th><th className="p-2">DN đóng BH, KPCĐ</th></tr></thead>
                <tbody>
                  {res.properties.map((p) => (
                    <tr key={p.propertyId} className="border-t">
                      <td className="p-2 text-left">{name(p.propertyId)}{p.replaces && <span className="block text-xs text-muted-foreground">{p.replaces.status === 'DRAFT' ? `thay bảng nháp hiện có (${p.replaces.lines} phiếu)` : 'đã duyệt: phải huỷ trước'}</span>}{p.missingBank > 0 && <span className="block text-xs text-muted-foreground">{p.missingBank} người chưa có số TK</span>}</td>
                      <td className="p-2">{p.lines}</td><td className="p-2">{money(p.fileNet)}</td><td className="p-2">{money(p.otTopUp)}</td><td className="p-2">{money(p.insurance)}</td><td className="p-2">{money(p.pit)}</td><td className="p-2 font-medium">{money(p.net)}</td><td className="p-2">{money(p.employerCost)}</td>
                    </tr>
                  ))}
                  <tr className="border-t font-semibold"><td className="p-2 text-left">Tổng</td><td className="p-2">{res.totals.lines}</td><td className="p-2">{money(res.totals.fileNet)}</td><td colSpan={3} /><td className="p-2">{money(res.totals.net)}</td><td /></tr>
                </tbody>
              </table>
            </div>
            <details className="rounded-md border px-3 py-2">
              <summary className="cursor-pointer">Chi tiết từng người ({res.lines.length})</summary>
              <div className="overflow-x-auto mt-2"><table className="w-full text-right text-xs tabular-nums">
                <thead><tr><th className="p-1 text-left">Nhân viên</th><th className="p-1">Theo file</th><th className="p-1">Bù tăng ca</th><th className="p-1">BH</th><th className="p-1">Thuế</th><th className="p-1">PMS</th></tr></thead>
                <tbody>{res.lines.map((l) => <tr key={l.code} className="border-t"><td className="p-1 text-left">{l.code} {l.fullName}<span className="text-muted-foreground">{l.kind && l.kind !== 'Chính thức' ? `, ${l.kind.toLowerCase()}` : ''}</span></td><td className="p-1">{money(l.fileNet)}</td><td className="p-1">{money(l.otTopUp)}</td><td className="p-1">{money(l.insurance)}</td><td className="p-1">{money(l.pit)} {PIT_SHORT[l.pitMethod]}</td><td className="p-1 font-medium">{money(l.net)}</td></tr>)}</tbody>
              </table></div>
            </details>
            <p className="text-xs text-muted-foreground">Thuế 10% áp dụng cho thử việc, công nhật có thu nhập từ 2 triệu (Thông tư 111/2013). Người đã nộp cam kết mẫu 08/CK-TNCN thì không khấu trừ; PMS chưa có ô ghi nhận cam kết này.</p>
          </div>
        )}
        {!res?.imported && (
          <DialogFooter className="gap-2">
            <GuardButton className={ui.ghost} disabled={pending} missing={[!file && 'tệp']} onClick={() => send(true)}>{pending && !res ? 'Đang đọc…' : 'Xem trước'}</GuardButton>
            <button className={ui.primary} disabled={pending || blocked} onClick={() => send(false)}>{pending && res ? 'Đang nhập…' : 'Nhập vào PMS'}</button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
