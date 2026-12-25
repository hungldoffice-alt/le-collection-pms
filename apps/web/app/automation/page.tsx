import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDateTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import { hasPermAt } from '@/lib/perm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { RuleActions, RuleBuilder } from './builder-client';
import type { AutomationList } from './types';

/**
 * Phase 124: quy tắc tự động của cơ sở. Chỉ hành động duyệt sẵn (gắn nhãn khách, báo bộ phận, yêu cầu đồ chào mừng không tính tiền,
 * đánh dấu dọn phòng trước); không có hành động nào đụng tới tiền, giá phòng, giảm giá hay ngưỡng duyệt. Có nhật ký từng lần chạy.
 */
export default async function AutomationPage(props0: { searchParams: Promise<{ property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'SYS.AUTOMATION', p.id));
  if (!mine.length) return <EmptyState title="Chỉ quản lý dùng được trang này" />;
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0].id;
  const data = await api<AutomationList>(`/properties/${pid}/automation-rules`);
  const active = data.rules.filter((r) => r.isActive);
  const history = data.rules.filter((r) => !r.isActive);
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Quy tắc tự động" description="Khi có đặt phòng mới, khách nhận / trả phòng, buồng phòng đổi trạng thái hay thu tiền, nếu đúng điều kiện thì tự làm việc đã duyệt sẵn: gắn nhãn khách, báo bộ phận, yêu cầu đồ chào mừng, dọn phòng trước. Không có hành động về tiền hay giá." />
      {mine.length > 1 && (
        <FilterForm className="flex items-center gap-2 text-sm">
          <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className={cn(ui.input, 'w-56')}>{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        </FilterForm>
      )}
      {!data.enabled && <Alert variant="destructive" title="Đang tắt toàn hệ thống">Máy chủ đặt AUTOMATION_ENABLED=off: quy tắc không chạy cho tới khi bật lại.</Alert>}
      <section className="space-y-2">
        <h2 className="font-medium">Đang dùng ({active.length})</h2>
        {active.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có quy tắc nào. Dựng quy tắc đầu tiên ở dưới.</p> : (
          <ul className="space-y-2">
            {active.map((r) => (
              <li key={r.id} className="space-y-1 rounded-xl border bg-card p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">{r.code} v{r.version} · {r.name}</span>
                  <span className="text-xs text-muted-foreground">Hôm nay chạy {r.runsToday}/{r.maxRunsPerDay} · {r.createdBy}, {fmtDateTime(r.createdAt)}</span>
                </div>
                <p className="text-sm text-muted-foreground">{r.description}</p>
                <RuleActions pid={pid} rule={r} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <RuleBuilder key={pid} pid={pid} />
      <section className="space-y-2">
        <h2 className="font-medium">Lần chạy gần đây</h2>
        {data.runs.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có lần chạy nào.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th className="py-1">Lúc</th><th>Quy tắc</th><th>Kết quả</th></tr></thead>
              <tbody>
                {data.runs.map((x) => (
                  <tr key={x.id} className="border-t border-border align-top">
                    <td className="py-1 text-xs tabular-nums">{fmtDateTime(x.at)}</td>
                    <td className="text-xs">{x.rule} · {x.ruleName}</td>
                    <td className="text-xs">{x.results.map((r, i) => <span key={i} className={cn('block', !r.ok && 'text-destructive')}>{r.detail}</span>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {history.length > 0 && (
        <details className="rounded-xl border bg-card p-4">
          <summary className="cursor-pointer font-medium">Phiên bản cũ, đã ngừng ({history.length})</summary>
          <ul className="mt-2 space-y-1 text-sm">
            {history.map((r) => <li key={r.id}><span className="font-medium">{r.code} v{r.version}</span> · {r.name} · ngừng bởi {r.deactivatedBy ?? '?'} {r.deactivatedAt ? fmtDateTime(r.deactivatedAt) : ''}<span className="block text-xs text-muted-foreground">{r.description}</span></li>)}
          </ul>
        </details>
      )}
    </div>
  );
}
