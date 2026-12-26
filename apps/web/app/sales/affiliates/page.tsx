import { MonthInput } from '@/components/pms/month-input';
import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import Link from 'next/link';
import { fmtDate } from '@lc/shared';
import { vnd, type Me, type Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { ExportButtons } from '@/components/pms/export-buttons';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { EditAffiliate, EvaluateButton, NewAffiliate, PayoutPanel, VoidButton } from './client';

type Aff = {
  id: string; code: string; name: string; kind: string; kindLabel: string; propertyId: string | null; commissionBp: number; taxCode: string | null; hasTaxCode: boolean; isResident: boolean; isEmployee: boolean; contact: string | null; isActive: boolean;
  pending: { count: number; estimate: string }; eligible: { count: number; amount: string }; paid: { count: number; amount: string };
};
type Comm = {
  id: string; status: 'PENDING_ACCRUAL' | 'ELIGIBLE_FOR_PAYOUT' | 'PAID' | 'VOID'; statusLabel: string; affiliate: { code: string; name: string }; bp: number; estimate: string; base: string | null; amount: string | null;
  voidReason: string | null; paidRef: string | null; paidOn: string | null; gate: string | null; reservation: { id: string; code: string; status: string; checkIn: string; checkOut: string } | null;
};
type Withholding = {
  month: string;
  rows: { id: string; propertyId: string; paidOn: string; payeeName: string; taxCode: string | null; resident: boolean; gross: string; rateBp: number; withheld: string; reasonLabel: string; splitWarning: boolean; paidRef: string }[];
  totals: { payees: number; gross: string; withheld: string; grossWithheld: string; nonResidentWithheld: string };
};

const ROLE_AT = (me: Me, pid: string, roles: string[]) => me.roles.some((r) => (r.propertyId === null || r.propertyId === pid) && (roles.includes(r.role) || r.role === 'ADMIN'));
const VARIANT = { PENDING_ACCRUAL: 'secondary', ELIGIBLE_FOR_PAYOUT: 'info', PAID: 'success', VOID: 'outline' } as const;
const vnMonth = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
const bpText = (bp: number) => String(bp / 100).replace('.', ',');

/**
 * Phase 134: cộng tác viên giới thiệu khách (cá nhân, tổ chức). Đặt phòng ghi mã giới thiệu → hoa hồng chờ;
 * khách trả phòng, thu đủ → đủ điều kiện, ghi sổ; khi chi, cá nhân cư trú nhận từ ngưỡng trở lên bị khấu trừ 10% thuế TNCN.
 */
export default async function AffiliatesPage(
  props0: { searchParams: Promise<{ property?: string; month?: string; status?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => ROLE_AT(me, p.id, ['SALES', 'MANAGER', 'ACCOUNTANT']) && (hasPermAt(me, 'SM.AFFILIATE', p.id) || hasPermAt(me, 'SM.COMMISSION', p.id)));
  if (!mine.length) return <EmptyState title="Cần quyền kinh doanh (cộng tác viên) hoặc kế toán (hoa hồng)" />;
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0].id;
  const month = /^\d{4}-\d{2}$/.test(searchParams.month ?? '') ? searchParams.month! : vnMonth();
  const canManage = hasPermAt(me, 'SM.AFFILIATE', pid) && ROLE_AT(me, pid, ['SALES', 'MANAGER']);
  const canPay = hasPermAt(me, 'SM.COMMISSION', pid) && ROLE_AT(me, pid, ['ACCOUNTANT', 'MANAGER']);
  const status = ['PENDING_ACCRUAL', 'ELIGIBLE_FOR_PAYOUT', 'PAID', 'VOID'].includes(searchParams.status ?? '') ? searchParams.status! : '';
  let affs: Aff[] = [];
  let comms: Comm[] = [];
  let wh: Withholding | null = null;
  try {
    [affs, comms, wh] = await Promise.all([
      api<Aff[]>(`/affiliates?propertyId=${pid}`),
      api<Comm[]>(`/properties/${pid}/affiliate-commissions${status ? `?status=${status}` : ''}`),
      canPay ? api<Withholding>(`/pit-withholdings?month=${month}&propertyId=${pid}`) : Promise.resolve(null),
    ]);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được cộng tác viên.'}</Alert>;
  }
  const payable = affs
    .map((a) => ({ a, rows: comms.filter((c) => c.status === 'ELIGIBLE_FOR_PAYOUT' && c.affiliate.code === a.code && c.reservation && c.amount && c.amount !== '0') }))
    .filter((x) => x.rows.length > 0);
  const name = (id: string | null) => (id ? props.find((p) => p.id === id)?.name ?? id : 'Cả chuỗi');

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title="Cộng tác viên"
        description="Ghi mã giới thiệu trên đặt phòng (đặt trực tiếp, không qua đại lý). Hoa hồng tính trên tiền phòng net khi khách đã trả phòng và thanh toán đủ; đặt phòng huỷ hoặc không đến thì huỷ hoa hồng."
        actions={canPay ? <EvaluateButton propertyId={pid} /> : undefined}
      />
      {mine.length > 1 && (
        <FilterForm className="flex items-center gap-2 text-sm">
          <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className={cn(ui.input, 'w-56')}>{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        </FilterForm>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Cộng tác viên</h2>
          {canManage && <NewAffiliate properties={mine.map((p) => ({ id: p.id, name: p.name }))} defaultProperty={pid} />}
        </div>
        {affs.length === 0 ? <p className={ui.empty}>Chưa có cộng tác viên nào dùng được ở cơ sở này.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Mã, tên</th><th>Dùng ở</th><th className="text-right">Hoa hồng</th><th className="pl-4">Thuế</th><th className="text-right">Đang chờ</th><th className="text-right">Đủ điều kiện</th><th className="text-right">Đã chi</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {affs.map((a) => (
                  <tr key={a.id} className={cn('border-t border-border align-top', !a.isActive && 'text-muted-foreground')}>
                    <td className="py-1.5"><span className="font-medium">{a.code}</span> {a.name}<span className="block text-xs text-muted-foreground">{a.kindLabel}{a.contact ? ` · ${a.contact}` : ''}{!a.isActive ? ' · ngừng hợp tác' : ''}</span></td>
                    <td className="text-xs">{name(a.propertyId)}</td>
                    <td className="text-right tabular-nums">{bpText(a.commissionBp)}%</td>
                    <td className="pl-4 text-xs">
                      {a.isEmployee ? <Badge variant="warning">Nhân viên: chi qua lương</Badge> : a.kind === 'ORGANIZATION' ? 'Tổ chức: không khấu trừ' : a.hasTaxCode ? `MST ${a.taxCode}` : <Badge variant="destructive">Thiếu mã số thuế</Badge>}
                      {a.kind === 'INDIVIDUAL' && !a.isResident && <span className="block">Không cư trú: 20%</span>}
                    </td>
                    <td className="text-right tabular-nums">{a.pending.count ? `${a.pending.count} · ~${vnd(a.pending.estimate)}` : ''}</td>
                    <td className="text-right tabular-nums">{a.eligible.count ? `${a.eligible.count} · ${vnd(a.eligible.amount)}` : ''}</td>
                    <td className="text-right tabular-nums">{a.paid.count ? `${a.paid.count} · ${vnd(a.paid.amount)}` : ''}</td>
                    <td>{canManage && <EditAffiliate a={a} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Hoa hồng theo đặt phòng</h2>
          <nav className="flex gap-1 text-sm" aria-label="Lọc trạng thái">
            {[['', 'Tất cả'], ['PENDING_ACCRUAL', 'Đang chờ'], ['ELIGIBLE_FOR_PAYOUT', 'Đủ điều kiện'], ['PAID', 'Đã chi'], ['VOID', 'Đã huỷ']].map(([k, label]) => (
              <Link key={k} href={`/sales/affiliates?property=${pid}${k ? `&status=${k}` : ''}`} className={cn('rounded-md px-2.5 py-1', status === k ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}>{label}</Link>
            ))}
          </nav>
        </div>
        {comms.length === 0 ? <p className={ui.empty}>Chưa có hoa hồng nào.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Đặt phòng</th><th>Cộng tác viên</th><th className="text-right">Ước tính</th><th className="text-right">Tiền phòng net</th><th className="text-right">Hoa hồng</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {comms.map((c) => (
                  <tr key={c.id} className="border-t border-border align-top">
                    <td className="py-1.5">{c.reservation ? <Link className="underline underline-offset-4" href={`/reservations/${c.reservation.id}`}>{c.reservation.code}</Link> : ''}{c.reservation && <span className="block text-xs text-muted-foreground">{fmtDate(c.reservation.checkIn)} – {fmtDate(c.reservation.checkOut)}</span>}</td>
                    <td>{c.affiliate.code}<span className="block text-xs text-muted-foreground">{bpText(c.bp)}%</span></td>
                    <td className="text-right tabular-nums">{vnd(c.estimate)}</td>
                    <td className="text-right tabular-nums">{c.base ? vnd(c.base) : ''}</td>
                    <td className="text-right font-medium tabular-nums">{c.amount ? vnd(c.amount) : ''}</td>
                    <td>
                      <Badge variant={VARIANT[c.status]}>{c.statusLabel}</Badge>
                      {c.gate && <span className="block text-xs text-muted-foreground">{c.gate}</span>}
                      {c.voidReason && <span className="block text-xs text-muted-foreground">{c.voidReason}</span>}
                      {c.paidRef && <span className="block text-xs text-muted-foreground">{c.paidRef}{c.paidOn ? `, ${fmtDate(c.paidOn)}` : ''}</span>}
                    </td>
                    <td>{canPay && (c.status === 'PENDING_ACCRUAL' || c.status === 'ELIGIBLE_FOR_PAYOUT') && <VoidButton id={c.id} subject={`Hoa hồng ${c.affiliate.code}, đặt phòng ${c.reservation?.code ?? ''}`} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {canPay && payable.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Chi hoa hồng</h2>
          {payable.map(({ a, rows }) => (
            a.isEmployee ? <Alert key={a.id} variant="warning">{a.code} {a.name} là nhân viên có hợp đồng lao động: hoa hồng chi qua bảng lương, không chi ở đây.</Alert>
              : <PayoutPanel key={a.id} propertyId={pid} affiliate={{ id: a.id, code: a.code, name: a.name }} rows={rows.map((c) => ({ id: c.id, code: c.reservation!.code, checkOut: c.reservation!.checkOut, amount: c.amount! }))} />
          ))}
        </section>
      )}

      {wh && (
        <section className="space-y-2">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="font-semibold">Sổ khấu trừ thuế TNCN tháng {month.slice(5)}/{month.slice(0, 4)}</h2>
            <div className="flex flex-wrap items-center gap-2">
              <FilterForm className="flex items-center gap-2 text-sm">
                <input type="hidden" name="property" value={pid} />
                <MonthInput name="month" required defaultValue={month} aria-label="Tháng" />
              </FilterForm>
              <ExportButtons href={`/sales/affiliates/export?month=${month}&property=${pid}`} csv csvLabel="CSV lập tờ khai 05/KK-TNCN" />
            </div>
          </div>
          {wh.rows.length === 0 ? <p className="text-sm text-muted-foreground">Tháng này chưa chi hoa hồng nào.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Ngày chi</th><th>Người nhận</th><th>Mã số thuế</th><th className="text-right">Thu nhập trả</th><th>Căn cứ</th><th className="text-right">Đã khấu trừ</th><th>Chứng từ</th></tr></thead>
              <tbody>
                {wh.rows.map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="py-1.5 tabular-nums">{fmtDate(r.paidOn)}</td>
                    <td>{r.payeeName}{!r.resident && <span className="block text-xs text-muted-foreground">Không cư trú</span>}</td>
                    <td className="text-xs">{r.taxCode ?? ''}</td>
                    <td className="text-right tabular-nums">{vnd(r.gross)}</td>
                    <td className="text-xs">{r.reasonLabel}{r.rateBp ? ` ${bpText(r.rateBp)}%` : ''}{r.splitWarning && <Badge variant="warning" className="ml-1">Nghi chia nhỏ</Badge>}</td>
                    <td className="text-right tabular-nums">{vnd(r.withheld)}</td>
                    <td className="text-xs">{r.paidRef}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-border font-medium"><td className="py-1.5" colSpan={3}>Cộng {wh.totals.payees} người</td><td className="text-right tabular-nums">{vnd(wh.totals.gross)}</td><td /><td className="text-right tabular-nums">{vnd(wh.totals.withheld)}</td><td /></tr>
              </tbody>
            </table></div>
          )}
          <p className="text-xs text-muted-foreground">Ngưỡng khấu trừ 10% với cá nhân cư trú không ký hợp đồng lao động: từ 5 triệu đồng mỗi lần chi, áp dụng từ 01/07/2026 theo Nghị định 253/2026/NĐ-CP (trước đó 2 triệu). Không cư trú: 20% mọi khoản. Thuế đã khấu trừ ghi Có 3335, kê khai theo tháng hoặc quý cùng tờ khai 05/KK-TNCN.</p>
        </section>
      )}
    </div>
  );
}
