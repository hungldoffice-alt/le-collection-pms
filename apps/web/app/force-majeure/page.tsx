import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDate, fmtDateTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { MergedTabs } from '@/components/pms/merged-tabs';
import { hasPermAt } from '@/lib/perm';
import { DeclareForm, EndButton, FmActions } from './fm-client';
import { FM_KIND } from './kinds';

type Ev = { id: string; kind: string; title: string; startDate: string; endDate: string; status: 'ACTIVE' | 'ENDED'; distressRate: string | null; creditDays: number; reason: string; declaredBy: string; endedBy: string | null; totals: { action: string; label: string; count: number; amount: string }[] };
type Act = { id: string; at: string; event: string; actionLabel: string; reservation: string; amount: string; reason: string; actor: string };
const vnd = (s: string) => Number(s).toLocaleString('vi-VN');

/** Phase 65: sự kiện bất khả kháng (bão, huỷ chuyến bay / tàu) và thao tác miễn giảm gắn với sự kiện */
export default async function ForceMajeurePage(props0: { searchParams: Promise<{ p?: string; property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'FO.FM.ACTION', p.id) || hasPermAt(me, 'FO.FM.DECLARE', p.id) || hasPermAt(me, 'GL.JV', p.id));
  if (!mine.length) return <EmptyState title="Chỉ lễ tân, quản lý, kế toán dùng được trang này" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const [events, active, acts] = await Promise.all([
    api<Ev[]>(`/properties/${pid}/force-majeure`),
    api<Ev[]>(`/properties/${pid}/force-majeure/active`),
    api<Act[]>(`/properties/${pid}/force-majeure/report?from=${today.slice(0, 4)}-01-01&to=${today}`),
  ]);
  const declarer = mine.filter((p) => hasPermAt(me, 'FO.FM.DECLARE', p.id));
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Sự cố, bất khả kháng" description="Khi có bão, chuyến bay hoặc tàu bị huỷ, quản lý khai báo sự kiện theo ngày. Trong thời gian đó lễ tân được miễn phí huỷ / không đến, giữ cọc làm tín dụng cho lần đặt sau và gia hạn cho khách kẹt lại với giá hỗ trợ. Mọi thao tác ghi riêng để báo cáo không lẫn với giảm giá thường." />
      <MergedTabs me={me} group="disruption" active="/force-majeure" />
      <FilterForm className="flex items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
      </FilterForm>
      {active.length > 0 && hasPermAt(me, 'FO.FM.ACTION', pid) ? (
        <section className="space-y-2">
          <h2 className="font-medium">Thao tác theo sự kiện đang hiệu lực</h2>
          <FmActions pid={pid} events={active.map((e) => ({ id: e.id, title: `${e.title} (${fmtDate(e.startDate)}–${fmtDate(e.endDate)})`, distressRate: e.distressRate }))} />
        </section>
      ) : <p className="text-sm text-muted-foreground">Không có sự kiện bất khả kháng đang hiệu lực ở cơ sở này.</p>}
      <section className="space-y-2">
        <h2 className="font-medium">Sự kiện</h2>
        {events.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có sự kiện nào.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th className="py-1">Sự kiện</th><th>Loại</th><th>Thời gian</th><th>Giá hỗ trợ</th><th>Đã miễn / giữ / hỗ trợ</th><th>Khai báo</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id} className="border-t border-border align-top">
                    <td className="py-1">{e.title}<span className="block text-xs text-muted-foreground">{e.reason}</span></td>
                    <td>{FM_KIND[e.kind] ?? e.kind}</td>
                    <td>{fmtDate(e.startDate)}–{fmtDate(e.endDate)}{e.status === 'ENDED' && <span className="block text-xs text-muted-foreground">Đã kết thúc ({e.endedBy})</span>}</td>
                    <td className="tabular-nums">{e.distressRate ? `${vnd(e.distressRate)} ₫` : 'Không trần'}</td>
                    <td className="text-xs">{e.totals.map((t) => <span key={t.action} className="block">{t.label}: {t.count} lần, {vnd(t.amount)} ₫</span>)}</td>
                    <td className="text-xs">{e.declaredBy}</td>
                    <td>{e.status === 'ACTIVE' && hasPermAt(me, 'FO.FM.DECLARE', pid) && <EndButton pid={pid} id={e.id} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Thao tác trong năm</h2>
        {acts.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có thao tác nào.</p> : (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Lúc</th><th>Sự kiện</th><th>Thao tác</th><th>Đặt phòng</th><th className="text-right">Số tiền</th><th>Lý do</th><th>Người làm</th></tr></thead>
            <tbody>
              {acts.map((a) => (
                <tr key={a.id} className="border-t border-border align-top">
                  <td className="py-1">{fmtDateTime(a.at)}</td><td>{a.event}</td><td>{a.actionLabel}</td><td>{a.reservation}</td><td className="text-right tabular-nums">{vnd(a.amount)}</td><td>{a.reason}</td><td>{a.actor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {declarer.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Khai báo sự kiện mới</h2>
          <DeclareForm props={declarer.map((p) => ({ id: p.id, name: p.name }))} />
        </section>
      )}
    </div>
  );
}
