import { fmtDate } from '@lc/shared';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import type { Me } from '@/lib/api';
import { money } from '@/lib/format';
import { api, ApiError } from '@/lib/server-api';
import { ReserveInput } from './reserve-client';
import { NoAccess } from '@/components/pms/no-access';
import { propertyShort } from '@/components/pms/property';

type Row = { week: number; from: string; to: string; opening: string; inflow: string; outflow: string; closing: string; byKind: Record<string, string> };
type Breach = { week: number; from: string; closing: string; reserve: string; shortfall: string };
type Forecast = {
  asOf: string; start: string; end: string;
  perProperty: { propertyId: string; name: string; reserve: string | null; rows: Row[]; breach: Breach | null }[];
  entities: { organizationId: string | null; name: string; properties: string[]; reserve: string | null; rows: Row[]; breach: Breach | null }[];
  warnings: ({ level: 'PROPERTY' | 'ENTITY'; id: string; name: string } & Breach)[];
  items: { propertyId: string; date: string; amount: string; kind: string; label: string; overdue?: boolean }[];
};
const KIND: Record<string, string> = { AR: 'Công nợ phải thu', CLEARING: 'Thẻ, ví chờ về', STAY: 'Khách trả khi trả phòng', EVENT_DEPOSIT: 'Cọc sự kiện', AP: 'Trả nhà cung cấp', LEASE: 'Tiền thuê mặt bằng', PAYROLL: 'Lương', TAX: 'Thuế' };
const short = (v: string) => { const n = Number(v) / 1e6; return `${n.toFixed(Math.abs(n) < 10 ? 1 : 0).replace('.', ',')}tr`; };

function WeeksTable({ rows, reserve }: { rows: Row[]; reserve: string | null }) {
  const r = reserve === null ? null : BigInt(reserve);
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Dòng tiền dự kiến theo tuần">
      <table className="w-full text-xs tabular-nums">
        <thead className="text-muted-foreground"><tr><th className="py-1 text-left">Tuần</th>{rows.map((w) => <th key={w.week} className="px-1 text-right font-normal">{fmtDate(w.from).slice(0, 5)}</th>)}</tr></thead>
        <tbody>
          <tr><td className="py-1 text-muted-foreground">Thu</td>{rows.map((w) => <td key={w.week} className="px-1 text-right">{short(w.inflow)}</td>)}</tr>
          <tr><td className="py-1 text-muted-foreground">Chi</td>{rows.map((w) => <td key={w.week} className="px-1 text-right">{short(w.outflow)}</td>)}</tr>
          <tr className="font-medium"><td className="py-1">Cuối tuần</td>{rows.map((w) => <td key={w.week} className={`px-1 text-right ${r !== null && BigInt(w.closing) < r ? 'bg-destructive/15 text-destructive' : ''}`}>{short(w.closing)}</td>)}</tr>
        </tbody>
      </table>
    </div>
  );
}

/** Phase 63: dự báo dòng tiền 13 tuần theo cơ sở và pháp nhân */
export default async function CashForecastPage() {
  let f: Forecast;
  try {
    f = await api<Forecast>('/finance/cash-forecast');
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) return <NoAccess what="xem dự báo dòng tiền" who="kế toán và quản lý" code="FIN.CASHFLOW" />;
    throw e;
  }
  const me = await api<Me>('/auth/me');
  const isManager = (pid: string) => me.roles.some((r) => r.role === 'ADMIN' || (r.role === 'MANAGER' && (r.propertyId === null || r.propertyId === pid)));
  return (
    <div className="space-y-5">
      <Link href="/accounting" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Kế toán</Link>
      <PageHeader title="Dòng tiền 13 tuần" description={`Từ ${fmtDate(f.start)} đến ${fmtDate(f.end)}. Đầu kỳ = tiền mặt + tiền gửi trên sổ. Thu: công nợ đến hạn, khách đang / sắp ở trả khi trả phòng, cọc sự kiện. Chi: hoá đơn nhà cung cấp đến hạn, tiền thuê, lương (ước theo tháng gần nhất), thuế (GTGT và TNDN tạm nộp giữ tiền theo từng kỳ chưa nộp, đúng hạn nộp của kỳ). Khoản quá hạn dồn vào tuần đầu. Đơn vị: triệu đồng.`} />
      {f.warnings.length > 0 ? (
        <Alert variant="destructive">
          <p className="font-medium">Cảnh báo thanh khoản</p>
          <ul className="list-disc pl-5 text-sm">{f.warnings.map((w) => <li key={w.level + w.id}>{w.name}: tuần {fmtDate(w.from)} còn {money(w.closing)}, dưới mức tối thiểu {money(w.reserve)} (thiếu {money(w.shortfall)})</li>)}</ul>
        </Alert>
      ) : <p className="text-sm text-muted-foreground">Không tuần nào xuống dưới mức tối thiểu đã đặt.</p>}
      <section className="space-y-3">
        <h2 className="font-medium">Theo pháp nhân</h2>
        {f.entities.map((e) => (
          <div key={e.organizationId ?? 'MAIN'} className="space-y-1 rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-baseline gap-2 text-sm"><span className="font-medium">{e.name}</span><span className="text-xs text-muted-foreground">{e.properties.map((id) => propertyShort(id)).join(', ')} · tối thiểu {e.reserve ? money(e.reserve) : 'chưa đặt'}</span></div>
            <WeeksTable rows={e.rows} reserve={e.reserve} />
          </div>
        ))}
      </section>
      <section className="space-y-3">
        <h2 className="font-medium">Theo cơ sở</h2>
        {f.perProperty.map((p) => (
          <div key={p.propertyId} className="space-y-1 rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{p.name}</span>
              <span className="text-xs text-muted-foreground">đầu kỳ {money(p.rows[0]?.opening ?? '0')}</span>
              <span className="ml-auto text-xs">Tối thiểu: {isManager(p.propertyId) ? <ReserveInput pid={p.propertyId} value={p.reserve} /> : p.reserve ? money(p.reserve) : 'chưa đặt'}</span>
            </div>
            <WeeksTable rows={p.rows} reserve={p.reserve} />
          </div>
        ))}
      </section>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Chi tiết {f.items.length} khoản dự kiến</summary>
        <div className="mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label="Chi tiết khoản dự kiến">
        <table className="w-full min-w-[32rem] text-xs">
          <tbody>{f.items.map((i, n) => <tr key={n} className="border-t border-border"><td className="py-1 tabular-nums">{fmtDate(i.date)}{i.overdue && <span className="text-destructive"> quá hạn</span>}</td><td className="whitespace-nowrap">{propertyShort(i.propertyId)}</td><td>{KIND[i.kind] ?? i.kind}</td><td>{i.label}</td><td className={`text-right tabular-nums ${i.amount.startsWith('-') ? 'text-destructive' : ''}`}>{money(i.amount)}</td></tr>)}</tbody>
        </table>
        </div>
      </details>
    </div>
  );
}
