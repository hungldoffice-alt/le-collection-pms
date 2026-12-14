import type { PayslipLine } from '@/lib/api';
import { Money } from '@/components/pms/layout';
import { PIT_VI } from './labels';

const n = (s: string) => Number(s).toLocaleString('vi-VN');

/** Phiếu lương một nhân viên: dùng ở bảng lương và mục Của tôi */
export function PayslipCard({ l, month }: { l: PayslipLine; month: string }) {
  const Row = ({ label, value, sub, strong, minus }: { label: string; value: string; sub?: string; strong?: boolean; minus?: boolean }) =>
    BigInt(value) === 0n && !strong ? null : (
      <div className={strong ? 'flex justify-between border-t pt-2 font-semibold' : 'flex justify-between'}>
        <span>{label}{sub && <span className="ml-1 text-xs text-muted-foreground">{sub}</span>}</span>
        <span className="tabular-nums">{minus ? '−' : ''}<Money value={value} /></span>
      </div>
    );
  const ins = BigInt(l.empSi) + BigInt(l.empHi) + BigInt(l.empUi);
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap justify-between gap-2 text-muted-foreground">
        <span>Tháng {month.slice(5)}/{month.slice(0, 4)}</span>
        <span>Ngày công {n(l.workDays)}{Number(l.paidLeave) ? ` + phép ${n(l.paidLeave)}` : ''} / {n(l.stdDays)}{Number(l.otHours) ? `, làm thêm ${n(l.otHours)} giờ` : ''}</span>
      </div>
      <div className="space-y-1">
        <Row label="Lương theo ngày công" value={l.salary} sub={`lương HĐ ${Number(l.baseSalary).toLocaleString('vi-VN')}`} />
        {l.allowances.filter((a) => BigInt(a.amount) > 0n).map((a) => <Row key={a.code} label={a.name} value={a.amount} sub={a.taxable ? undefined : 'không chịu thuế'} />)}
        <Row label="Làm thêm giờ" value={l.otPay} />
        <Row label="Làm ngày lễ" value={l.holidayPay ?? '0'} sub={Number(l.holidayDays ?? 0) ? `${n(l.holidayDays!)} công` : undefined} />
        <Row label="Thưởng" value={l.bonus} />
        <Row label="Phí phục vụ (SC)" value={l.scAmount} />
        <Row label="Tổng thu nhập" value={l.gross} strong />
      </div>
      <div className="space-y-1">
        <Row label="BHXH 8%" value={l.empSi} minus />
        <Row label="BHYT 1,5%" value={l.empHi} minus />
        <Row label="BHTN 1%" value={l.empUi} minus />
        <Row label="Thuế TNCN" value={l.pit} sub={PIT_VI[l.pitMethod]} minus />
        <Row label="Trừ tạm ứng" value={l.advance ?? '0'} minus />
        <Row label="Cộng bù, truy lĩnh" value={l.adjustment ?? '0'} />
        <Row label="Làm tròn" value={l.rounding ?? '0'} />
        <Row label="Thực lĩnh" value={l.net} strong />
      </div>
      <details className="rounded-md border px-3 py-2 text-xs text-muted-foreground">
        <summary className="cursor-pointer">Cách tính thuế và bảo hiểm</summary>
        <div className="mt-2 space-y-1">
          <div>Lương đóng bảo hiểm: {n(l.insuranceSalary)}{BigInt(l.insuranceSalary) === 0n ? ' (không đóng tháng này)' : ''}; tổng BH người lao động {n(ins.toString())}</div>
          <div>Thu nhập chịu thuế: {n(l.taxableIncome)} (đã trừ phụ cấp không chịu thuế và phần làm thêm cao hơn giờ thường {n(l.otExempt)})</div>
          {l.pitMethod === 'PROGRESSIVE' && <div>Giảm trừ gia cảnh {n(l.familyDeduction)}; thu nhập tính thuế {n(l.assessable)}</div>}
          <div>Doanh nghiệp đóng thêm: BHXH {n(l.erSi)}, BHYT {n(l.erHi)}, BHTN {n(l.erUi)}, KPCĐ {n(l.erUnion)}</div>
          {l.note && <div>Ghi chú: {l.note}</div>}
        </div>
      </details>
    </div>
  );
}
