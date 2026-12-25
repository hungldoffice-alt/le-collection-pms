'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { fmtDate } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { PayrollConfig, Property } from '@/lib/api';
import { Alert } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { approvePayroll, cancelPayroll, computePayroll, payPayroll, saveSettings, setPayrollLine } from './actions';
import { DEPT_VI } from './labels';

const digits = (v: string) => v.replace(/\D/g, '');

function useAct() {
  const router = useRouter();
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const go = <T,>(fn: () => Promise<{ error?: string; data?: T }>, after?: (d: T) => void) =>
    start(async () => {
      setErr('');
      setMsg('');
      const r = await fn();
      if (r.error) return setErr(r.error);
      after?.(r.data as T);
      router.refresh();
    });
  const note = err ? <Alert variant="destructive" className="text-sm">{err}</Alert> : msg ? <Alert className="text-sm">{msg}</Alert> : null;
  return { go, pending, note, setErr, setMsg };
}

/** Lập hoặc tính lại bảng lương nháp từ bảng công đã khoá */
export function ComputeButton({ pid, month, again }: { pid: string; month: string; again?: boolean }) {
  const { go, pending, note, setMsg } = useAct();
  return (
    <div className="space-y-2">
      <button className={again ? ui.ghost : ui.primary} disabled={pending} onClick={() => go(() => computePayroll(pid, month), (d) => setMsg(d.skipped.length ? `Đã tính ${d.lineCount} phiếu lương. Bỏ qua ${d.skipped.length} người chưa có hợp đồng: ${d.skipped.map((s) => s.code).join(', ')}` : `Đã tính ${d.lineCount} phiếu lương.`))}>
        {pending ? 'Đang tính…' : again ? 'Tính lại theo bảng công' : 'Lập bảng lương'}
      </button>
      {note}
    </div>
  );
}

/** Nhập thưởng, ghi chú cho một phiếu lương nháp */
export function BonusDialog({ id, name, bonus, note: n0, advance = '0', adjustment = '0', imported = false }: { id: string; name: string; bonus: string; note: string | null; advance?: string; adjustment?: string; imported?: boolean }) {
  const [open, setOpen] = useState(false);
  const [b, setB] = useState(bonus === '0' ? '' : bonus);
  const [adv, setAdv] = useState(advance === '0' ? '' : advance);
  const [adj, setAdj] = useState(adjustment === '0' ? '' : adjustment);
  const [n, setN] = useState(n0 ?? '');
  const { go, pending, note, setErr } = useAct();
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setErr(''); }}>
      <DialogTrigger className={ui.small}>{imported ? 'Tạm ứng, cộng bù' : 'Thưởng, tạm ứng'}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{imported ? 'Tạm ứng, cộng bù' : 'Thưởng'}: {name}</DialogTitle><DialogDescription>{imported ? 'Phiếu nhập từ file Excel: lương, công, thưởng theo file. Ở đây chỉ sửa tạm ứng và cộng bù / truy thu; thực lĩnh làm tròn lại.' : 'Thưởng chịu thuế TNCN, cộng vào phiếu lương tháng này. Tính lại bảng lương vẫn giữ số đã nhập.'}</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm">
          {!imported && <label className="space-y-1">Tiền thưởng (đ)<input className={ui.input} inputMode="numeric" value={b} onChange={(e) => setB(digits(e.target.value))} placeholder="0" /></label>}
          <label className="space-y-1">Trừ tạm ứng (đ)<input className={ui.input} inputMode="numeric" value={adv} onChange={(e) => setAdv(digits(e.target.value))} placeholder="0" /><span className="block text-xs text-muted-foreground">Trừ vào thực lĩnh, ghi Nợ 334 / Có 141 khi duyệt.</span></label>
          <label className="space-y-1">Cộng bù, truy lĩnh (đ)<input className={ui.input} inputMode="numeric" value={adj} onChange={(e) => setAdj(e.target.value.replace(/[^\d-]/g, '').replace(/(?!^)-/g, ''))} placeholder="0" /><span className="block text-xs text-muted-foreground">Cộng sau thuế vào thực lĩnh; số âm là truy thu.</span></label>
          <label className="space-y-1">Ghi chú<input className={ui.input} value={n} onChange={(e) => setN(e.target.value)} maxLength={200} placeholder="Thưởng doanh số tháng" /></label>
        </div>
        {note}
        <DialogFooter><button className={ui.primary} disabled={pending} onClick={() => go(() => setPayrollLine(id, imported ? bonus : b || '0', n, adv || '0', adj && adj !== '-' ? adj : '0'), () => setOpen(false))}>Lưu</button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Duyệt, chi lương, huỷ */
export function RunActions({ id, status, canApprove, canEdit, today, net }: { id: string; status: string; canApprove: boolean; canEdit: boolean; today: string; net: string }) {
  const { go, pending, note, setMsg, setErr } = useAct();
  const [payOpen, setPayOpen] = useState(false);
  const ask = useConfirm();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [method, setMethod] = useState<'BANK' | 'CASH'>('BANK');
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState('');
  const canCancel = status === 'DRAFT' ? canEdit : status === 'APPROVED' && canApprove;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {status === 'DRAFT' && canApprove && <button className={ui.primary} disabled={pending} onClick={async () => { if (!(await ask({ action: 'pay.approve', subject: `Bảng lương, thực lĩnh ${money(net)}`, typeToConfirm: 'DUYET', details: ['Ghi sổ chi phí lương, BHXH, thuế TNCN. Sau khi duyệt không sửa bảng lương được, chỉ huỷ được kèm lý do.', 'Kiểm soát hai người: ai đã tính hoặc sửa bảng lương này thì không tự duyệt được.'] }))) return; go(() => approvePayroll(id), (d) => setMsg(d.voucherNo ? `Đã duyệt, ghi sổ chứng từ ${d.voucherNo}.` : 'Đã duyệt.')); }}>Duyệt và ghi sổ</button>}
        {status === 'APPROVED' && canApprove && (
          <Dialog open={payOpen} onOpenChange={(o) => { setPayOpen(o); setErr(''); }}>
            <DialogTrigger className={ui.primary}>Chi lương</DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Chi lương</DialogTitle><DialogDescription>Ghi Nợ 334 / Có 1121 (chuyển khoản) hoặc 1111 (tiền mặt) tổng thực lĩnh {Number(net).toLocaleString('vi-VN')} đ. Hệ thống chỉ ghi sổ, không tự chuyển tiền.</DialogDescription></DialogHeader>
              <div className="grid gap-3 text-sm sm:grid-cols-2">
                <label className="space-y-1">Hình thức<select className={ui.input} value={method} onChange={(e) => setMethod(e.target.value as 'BANK' | 'CASH')}><option value="BANK">Chuyển khoản</option><option value="CASH">Tiền mặt</option></select></label>
                <label className="space-y-1">Ngày chi<DateInput className={ui.input} value={date} onChange={(e) => setDate(e.target.value)} /></label>
              </div>
              {note}
              <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[!date && 'ngày']} onClick={async () => { if (await ask({ action: 'pay.pay', subject: `Chi lương ${money(net)} bằng ${method === 'BANK' ? 'chuyển khoản' : 'tiền mặt'} ngày ${fmtDate(date)}` })) go(() => payPayroll(id, method, date), () => setPayOpen(false)); }}>Ghi sổ chi lương</GuardButton></DialogFooter>
            </DialogContent>
          </Dialog>
        )}
        {canCancel && (
          <Dialog open={cancelOpen} onOpenChange={(o) => { setCancelOpen(o); setErr(''); }}>
            <DialogTrigger className={ui.ghost}>Huỷ bảng lương</DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Huỷ bảng lương</DialogTitle><DialogDescription>{status === 'APPROVED' ? 'Bảng đã ghi sổ: hệ thống lập chứng từ đảo. ' : ''}Sau khi huỷ có thể mở khoá bảng công, sửa rồi lập lại.</DialogDescription></DialogHeader>
              <label className="space-y-1 text-sm">Lý do<input className={ui.input} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Sai ngày công bộ phận buồng" /></label>
              {note}
              <DialogFooter><GuardButton className={ui.danger} disabled={pending} missing={[reason.trim().length < 3 && 'lý do (ít nhất 3 ký tự)']} onClick={() => go(() => cancelPayroll(id, reason.trim()), () => setCancelOpen(false))}>Huỷ bảng lương</GuardButton></DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </div>
      {!payOpen && !cancelOpen && note}
    </div>
  );
}

/** Sửa tham số tính lương: giảm trừ, lương cơ sở, vùng, tỷ lệ BH, làm thêm, TK chi phí */
export function SettingsDialog({ cfg, props }: { cfg: PayrollConfig; props: Property[] }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(cfg);
  const { go, pending, note, setErr } = useAct();
  const money = (k: 'personalDeduction' | 'dependentDeduction' | 'baseSalaryRef' | 'flatThreshold', label: string) => (
    <label className="space-y-1">{label}<input className={ui.input} inputMode="numeric" value={f[k]} onChange={(e) => setF({ ...f, [k]: digits(e.target.value) })} /></label>
  );
  const pct = (get: number, set: (v: number) => void, label: string) => (
    <label className="space-y-1">{label}<input className={ui.input} inputMode="decimal" defaultValue={String(get / 100).replace('.', ',')} onChange={(e) => { const v = Number(e.target.value.replace(',', '.')); if (Number.isFinite(v)) set(Math.round(v * 100)); }} /></label>
  );
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setErr(''); if (o) setF(cfg); }}>
      <DialogTrigger className={ui.ghost}>Sửa tham số</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>Tham số tính lương</DialogTitle><DialogDescription>Áp dụng cho bảng lương lập từ nay; bảng đã lập giữ tham số lúc tính. Tỷ lệ nhập theo %.</DialogDescription></DialogHeader>
        <div className="grid max-h-[60vh] gap-3 overflow-y-auto text-sm sm:grid-cols-2">
          {money('personalDeduction', 'Giảm trừ bản thân / tháng')}
          {money('dependentDeduction', 'Giảm trừ mỗi người phụ thuộc')}
          {money('baseSalaryRef', 'Lương cơ sở (trần BHXH, BHYT = 20 lần)')}
          {money('flatThreshold', 'Ngưỡng khấu trừ 10% (HĐ dưới 3 tháng)')}
          {(['I', 'II', 'III', 'IV'] as const).map((r) => <label key={r} className="space-y-1">Lương tối thiểu vùng {r}<input className={ui.input} inputMode="numeric" value={f.regionMinWage[r] ?? ''} onChange={(e) => setF({ ...f, regionMinWage: { ...f.regionMinWage, [r]: digits(e.target.value) } })} /></label>)}
          {props.map((p) => <label key={p.id} className="space-y-1">Vùng: {p.name}<select className={ui.input} value={f.propertyRegion[p.id] ?? ''} onChange={(e) => { const pr = { ...f.propertyRegion }; if (e.target.value) pr[p.id] = e.target.value; else delete pr[p.id]; setF({ ...f, propertyRegion: pr }); }}><option value="">Theo mặc định (vùng {f.propertyRegion.default ?? 'II'})</option>{['I', 'II', 'III', 'IV'].map((r) => <option key={r} value={r}>Vùng {r}</option>)}</select></label>)}
          {pct(f.employee.si, (v) => setF((x) => ({ ...x, employee: { ...x.employee, si: v } })), 'BHXH người lao động (%)')}
          {pct(f.employer.si, (v) => setF((x) => ({ ...x, employer: { ...x.employer, si: v } })), 'BHXH doanh nghiệp (%)')}
          {pct(f.otRateBp, (v) => setF((x) => ({ ...x, otRateBp: v })), 'Lương làm thêm (% lương giờ, luật: ít nhất 150)')}
          {pct(f.holidayRateBp ?? 30000, (v) => setF((x) => ({ ...x, holidayRateBp: v })), 'Lương làm ngày lễ (% lương ngày, luật: ít nhất 300)')}
          <label className="space-y-1 sm:col-span-2">Ngày lễ, tết trong năm (mỗi ngày dd/mm/yyyy, cách nhau dấu phẩy)<input className={ui.input} defaultValue={(f.holidays ?? []).map((d) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`).join(', ')} onChange={(e) => { const days = e.target.value.split(/[,;\s]+/).map((t) => t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)).filter((m): m is RegExpMatchArray => !!m).map((m) => `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`); setF((x) => ({ ...x, holidays: days })); }} placeholder="01/01/2027, 16/02/2027" /></label>
          <div className="text-xs font-medium text-muted-foreground sm:col-span-2">Chính sách của công ty</div>
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!f.payBeyondStd} onChange={(e) => setF({ ...f, payBeyondStd: e.target.checked })} />Trả lương cả công làm vượt công chuẩn</label>
          <label className="space-y-1">Làm tròn thực lĩnh<select className={ui.input} value={String(f.roundNetTo ?? 0)} onChange={(e) => setF({ ...f, roundNetTo: Number(e.target.value) })}><option value="0">Không làm tròn</option><option value="1000">Đến nghìn đồng</option><option value="10000">Đến chục nghìn đồng</option></select></label>
          <label className="flex items-center gap-2 self-end"><input type="checkbox" checked={f.includeSc} onChange={(e) => setF({ ...f, includeSc: e.target.checked })} />Đưa phí phục vụ đã chia vào phiếu lương</label>
          {[['default', 'Mặc định (bộ phận vận hành)'], ...Object.entries(DEPT_VI)].map(([k, label]) => <label key={k} className="space-y-1">TK chi phí: {label}<input className={ui.input} inputMode="numeric" value={f.expenseAccounts[k] ?? ''} placeholder={f.expenseAccounts.default} onChange={(e) => { const ea = { ...f.expenseAccounts }; const v = digits(e.target.value); if (v) ea[k] = v; else if (k !== 'default') delete ea[k]; else ea[k] = ''; setF({ ...f, expenseAccounts: ea }); }} /></label>)}
        </div>
        {note}
        <DialogFooter><button className={ui.primary} disabled={pending} onClick={() => go(() => saveSettings(f), () => setOpen(false))}>Lưu tham số</button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Mở phiếu lương chi tiết (nội dung dựng sẵn ở máy chủ) */
export function PayslipDialog({ title, label, children }: { title: string; label: React.ReactNode; children: React.ReactNode }) {
  return (
    <Dialog>
      <DialogTrigger className="text-left underline-offset-2 hover:underline">{label}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>Phiếu lương</DialogDescription></DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
