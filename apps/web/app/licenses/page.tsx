import { fmtDate } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { AckButton, AddDocForm, KIND, RenewForm } from './forms';

type Doc = {
  id: string; propertyId: string; kind: string; name: string; docNumber: string | null; issuer: string | null; issueDate: string | null; expiryDate: string;
  renewalLeadDays: number; note: string | null; isActive: boolean; renewedById: string | null; daysLeft: number;
  alerts: { id: string; stage: number; daysLeft: number; createdAt: string; ackAt: string | null; ackBy: string | null }[];
};

const tone = (d: Doc) => (!d.isActive ? 'text-muted-foreground' : d.daysLeft <= 0 ? 'text-destructive' : d.daysLeft <= 30 ? 'text-warning' : '');

/** Phase 47: giấy phép (PCCC, ANTT, ATTP, nước), bảo hiểm, hợp đồng bảo trì của từng cơ sở, cảnh báo trước 60 / 30 / 7 ngày */
export default async function LicensesPage({ searchParams }: { searchParams: { all?: string } }) {
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'SYS.COMPLIANCE', p.id) || me.roles.some((r) => r.role === 'ADMIN'));
  if (!mine.length) return <EmptyState title="Chỉ quản lý, kế toán xem được giấy phép, bảo hiểm" />;
  const docs = await api<Doc[]>('/compliance-documents');
  const name = new Map(props.map((p) => [p.id, p.name]));
  const shown = searchParams.all ? docs : docs.filter((d) => d.isActive);
  const open = docs.flatMap((d) => d.alerts.filter((a) => !a.ackAt && d.isActive).map((a) => ({ a, d })));
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Giấy phép, bảo hiểm" description="Giấy phép PCCC, an ninh trật tự, an toàn thực phẩm, xét nghiệm nước, bảo hiểm và hợp đồng bảo trì của từng cơ sở. Hệ thống báo trước 60, 30, 7 ngày và khi đã hết hạn (gửi cả kênh cảnh báo nếu đã cài)." />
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
      <div className="text-sm"><a className="text-primary underline-offset-2 hover:underline" href={searchParams.all ? '/licenses' : '/licenses?all=1'}>{searchParams.all ? 'Chỉ xem giấy đang theo dõi' : 'Xem cả giấy đã gia hạn / ngừng'}</a></div>
      {shown.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có giấy tờ nào.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Cơ sở</th><th>Loại</th><th>Tên, số</th><th>Nơi cấp</th><th>Ngày cấp</th><th>Hết hạn</th><th className="text-right">Còn</th><th /></tr></thead>
            <tbody>
              {shown.map((d) => (
                <tr key={d.id} className={cn('border-t border-border align-top', tone(d))}>
                  <td className="py-1">{name.get(d.propertyId) ?? d.propertyId}</td>
                  <td>{KIND[d.kind] ?? d.kind}</td>
                  <td>{d.name}{d.docNumber ? `, số ${d.docNumber}` : ''}{d.note && <span className="block text-xs text-muted-foreground">{d.note}</span>}</td>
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
      <section className="space-y-2">
        <h2 className="font-medium">Thêm giấy tờ</h2>
        <AddDocForm props={mine.map((p) => ({ id: p.id, name: p.name }))} />
      </section>
    </div>
  );
}
