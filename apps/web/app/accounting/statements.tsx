import { FilterForm } from '@/components/pms/filter-form';
import { fmtDate } from '@lc/shared';
import Link from 'next/link';
import { vnd, type B01Report, type B02Report, type VatPreview, type VatReturnRow } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { ui } from '@/lib/ui';
import { VatActions } from './statements-client';
import { ExportButtons } from '@/components/pms/export-buttons';
import { propertyShort } from '@/components/pms/property';

const dmy = (s: string | null | undefined) => fmtDate(s);
/** Số âm trình bày trong ngoặc đơn theo thông lệ báo cáo tài chính */
const money = (s: string) => (s === '0' ? '-' : s.startsWith('-') ? `(${vnd(s.slice(1))})` : vnd(s));

/** Tab Báo cáo tài chính: B01-DN tại ngày cuối kỳ, B02-DN cho khoảng ngày đang chọn. */
export async function Statements({ from, to, pid, view, link }: { from: string; to: string; pid: string; view: string; link: (x: Record<string, string>) => string }) {
  const scope: Record<string, string> = pid ? { propertyId: pid } : {};
  const sub = (
    <div className="flex items-center gap-2 text-sm">
      {[['b01', 'B01-DN Tình hình tài chính'], ['b02', 'B02-DN Kết quả kinh doanh']].map(([k, l]) => <Link key={k} href={link({ view: k })} className={cn('rounded-full border px-3 py-1 text-xs', view === k ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>{l}</Link>)}
      {pid && <span className="text-xs text-warning">Đang lọc theo cơ sở {propertyShort(pid)}: báo cáo quản trị nội bộ, không phải báo cáo pháp lý.</span>}
    </div>
  );
  if (view === 'b02') {
    const qs = new URLSearchParams({ from, to, ...scope }).toString();
    const b = await api<B02Report>(`/accounting/statements/b02?${qs}`);
    return (
      <div className="space-y-3">
        {sub}
        <div className="flex items-center justify-between"><div><h2 className="font-semibold">Báo cáo kết quả hoạt động kinh doanh</h2><p className="text-xs text-muted-foreground">Mẫu số B02-DN (Thông tư 99/2025/TT-BTC) · từ {dmy(b.from)} đến {dmy(b.to)} · đơn vị tính: đồng</p></div><ExportButtons href={`/accounting/export/b02?${qs}`} csv /></div>
        <div className="overflow-x-auto max-w-4xl"><table className="w-full text-sm">
          <thead className="bg-muted text-xs text-muted-foreground"><tr><th className="px-3 py-2 text-left">Chỉ tiêu</th><th>Mã số</th><th className="text-right">Kỳ này</th><th className="px-3 text-right">Cùng kỳ năm trước</th></tr></thead>
          <tbody>{b.lines.map((l) => <tr key={l.code} className={cn('border-t border-border', l.level === 0 && 'font-semibold')}><td className={cn('px-3 py-1.5', l.level === 2 && 'pl-8 italic')}>{l.name}</td><td className="text-center font-mono text-xs">{l.code}</td><td className="text-right tabular-nums">{money(l.value)}</td><td className="px-3 text-right tabular-nums text-muted-foreground">{money(l.prior)}</td></tr>)}</tbody>
        </table></div>
      </div>
    );
  }
  const qs = new URLSearchParams({ asOf: to, ...scope }).toString();
  const b = await api<B01Report>(`/accounting/statements/b01?${qs}`);
  return (
    <div className="space-y-3">
      {sub}
      <div className="flex items-center justify-between"><div><h2 className="font-semibold">Báo cáo tình hình tài chính</h2><p className="text-xs text-muted-foreground">Mẫu số B01-DN (Thông tư 99/2025/TT-BTC) · tại ngày {dmy(b.asOf)} · đơn vị tính: đồng</p></div><ExportButtons href={`/accounting/export/b01?${qs}`} csv /></div>
      <p className={cn('text-sm', b.check.balanced ? 'text-success' : 'text-destructive')}>{b.check.balanced ? `Cân: tổng tài sản = tổng nguồn vốn = ${vnd(b.check.assets)} đ` : `Không cân: tài sản ${vnd(b.check.assets)} khác nguồn vốn ${vnd(b.check.sources)}`}</p>
      {b.unmapped.length > 0 && <p className="text-sm text-destructive">Tài khoản có số dư chưa đưa vào chỉ tiêu nào: {b.unmapped.map((u) => `${u.account} (${vnd(u.balance)})`).join(', ')}</p>}
      <div className="overflow-x-auto max-w-4xl"><table className="w-full text-sm">
        <thead className="bg-muted text-xs text-muted-foreground"><tr><th className="px-3 py-2 text-left">Chỉ tiêu</th><th>Mã số</th><th className="text-right">Số cuối kỳ</th><th className="px-3 text-right">Số đầu năm</th></tr></thead>
        <tbody>
          {b.lines.filter((l) => l.level < 2 || l.value !== '0' || l.opening !== '0').map((l) => (
            <tr key={l.code} className={cn('border-t border-border', l.level === 0 && 'bg-muted/50 font-semibold', l.level === 1 && 'font-medium')}>
              <td className={cn('px-3 py-1', l.level === 2 && 'pl-6', l.level === 3 && 'pl-10 text-muted-foreground')}>{l.name}</td>
              <td className="text-center font-mono text-xs">{l.code}</td>
              <td className="text-right tabular-nums">{money(l.value)}</td>
              <td className="px-3 text-right tabular-nums text-muted-foreground">{money(l.opening)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <p className="max-w-4xl text-xs text-muted-foreground">Chỉ tiêu chi tiết không có số liệu được ẩn trên màn hình; file CSV giữ đủ mã số theo mẫu. Công nợ, chi phí trả trước đang trình bày ngắn hạn; kế toán trưởng phân loại dài hạn (nếu có) trước khi nộp.</p>
    </div>
  );
}

const ROWS: [string, string, boolean?][] = [
  ['22', 'Thuế GTGT còn được khấu trừ kỳ trước chuyển sang'],
  ['23', 'Giá trị hàng hoá, dịch vụ mua vào'],
  ['24', 'Thuế GTGT hàng hoá, dịch vụ mua vào'],
  ['25', 'Thuế GTGT được khấu trừ kỳ này', true],
  ['26', 'Bán ra không chịu thuế GTGT'],
  ['29', 'Bán ra thuế suất 0%'],
  ['30', 'Bán ra thuế suất 5%: giá trị'],
  ['31', 'Bán ra thuế suất 5%: thuế'],
  ['32', 'Bán ra thuế suất 10% (gồm 8% được giảm): giá trị'],
  ['33', 'Bán ra thuế suất 10% (gồm 8% được giảm): thuế'],
  ['32a', 'Bán ra không phải kê khai, tính nộp thuế'],
  ['34', 'Tổng doanh thu bán ra', true],
  ['35', 'Tổng thuế GTGT bán ra', true],
  ['36', 'Thuế GTGT phát sinh trong kỳ ([35] - [25])', true],
  ['40', 'Thuế GTGT còn phải nộp trong kỳ', true],
  ['41', 'Thuế GTGT chưa khấu trừ hết kỳ này'],
  ['43', 'Thuế GTGT còn được khấu trừ chuyển kỳ sau', true],
];

/** Tab Thuế GTGT: lập tờ khai 01/GTGT theo tháng/quý, đối chiếu sổ cái, chốt và bù trừ. */
export async function VatReturn({ period, link, canFile, isAdmin }: { period: string; link: (x: Record<string, string>) => string; canFile: boolean; isAdmin: boolean }) {
  if (!canFile) return <p className="text-sm">Tờ khai thuế GTGT lập cho cả công ty, dành cho kế toán, quản lý toàn chuỗi.</p>;
  const [p, list] = await Promise.all([api<VatPreview>(`/accounting/vat-returns/${period}`), api<VatReturnRow[]>('/accounting/vat-returns')]);
  const filed = p.filed?.status === 'FILED';
  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
      <div className="space-y-3">
        <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="tab" value="vat" />
          <label className="text-muted-foreground">Kỳ khai</label>
          <input name="period" defaultValue={period} className={cn(ui.input, "w-32 font-mono")} placeholder="2026-12" />
          <span className="text-xs text-muted-foreground">tháng YYYY-MM hoặc quý YYYY-Q1…Q4</span>
          <ExportButtons className="ml-auto" href={`/accounting/export/vat?period=${period}`} csv csvLabel="CSV nhập HTKK" />
        </FilterForm>
        <div>
          <h2 className="font-semibold">Tờ khai thuế GTGT mẫu 01/GTGT · kỳ {period}</h2>
          <p className="text-xs text-muted-foreground">Từ {dmy(p.from)} đến {dmy(p.to)} · bán ra lấy từ folio đã qua kiểm toán đêm, mua vào lấy từ hoá đơn đầu vào đã ghi sổ{p.previous ? ` · [22] lấy từ tờ khai ${p.previous.period}` : ''}{filed ? ` · đã chốt ${dmy(p.filed!.filedAt)} bởi ${p.filed!.filedBy}` : ''}</p>
        </div>
        {p.blockers.map((w) => <p key={w} className="text-sm text-destructive">Chưa chốt được: {w}</p>)}
        {p.warnings.map((w) => <p key={w} className="text-sm text-warning">{w}</p>)}
        {p.nonCashAdjustment && p.nonCashAdjustment.invoices > 0 && <p className="text-sm text-muted-foreground">Chỉ tiêu [25] đã trừ {vnd(p.nonCashAdjustment.vat)} thuế của {p.nonCashAdjustment.invoices} hoá đơn từ 5 triệu trả tiền mặt trong kỳ (không được khấu trừ).</p>}
        <div className="overflow-x-auto max-w-3xl"><table className="w-full text-sm">
          <thead className="bg-muted text-xs text-muted-foreground"><tr><th className="px-3 py-2 text-left">Chỉ tiêu</th><th>Mã</th><th className="px-3 text-right">Số tiền</th></tr></thead>
          <tbody>{ROWS.map(([k, name, bold]) => <tr key={k} className={cn('border-t border-border', bold && 'font-semibold')}><td className="px-3 py-1.5">{name}</td><td className="text-center font-mono text-xs">[{k}]</td><td className="px-3 text-right tabular-nums">{vnd(p.rows[k] ?? '0')}</td></tr>)}</tbody>
        </table></div>
        {p.reducedRateAppendix.length > 0 && (
          <div className="max-w-3xl rounded-lg border border-border p-3 text-sm">
            <div className="font-medium">Phụ lục giảm thuế GTGT</div>
            {p.reducedRateAppendix.map((r) => <p key={r.rate}>Doanh thu áp dụng 8%: {vnd(r.value)} đ · thuế {vnd(r.tax)} đ · số thuế được giảm (2%): <b>{vnd(r.reduction)} đ</b></p>)}
          </div>
        )}
        <p className="max-w-3xl text-xs text-muted-foreground">Số liệu để kế toán nhập vào phần mềm HTKK / eTax. Doanh thu theo dòng folio, chưa theo hoá đơn điện tử đã xuất; đối chiếu với bảng kê hoá đơn trước khi nộp. Mẫu tờ khai mới theo Thông tư 89/2026 áp dụng từ 01/07/2026 thêm một số chỉ tiêu (23a, 24a, 32b, 34a) chưa phát sinh ở khách sạn.</p>
      </div>
      <div className="space-y-4">
        <div className="rounded-lg border border-border p-3">
          <div className="mb-2 font-medium">Chốt tờ khai</div>
          <p className="mb-2 text-xs text-muted-foreground">Chốt sẽ lưu số liệu, ghi bút toán bù trừ Nợ 33311 / Có 1331 vào ngày cuối kỳ và chuyển [43] sang kỳ sau. Chốt trước khi khoá sổ tháng.</p>
          <VatActions period={period} status={p.filed?.status ?? null} canFile={canFile} isAdmin={isAdmin} blocked={p.blockers.length > 0} />
        </div>
        <div className="rounded-lg border border-border p-3 text-sm">
          <div className="mb-2 font-medium">Các kỳ đã chốt</div>
          {list.length === 0 && <p className={ui.empty}>Chưa có</p>}
          {list.map((r) => <Link key={r.period} href={link({ period: r.period })} className="flex justify-between border-t border-border py-1 text-xs first:border-0"><span className="font-mono">{r.period}</span><span>{r.status === 'FILED' ? (r.payable !== '0' ? `nộp ${vnd(r.payable)}` : `chuyển ${vnd(r.carryForward)}`) : 'đã huỷ chốt'}</span></Link>)}
        </div>
      </div>
    </div>
  );
}
