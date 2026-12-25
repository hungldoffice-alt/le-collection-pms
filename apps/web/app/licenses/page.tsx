import { AddSheet } from '@/components/pms/add-sheet';
import { fmtDate, isDigitalAsset } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { AckButton, AddDocForm, RenewForm } from './forms';
import { KIND, OWNER_ROLE } from './kinds';
import { ui } from '@/lib/ui';

type Doc = {
  id: string; propertyId: string; kind: string; name: string; docNumber: string | null; issuer: string | null; issueDate: string | null; expiryDate: string;
  renewalLeadDays: number; note: string | null; renewalCost: string | null; ownerRole: string | null; autoRenew: boolean; isActive: boolean; renewedById: string | null; daysLeft: number;
  alerts: { id: string; stage: number; daysLeft: number; createdAt: string; ackAt: string | null; ackBy: string | null }[];
};

const tone = (d: Doc) => (!d.isActive ? 'text-muted-foreground' : d.daysLeft <= 0 ? 'text-destructive' : d.daysLeft <= 30 ? 'text-warning' : '');

/** Phase 47: giấy phép (PCCC, ANTT, ATTP, nước), bảo hiểm, hợp đồng bảo trì của từng cơ sở, cảnh báo trước 60 / 30 / 7 ngày */
export default async function LicensesPage(props0: { searchParams: Promise<{ all?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'SYS.COMPLIANCE', p.id) || me.roles.some((r) => r.role === 'ADMIN'));
  if (!mine.length) return <EmptyState title="Chỉ quản lý, kế toán xem được giấy phép, bảo hiểm" />;
  const [docs, budget] = await Promise.all([
    api<Doc[]>('/compliance-documents'),
    api<{ months: { month: string; count: number; cost: string; missingCost: number }[]; total: string }>('/digital-assets/renewal-budget').catch(() => null),
  ]);
  const name = new Map(props.map((p) => [p.id, p.name]));
  const shown = searchParams.all ? docs : docs.filter((d) => d.isActive);
  const open = docs.flatMap((d) => d.alerts.filter((a) => !a.ackAt && d.isActive).map((a) => ({ a, d })));
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Giấy phép, bảo hiểm" description="Giấy phép PCCC, an ninh trật tự, an toàn thực phẩm, xét nghiệm nước, bảo hiểm, hợp đồng bảo trì của từng cơ sở và tài sản số của công ty (tên miền, chữ ký số, SSL, thuê bao OTA, email). Giấy phép báo trước 60, 30, 7 ngày; tài sản số báo trước 45 và 15 ngày; báo cả khi đã hết hạn." add={<AddSheet variant="primary" label="Thêm giấy tờ"><AddDocForm props={mine.map((p) => ({ id: p.id, name: p.name }))} /></AddSheet>} />
      {open.length > 0 && (
        <section className="space-y-2 rounded-lg border border-warning p-3 text-sm">
          <h2 className="font-medium">Cần xử lý ({open.length})</h2>
          <ul className="space-y-1">
            {open.map(({ a, d }) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2">
                <span className={tone(d)}>{a.stage === 0 ? 'Đã hết hạn' : `Còn ${d.daysLeft} ngày`}</span>
                <span>{KIND[d.kind]}: {d.name} ({name.get(d.propertyId) ?? d.propertyId}), hạn {fmtDate(d.expiryDate)}</span>
                <AckButton id={a.id} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {budget && budget.months.length > 0 && (
        <section className="space-y-2 rounded-lg border border-border p-3 text-sm">
          <h2 className="font-medium">Chi phí gia hạn tài sản số 12 tháng tới: {Number(budget.total).toLocaleString('vi-VN')} ₫</h2>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {budget.months.map((m) => (
              <li key={m.month}>Tháng {m.month.slice(5)}/{m.month.slice(0, 4)}: {m.count} mục, {Number(m.cost).toLocaleString('vi-VN')} ₫{m.missingCost ? ` (${m.missingCost} chưa nhập chi phí)` : ''}</li>
            ))}
          </ul>
        </section>
      )}
      <div className="text-sm"><a className="text-primary underline-offset-2 hover:underline" href={searchParams.all ? '/licenses' : '/licenses?all=1'}>{searchParams.all ? 'Chỉ xem giấy đang theo dõi' : 'Xem cả giấy đã gia hạn / ngừng'}</a></div>
      {shown.length === 0 ? <p className={ui.empty}>Chưa có giấy tờ nào.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Cơ sở</th><th>Loại</th><th>Tên, số</th><th>Nơi cấp</th><th>Ngày cấp</th><th>Hết hạn</th><th className="text-right">Còn</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {shown.map((d) => (
                <tr key={d.id} className={cn('border-t border-border align-top', tone(d))}>
                  <td className="py-1">{name.get(d.propertyId) ?? d.propertyId}</td>
                  <td>{KIND[d.kind] ?? d.kind}</td>
                  <td>{d.name}{d.docNumber ? `, số ${d.docNumber}` : ''}{d.note && <span className="block text-xs text-muted-foreground">{d.note}</span>}{isDigitalAsset(d.kind) && <span className="block text-xs text-muted-foreground">{d.renewalCost ? `Gia hạn ${Number(d.renewalCost).toLocaleString('vi-VN')} ₫` : 'Chưa nhập chi phí gia hạn'}{d.ownerRole ? `, phụ trách: ${OWNER_ROLE[d.ownerRole] ?? d.ownerRole}` : ''}{d.autoRenew ? ', tự gia hạn' : ''}</span>}</td>
                  <td>{d.issuer ?? ''}</td>
                  <td>{d.issueDate ? fmtDate(d.issueDate) : ''}</td>
                  <td>{fmtDate(d.expiryDate)}</td>
                  <td className="text-right tabular-nums">{!d.isActive ? (d.renewedById ? 'Đã gia hạn' : 'Ngừng') : d.daysLeft <= 0 ? 'Hết hạn' : `${d.daysLeft} ngày`}</td>
                  <td>{d.isActive && <RenewForm id={d.id} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
