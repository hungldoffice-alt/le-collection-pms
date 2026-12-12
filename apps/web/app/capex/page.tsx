import { fmtDate, fmtDateTime } from '@lc/shared';
import type { Me, Property, PurchaseInvoiceRow, Supplier } from '@/lib/api';
import { vnd } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { CertifyForm, LinkInvoice, MilestoneForm, NewProject, RoomsForm, StatusButtons } from './capex-client';

type Milestone = { id: string; seq: number; name: string; amount: string; dueDate: string | null; status: 'PENDING' | 'CERTIFIED'; purchaseInvoiceId: string | null; certificateNo: string | null; contractorSignedBy: string | null; certificateAssetId: string | null; certifiedBy: string | null; certifiedAt: string | null };
type Project = { id: string; code: string; name: string; status: string; budget: string; startDate: string; endDate: string; supplierId: string | null; supplier: { id: string; name: string } | null; milestones: Milestone[]; rooms: { roomId: string; impact: 'WORK_ZONE' | 'NOISE_BUFFER'; number: string }[]; totals: { budget: string; planned: string; certified: string; unplanned: string } };
const STATUS: Record<string, string> = { PLANNED: 'Lập kế hoạch', ACTIVE: 'Đang thi công', COMPLETED: 'Hoàn tất', CANCELLED: 'Đã huỷ' };

/** Phase 85: dự án cải tạo / sửa chữa lớn: mốc thanh toán chỉ mở sau nghiệm thu có biên bản; vùng thi công chặn xếp phòng */
export default async function CapexPage({ searchParams }: { searchParams: { p?: string } }) {
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'FA.CAPEX', p.id) || hasPermAt(me, 'FA.CAPEX.CERTIFY', p.id));
  if (!mine.length) return <EmptyState title="Chỉ quản lý và kế toán dùng được trang dự án cải tạo" />;
  const pid = mine.find((p) => p.id === searchParams.p)?.id ?? mine[0].id;
  const canEdit = hasPermAt(me, 'FA.CAPEX', pid);
  const canCert = hasPermAt(me, 'FA.CAPEX.CERTIFY', pid);
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const [data, suppliers, invoices] = await Promise.all([
    api<{ projects: Project[]; rooms: { id: string; number: string }[] }>(`/properties/${pid}/capex`),
    canEdit ? api<Supplier[]>('/accounting/suppliers').catch(() => [] as Supplier[]) : Promise.resolve([] as Supplier[]),
    canEdit ? api<PurchaseInvoiceRow[]>(`/accounting/purchase-invoices?propertyId=${pid}`).catch(() => [] as PurchaseInvoiceRow[]) : Promise.resolve([] as PurchaseInvoiceRow[]),
  ]);
  const linked = new Set(data.projects.flatMap((p) => p.milestones.map((m) => m.purchaseInvoiceId).filter(Boolean)));
  const invLabel = new Map(invoices.map((i) => [i.id, `${i.serial}/${i.invoiceNo} · ${vnd(i.total)} ₫`]));
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Dự án cải tạo" description="Mỗi dự án chia mốc thanh toán; hoá đơn nhà thầu gắn với mốc chỉ trả được sau khi quản lý nghiệm thu có biên bản ký hai bên (bản scan lưu kèm). Phòng thi công bị khoá trong thời gian dự án; phòng sát công trình không xếp khách VIP hoặc khách cần yên tĩnh." />
      <form className="flex items-center gap-2 text-sm">
        <select name="p" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <button className="rounded-md border border-border px-2 py-1">Xem</button>
      </form>
      {canEdit && <NewProject pid={pid} today={today} suppliers={suppliers.filter((s) => s.isActive).map((s) => ({ id: s.id, name: s.name }))} />}
      {data.projects.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có dự án nào.</p> : data.projects.map((p) => {
        const open = p.status === 'PLANNED' || p.status === 'ACTIVE';
        const supInv = invoices.filter((i) => i.status === 'POSTED' && (!p.supplierId || i.supplierId === p.supplierId) && !linked.has(i.id)).map((i) => ({ id: i.id, label: invLabel.get(i.id)! }));
        return (
          <section key={p.id} className="space-y-3 rounded-xl border bg-card p-4 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-medium">{p.code} · {p.name}</h2>
              <span className={cn('text-xs', p.status === 'ACTIVE' && 'text-warning', p.status === 'CANCELLED' && 'text-muted-foreground')}>{STATUS[p.status] ?? p.status} · {fmtDate(p.startDate)} – {fmtDate(p.endDate)}{p.supplier ? ` · ${p.supplier.name}` : ''}</span>
            </div>
            <p className="text-xs text-muted-foreground">Ngân sách {vnd(p.totals.budget)} ₫ · đã chia mốc {vnd(p.totals.planned)} ₫ · đã nghiệm thu {vnd(p.totals.certified)} ₫ · chưa phân bổ {vnd(p.totals.unplanned)} ₫</p>
            <table className="w-full">
              <thead className="text-left text-muted-foreground"><tr><th className="py-1">Mốc</th><th className="text-right">Giá trị</th><th>Hoá đơn</th><th>Nghiệm thu</th></tr></thead>
              <tbody>
                {p.milestones.map((m) => (
                  <tr key={m.id} className="border-t border-border align-top">
                    <td className="py-1">{m.seq}. {m.name}</td>
                    <td className="text-right tabular-nums">{vnd(m.amount)}</td>
                    <td>{m.purchaseInvoiceId ? (invLabel.get(m.purchaseInvoiceId) ?? 'Đã gắn') : canEdit && open ? <LinkInvoice pid={pid} id={p.id} mid={m.id} invoices={supInv} /> : ''}</td>
                    <td>{m.status === 'CERTIFIED'
                      ? <span className="text-success">BB {m.certificateNo} · {m.contractorSignedBy} · {m.certifiedBy} {m.certifiedAt ? fmtDateTime(m.certifiedAt) : ''}{m.certificateAssetId && <> · <a className="underline" href={`/media/file/${pid}/${m.certificateAssetId}`} target="_blank" rel="noreferrer">bản scan</a></>}</span>
                      : canCert && p.status !== 'CANCELLED' ? <CertifyForm pid={pid} id={p.id} mid={m.id} label={`${p.code} mốc ${m.seq}`} /> : <span className="text-muted-foreground">Chờ nghiệm thu</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {canEdit && open && <MilestoneForm pid={pid} id={p.id} />}
            {canEdit ? <RoomsForm pid={pid} id={p.id} rooms={data.rooms} work={p.rooms.filter((r) => r.impact === 'WORK_ZONE').map((r) => r.number)} buffer={p.rooms.filter((r) => r.impact === 'NOISE_BUFFER').map((r) => r.number)} locked={p.status !== 'PLANNED'} />
              : <p className="text-xs">Phòng thi công: {p.rooms.filter((r) => r.impact === 'WORK_ZONE').map((r) => r.number).join(', ') || 'không'} · sát công trình: {p.rooms.filter((r) => r.impact === 'NOISE_BUFFER').map((r) => r.number).join(', ') || 'không'}</p>}
            {canEdit && <StatusButtons pid={pid} id={p.id} status={p.status} code={p.code} />}
          </section>
        );
      })}
    </div>
  );
}
