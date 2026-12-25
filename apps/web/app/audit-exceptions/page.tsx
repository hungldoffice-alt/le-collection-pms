import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDate, fmtDateTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { ClearForm } from './clear-client';
import { ui } from '@/lib/ui';

type Ex = { id: string; businessDate: string; rule: string; ruleLabel: string; title: string; amount: string | null; status: 'OPEN' | 'CLEARED'; clearedBy: string | null; clearedAt: string | null; clearNote: string | null; createdAt: string };

/** Phase 67: ngoại lệ kiểm soát nội bộ tự quét ngay sau mỗi kiểm toán đêm */
export default async function AuditExceptionsPage(props0: { searchParams: Promise<{ p?: string; property?: string; all?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const auditor = me.roles.some((r) => r.role === 'EXTERNAL_AUDITOR');
  const mine = props.filter((p) => auditor || hasPermAt(me, 'SYS.AUDIT.EXCEPTION', p.id) || me.roles.some((r) => r.role === 'ADMIN'));
  if (!mine.length) return <EmptyState title="Chỉ quản lý, kế toán, kiểm toán xem được ngoại lệ kiểm soát" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const rows = await api<Ex[]>(`/properties/${pid}/audit-exceptions${searchParams.all ? '' : '?status=OPEN'}`);
  const canClear = !auditor && hasPermAt(me, 'SYS.AUDIT.EXCEPTION', pid);
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Ngoại lệ kiểm soát" description="Ngay sau mỗi kiểm toán đêm, hệ thống tự tìm: phòng có khách giá 0 không gắn Nội bộ / chủ ở / bất khả kháng; khách trả phòng quá 24 giờ còn số dư folio; cùng một người giảm trừ, hoàn tiền nhiều lần dưới ngưỡng duyệt hoặc giảm giá bill sát mức tối đa. Người bị nêu tên không tự giải trình được." />
      <FilterForm className="flex items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        <a className="text-primary underline-offset-2 hover:underline" href={`/audit-exceptions?property=${pid}${searchParams.all ? '' : '&all=1'}`}>{searchParams.all ? 'Chỉ đang mở' : 'Xem cả đã giải trình'}</a>
      </FilterForm>
      {rows.length === 0 ? <p className={ui.empty}>Không có ngoại lệ {searchParams.all ? '' : 'đang mở'}.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Ngày KD</th><th>Luật</th><th>Nội dung</th><th className="text-right">Số tiền</th><th>Giải trình</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-border align-top">
                  <td className="py-1">{fmtDate(r.businessDate)}</td>
                  <td className="text-xs">{r.ruleLabel}</td>
                  <td>{r.title}</td>
                  <td className="text-right tabular-nums">{r.amount ? Number(r.amount).toLocaleString('vi-VN') : ''}</td>
                  <td className="text-xs">{r.status === 'CLEARED' ? <>{r.clearNote}<span className="block text-muted-foreground">{r.clearedBy}, {r.clearedAt ? fmtDateTime(r.clearedAt) : ''}</span></> : canClear ? <ClearForm pid={pid} id={r.id} /> : 'Đang mở'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
