import Link from 'next/link';
import { fmtDate, fmtTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Alert } from '@/components/ui/alert';
import { cn } from '@/lib/utils';

type Row = { therapistId: string; name: string; turns: number; minutes: number; requested: number; lastTurnAt: string | null; onDuty: boolean; gender: string | null; skills: number };
type Rotation = { date: string; rosterMissing: boolean; next: string | null; spread: number; rows: Row[] };

const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const shift = (d: string, n: number) => {
  const x = new Date(d + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

/**
 * Phase 125: bảng xoay tua kỹ thuật viên trong ngày. Người đứng đầu là người nhận khách kế tiếp khi đặt lịch "tự xếp":
 * ít tua nhất, bằng tua thì ít phút hơn, bằng nữa thì ai nhận tua gần nhất sớm hơn. Khách yêu cầu đích danh không tính tua.
 */
export default async function SpaRotationPage(props0: { searchParams: Promise<{ property?: string; date?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const spas = props.filter((p) => p.kind === 'SPA' && (global || me.roles.some((r) => r.propertyId === p.id)));
  const pid = spas.find((p) => p.id === searchParams.property)?.id ?? spas[0]?.id;
  if (!pid) return <EmptyState title="Tài khoản chưa được gán spa nào" />;
  const date = searchParams.date && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date) ? searchParams.date : todayVN();
  const r = await api<Rotation>(`/properties/${pid}/spa/rotation?date=${date}`);
  const on = r.rows.filter((x) => x.onDuty);
  const off = r.rows.filter((x) => !x.onDuty);
  const href = (d: string) => `/spa/rotation?property=${pid}&date=${d}`;

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title="Xoay tua kỹ thuật viên" description="Thứ tự nhận khách khi đặt lịch tự xếp: ít tua nhất trước, bằng tua thì ít phút hơn, bằng nữa thì ai nhận tua gần nhất sớm hơn. Lịch khách yêu cầu đích danh không làm ai mất lượt." />
      {spas.length > 1 && <PropertyChips items={spas} active={pid} href={(id) => `/spa/rotation?property=${id}&date=${date}`} />}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link className="rounded-md border border-border px-3 py-1.5" href={href(shift(date, -1))}>‹</Link>
        <span className="min-w-28 text-center font-medium">{fmtDate(date)}</span>
        <Link className="rounded-md border border-border px-3 py-1.5" href={href(shift(date, 1))}>›</Link>
        <Link className={cn('rounded-md border px-3 py-1.5', date === todayVN() ? 'border-brand bg-brand text-brand-fg' : 'border-border')} href={`/spa/rotation?property=${pid}`}>Hôm nay</Link>
        <Link className="rounded-md border border-border px-3 py-1.5" href={href(date)}>Tải lại</Link>
        <span className="ml-auto text-muted-foreground">Độ lệch tua trong ca: <b className={cn(r.spread > 1 && 'text-warning')}>{r.spread}</b></span>
      </div>
      {r.rosterMissing && <Alert>Chưa có lịch phân ca spa cho ngày này nên mọi kỹ thuật viên đang làm đều tính là trong ca. Xếp ca ở Nhân sự, mục Phân ca để máy bỏ qua người nghỉ.</Alert>}
      {on.length === 0 ? <EmptyState title="Không có kỹ thuật viên nào trong ca" /> : (
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="text-left text-muted-foreground">
            <tr><th className="py-1">Thứ tự</th><th>Kỹ thuật viên</th><th className="text-right">Tua thường</th><th className="text-right">Phút</th><th className="text-right">Khách yêu cầu</th><th>Tua gần nhất</th><th>Kỹ năng</th></tr>
          </thead>
          <tbody>
            {on.map((x, i) => (
              <tr key={x.therapistId} className={cn('border-t border-border', x.therapistId === r.next && 'bg-brand/5 font-medium')}>
                <td className="py-1.5 tabular-nums">{i + 1}{x.therapistId === r.next && <span className="ml-2 rounded bg-brand px-1.5 py-0.5 text-xs text-brand-fg">Kế tiếp</span>}</td>
                <td>{x.name}{x.gender ? <span className="ml-1 text-xs text-muted-foreground">{x.gender === 'F' ? 'nữ' : 'nam'}</span> : null}</td>
                <td className="text-right tabular-nums">{x.turns}</td>
                <td className="text-right tabular-nums">{x.minutes.toLocaleString('vi-VN')}</td>
                <td className="text-right tabular-nums">{x.requested}</td>
                <td className="tabular-nums">{x.lastTurnAt ? fmtTime(x.lastTurnAt) : 'Chưa nhận'}</td>
                <td className="text-muted-foreground">{x.skills === 0 ? 'Mọi dịch vụ' : `${x.skills} dịch vụ`}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {off.length > 0 && (
        <p className="text-sm text-muted-foreground">Nghỉ hoặc không có ca: {off.map((x) => x.name).join(', ')}{off.some((x) => x.turns + x.requested > 0) ? ' (có người vẫn có lịch đã đặt trước)' : ''}.</p>
      )}
      <p className="text-sm text-muted-foreground">Sửa kỹ năng ở <Link className="underline" href={`/spa/therapists?property=${pid}`}>Kỹ thuật viên spa</Link>. Hoa hồng và tip từng người ở <Link className="underline" href={`/spa/statement?property=${pid}`}>Bảng kê hoa hồng và tip</Link>.</p>
    </div>
  );
}
