import Link from 'next/link';
import { fmtDate, fmtDateTime, STATUTORY_LABEL } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { AckFunding, AdjustmentForm, RunFunding, VoidAdjustment } from './client';
import { ui } from '@/lib/ui';

type Obl = { id: string; status: 'OPEN' | 'COMPLETED' | 'NOT_APPLICABLE' } | null;
type VatRow = { period: string; label: string; from: string; to: string; dueDate: string; output: string; input: string; net: string; creditBroughtForward: string; payable: string; creditCarriedForward: string; paid: string; outstanding: string; closed: boolean; started: boolean; obligation: Obl };
type CitRow = { period: string; label: string; from: string; to: string; dueDate: string; profit: string; addBack: string; adjustments: string; cumTaxable: string; cumCit: string; cumPaidBefore: string; suggested: string; paid: string; outstanding: string; closed: boolean; started: boolean; obligation: Obl };
type Adj = { id: string; kind: 'ADD_BACK' | 'DEDUCT'; amount: string; reason: string; ref: string | null; createdBy: string; createdAt: string; voidedAt: string | null; voidedBy: string | null; voidReason: string | null };
type FundAlert = { id: string; kind: string; period: string; dueDate: string; amount: string; cashAvailable: string; projectedCash: string | null; shortfall: string; severity: 'INFO' | 'HIGH'; createdAt: string; ackAt: string | null; ackBy: string | null };
type View = {
  entities: { entityKey: string; name: string; taxCode: string | null }[];
  alertDays: number; entityKey: string; name: string; taxCode: string | null; fiscalYear: number; from: string; to: string; asOf: string;
  profile: { vatPeriod: 'MONTHLY' | 'QUARTERLY'; fiscalYearEndMonth: number; citRateBp: number | null };
  rate: { bp: number; source: 'OVERRIDE' | 'PRIOR_REVENUE' | 'DEFAULT'; priorRevenue: string | null };
  vat: VatRow[]; vatOpeningCredit: string;
  cit: { quarters: CitRow[]; ytd: { profit: string; addBack: string; adjustments: string; taxable: string; cit: string; paid: string }; annual: { annualTaxable: string; annualCit: string; minProvisional: string; shortfall: string; monthsElapsed: number } | null; nonDeductible: { invoices: { count: number; amount: string }; localPurchases: { count: number; amount: string } } };
  adjustments: Adj[]; alerts: FundAlert[];
};

const RATE_SOURCE: Record<string, string> = { OVERRIDE: 'kế toán đặt trên hồ sơ kê khai', PRIOR_REVENUE: 'theo tổng doanh thu năm trước', DEFAULT: 'chưa có số năm trước, tạm dùng mức phổ thông' };

function State({ r }: { r: { closed: boolean; started: boolean; outstanding: string; obligation: Obl } }) {
  if (r.obligation?.status === 'COMPLETED') return <Badge variant="success">Đã nộp</Badge>;
  if (r.obligation?.status === 'NOT_APPLICABLE') return <Badge variant="secondary">Không phát sinh</Badge>;
  if (!r.started) return <Badge variant="outline">Chưa đến kỳ</Badge>;
  if (!r.closed) return <Badge variant="info">Đang chạy (tạm tính)</Badge>;
  return r.outstanding === '0' ? <Badge variant="secondary">Không phải nộp thêm</Badge> : <Badge variant="warning">Chờ nộp</Badge>;
}
const Cell = ({ v, strong }: { v: string; strong?: boolean }) => <td className={cn('px-2 py-1.5 text-right tabular-nums', strong && 'font-semibold', v.startsWith('-') && 'text-destructive')}>{money(v)}</td>;

/**
 * Phase 152: dự phòng thuế theo pháp nhân. GTGT phải nộp từng kỳ (có chuyển số còn được khấu trừ), TNDN tạm tính luỹ kế từ đầu năm tài chính
 * cộng chi phí không được trừ; số phải nộp các kỳ chưa nộp được giữ tiền trong dự báo dòng tiền 13 tuần và nhắc trước hạn.
 */
export default async function TaxProvisionPage(props0: { searchParams: Promise<{ entity?: string; year?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  if (!props.some((p) => hasPermAt(me, 'TAX.PROVISION', p.id))) return <EmptyState title="Cần quyền dự phòng thuế (kế toán, quản lý)" />;
  const qs = new URLSearchParams({ ...(searchParams.entity ? { entityKey: searchParams.entity } : {}), ...(searchParams.year && /^\d{4}$/.test(searchParams.year) ? { year: searchParams.year } : {}) }).toString();
  let v: View;
  try {
    v = await api<View>(`/finance/tax-provision${qs ? `?${qs}` : ''}`);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được dự phòng thuế.'}</Alert>;
  }
  const isManager = me.roles.some((r) => r.role === 'MANAGER' || r.role === 'ADMIN');
  const openAlerts = v.alerts.filter((a) => !a.ackAt);
  const base = (y: number, ek = v.entityKey) => `/accounting/tax-provision?entity=${encodeURIComponent(ek)}&year=${y}`;
  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader
        title="Dự phòng thuế"
        description={`Năm tài chính ${v.fiscalYear} (${fmtDate(v.from)} – ${fmtDate(v.to)}), số liệu đến ${fmtDate(v.asOf)} theo sổ cái. Kỳ chưa nộp được giữ tiền trong dự báo dòng tiền 13 tuần đúng hạn nộp; máy nhắc chuẩn bị tiền ${v.alertDays} ngày trước hạn.`}
        actions={isManager ? <RunFunding /> : undefined}
      />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {v.entities.length > 1 && v.entities.map((e) => (
          <Link key={e.entityKey} href={base(v.fiscalYear, e.entityKey)} className={cn('rounded-full border px-3 py-1', e.entityKey === v.entityKey ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')}>{e.name}</Link>
        ))}
        <span className="ml-auto flex flex-wrap items-center">
          <Link className={ui.link} href={base(v.fiscalYear - 1)}>Năm {v.fiscalYear - 1}</Link>
          <Link className={ui.link} href={base(v.fiscalYear + 1)}>Năm {v.fiscalYear + 1}</Link>
          <Link className={ui.link} href="/accounting/statutory-calendar">Lịch nghĩa vụ</Link>
          <Link className={ui.link} href="/accounting/cash-forecast">Dòng tiền 13 tuần</Link>
        </span>
      </div>

      {openAlerts.length > 0 && (
        <div className="space-y-2">
          {openAlerts.map((a) => (
            <Alert key={a.id} variant={a.severity === 'HIGH' ? 'destructive' : 'warning'}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {STATUTORY_LABEL[a.kind as keyof typeof STATUTORY_LABEL] ?? a.kind} kỳ {a.period}: cần <b>{money(a.amount)} ₫</b> trước {fmtDate(a.dueDate)}. Tiền hiện có {money(a.cashAvailable)} ₫
                  {a.shortfall !== '0' ? <>, thiếu <b>{money(a.shortfall)} ₫</b> nếu nộp hết các kỳ đến hạn này.</> : '.'}
                </span>
                <AckFunding id={a.id} />
              </div>
            </Alert>
          ))}
        </div>
      )}

      <section className="space-y-2">
        <h2 className="font-semibold">Thuế GTGT phải nộp theo kỳ ({v.profile.vatPeriod === 'MONTHLY' ? 'khai tháng' : 'khai quý'})</h2>
        <p className="text-xs text-muted-foreground">Đầu ra = phát sinh Có 3331x (trừ điều chỉnh giảm); đầu vào = Nợ 133x, đã loại phần thuế hoá đơn trả tiền mặt từ ngưỡng không được khấu trừ. Số còn được khấu trừ chuyển sang kỳ sau (đầu năm chuyển sang {money(v.vatOpeningCredit)} ₫). Đã nộp = chứng từ nộp tiền Nợ 3331x trước hạn của kỳ.</p>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr><th className="px-2 py-2 text-left">Kỳ</th><th className="px-2 py-2 text-left">Hạn nộp</th><th className="px-2 py-2 text-right">Đầu ra</th><th className="px-2 py-2 text-right">Đầu vào</th><th className="px-2 py-2 text-right">Kỳ trước chuyển sang</th><th className="px-2 py-2 text-right">Phải nộp</th><th className="px-2 py-2 text-right">Đã nộp</th><th className="px-2 py-2 text-right">Còn phải nộp</th><th className="px-2 py-2 text-left">Tình trạng</th></tr>
            </thead>
            <tbody className="divide-y">
              {v.vat.map((r) => (
                <tr key={r.period} className={cn(!r.started && 'text-muted-foreground')}>
                  <td className="px-2 py-1.5">{r.label}</td>
                  <td className="whitespace-nowrap px-2 py-1.5">{fmtDate(r.dueDate)}</td>
                  <Cell v={r.output} /><Cell v={r.input} /><Cell v={r.creditBroughtForward} /><Cell v={r.payable} /><Cell v={r.paid} /><Cell v={r.outstanding} strong />
                  <td className="px-2 py-1.5"><State r={r} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Thuế TNDN tạm tính luỹ kế</h2>
        <p className="text-xs text-muted-foreground">
          Thuế suất {v.rate.bp / 100}% ({RATE_SOURCE[v.rate.source]}{v.rate.priorRevenue !== null && `: ${money(v.rate.priorRevenue)} ₫`}; Luật 67/2025/QH15: 15% nếu doanh thu năm trước đến 3 tỷ, 17% đến 50 tỷ, còn lại 20%).
          Thu nhập tính thuế = lợi nhuận kế toán (đầu 5–8, trừ 821) + chi phí không được trừ ± điều chỉnh. Hạn tạm nộp ngày 30 tháng đầu quý sau; 4 quý tạm nộp không thấp hơn 80% số quyết toán.
        </p>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr><th className="px-2 py-2 text-left">Quý</th><th className="px-2 py-2 text-left">Hạn nộp</th><th className="px-2 py-2 text-right">Lợi nhuận trong quý</th><th className="px-2 py-2 text-right">Không được trừ</th><th className="px-2 py-2 text-right">Điều chỉnh</th><th className="px-2 py-2 text-right">Thu nhập luỹ kế</th><th className="px-2 py-2 text-right">Thuế luỹ kế</th><th className="px-2 py-2 text-right">Nộp quý trước</th><th className="px-2 py-2 text-right">Đã nộp quý này</th><th className="px-2 py-2 text-right">Còn phải nộp</th><th className="px-2 py-2 text-left">Tình trạng</th></tr>
            </thead>
            <tbody className="divide-y">
              {v.cit.quarters.map((r) => (
                <tr key={r.period} className={cn(!r.started && 'text-muted-foreground')}>
                  <td className="px-2 py-1.5">{r.label}</td>
                  <td className="whitespace-nowrap px-2 py-1.5">{fmtDate(r.dueDate)}</td>
                  <Cell v={r.profit} /><Cell v={r.addBack} /><Cell v={r.adjustments} /><Cell v={r.cumTaxable} /><Cell v={r.cumCit} /><Cell v={r.cumPaidBefore} /><Cell v={r.paid} /><Cell v={r.outstanding} strong />
                  <td className="px-2 py-1.5"><State r={r} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border p-3 text-sm"><div className="text-xs text-muted-foreground">Thuế TNDN luỹ kế đến nay</div><div className="text-lg font-semibold tabular-nums">{money(v.cit.ytd.cit)} ₫</div><div className="text-xs">đã tạm nộp {money(v.cit.ytd.paid)} ₫</div></div>
          {v.cit.annual && (
            <div className={cn('rounded-lg border p-3 text-sm', v.cit.annual.shortfall !== '0' && 'border-warning')}>
              <div className="text-xs text-muted-foreground">Ước cả năm (ngoại suy {v.cit.annual.monthsElapsed} tháng)</div>
              <div className="text-lg font-semibold tabular-nums">{money(v.cit.annual.annualCit)} ₫</div>
              <div className="text-xs">80% tối thiểu {money(v.cit.annual.minProvisional)} ₫{v.cit.annual.shortfall !== '0' ? `, còn thiếu ${money(v.cit.annual.shortfall)} ₫` : ', đã đủ'}</div>
            </div>
          )}
          <div className="rounded-lg border p-3 text-sm">
            <div className="text-xs text-muted-foreground">Chi phí không được trừ tự cộng</div>
            <div className="text-xs">{v.cit.nonDeductible.invoices.count} hoá đơn trả tiền mặt từ ngưỡng: {money(v.cit.nonDeductible.invoices.amount)} ₫</div>
            <div className="text-xs">{v.cit.nonDeductible.localPurchases.count} bảng kê thu mua không được trừ: {money(v.cit.nonDeductible.localPurchases.amount)} ₫</div>
            <Link className={`${ui.link} -ml-2`} href={`/accounting/tax-audit`}>Xem chi tiết ở gói đối chiếu thuế</Link>
          </div>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-[1fr_24rem]">
        <div className="space-y-2">
          <h2 className="font-semibold">Khoản điều chỉnh năm {v.fiscalYear}</h2>
          {v.adjustments.length === 0 ? <p className={ui.empty}>Chưa có khoản điều chỉnh nào.</p> : (
            <ul className="divide-y rounded-lg border text-sm">
              {v.adjustments.map((a) => (
                <li key={a.id} className={cn('flex flex-wrap items-baseline justify-between gap-2 px-3 py-2', a.voidedAt && 'text-muted-foreground line-through')}>
                  <span>{a.kind === 'ADD_BACK' ? 'Cộng' : 'Trừ'} <b className="tabular-nums">{money(a.amount)} ₫</b> · {a.reason}{a.ref && ` · ${a.ref}`}</span>
                  <span className="text-xs no-underline">{a.createdBy} · {fmtDateTime(a.createdAt)}{a.voidedAt ? ` · huỷ bởi ${a.voidedBy}: ${a.voidReason}` : <> · <VoidAdjustment id={a.id} label={`${a.kind === 'ADD_BACK' ? 'Cộng' : 'Trừ'} ${money(a.amount)} ₫`} /></>}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <AdjustmentForm entityKey={v.entityKey} fiscalYear={v.fiscalYear} />
      </section>

      {v.alerts.some((a) => a.ackAt) && (
        <section className="space-y-1 text-sm">
          <h2 className="font-semibold">Nhắc giữ tiền đã xử lý</h2>
          <ul className="text-xs text-muted-foreground">
            {v.alerts.filter((a) => a.ackAt).map((a) => <li key={a.id}>{STATUTORY_LABEL[a.kind as keyof typeof STATUTORY_LABEL] ?? a.kind} kỳ {a.period}: {money(a.amount)} ₫, hạn {fmtDate(a.dueDate)} · {a.ackBy} · {fmtDateTime(a.ackAt!)}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
