import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { CAPEX_BUDGET_TYPE_LABEL, CAPEX_GATE_LABEL, fmtDate, fmtDateTime, type CapexGate } from '@lc/shared';
import type { Me, Property, PurchaseInvoiceRow, Supplier } from '@/lib/api';
import { vnd } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { CertifyForm, LinkInvoice, MilestoneForm, NewProject, RetentionRelease, RoomsForm, SnagClose, SnagForm, StatusButtons } from './capex-client';
import { ui } from '@/lib/ui';

type Milestone = { id: string; seq: number; name: string; gate: CapexGate | null; retentionAmount: string; retentionReleasedAt: string | null; amount: string; dueDate: string | null; status: 'PENDING' | 'CERTIFIED'; purchaseInvoiceId: string | null; certificateNo: string | null; contractorSignedBy: string | null; certificateAssetId: string | null; certifiedBy: string | null; certifiedAt: string | null };
type Project = { id: string; code: string; name: string; status: string; budget: string; budgetType: 'RENOVATION' | 'PRE_OPENING'; retentionBp: number; defectLiabilityMonths: number; finalAcceptedOn: string | null; dlpEndsOn: string | null; retentionReleasedAt: string | null; startDate: string; endDate: string; supplierId: string | null; supplier: { id: string; name: string } | null; milestones: Milestone[]; rooms: { roomId: string; impact: 'WORK_ZONE' | 'NOISE_BUFFER'; number: string }[]; totals: { budget: string; planned: string; certified: string; unplanned: string } };
type Snag = { id: string; title: string; location: string | null; roomId: string | null; severity: 'LOW' | 'MEDIUM' | 'HIGH'; status: 'OPEN' | 'FIXED' | 'WAIVED'; reportedBy: string; reportedAt: string; closedBy: string | null; closedAt: string | null; closeNote: string | null };
type Drawdown = { totals: { budget: string; planned: string; invoiced: string; certified: string; payable: string; retentionHeld: string; retentionReleased: string; heldPending: string }; snags: Snag[]; openSnags: number; release: { due: boolean; blockedBy: string | null } };
const SEV: Record<Snag['severity'], string> = { LOW: 'Nhẹ', MEDIUM: 'Vừa', HIGH: 'Nặng' };
const SNAG_STATUS = { OPEN: ['Đang mở', 'warning'], FIXED: ['Đã sửa', 'success'], WAIVED: ['Đã miễn', 'secondary'] } as const;
const STATUS: Record<string, string> = { PLANNED: 'Lập kế hoạch', ACTIVE: 'Đang thi công', COMPLETED: 'Hoàn tất', CANCELLED: 'Đã huỷ' };

/** Phase 85: dự án cải tạo / sửa chữa lớn: mốc thanh toán chỉ mở sau nghiệm thu có biên bản; vùng thi công chặn xếp phòng */
export default async function CapexPage(props0: { searchParams: Promise<{ p?: string; property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'FA.CAPEX', p.id) || hasPermAt(me, 'FA.CAPEX.CERTIFY', p.id) || hasPermAt(me, 'FA.CAPEX.RETENTION', p.id));
  if (!mine.length) return <EmptyState title="Chỉ quản lý và kế toán dùng được trang dự án cải tạo" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const canEdit = hasPermAt(me, 'FA.CAPEX', pid);
  const canCert = hasPermAt(me, 'FA.CAPEX.CERTIFY', pid);
  const canRelease = hasPermAt(me, 'FA.CAPEX.RETENTION', pid);
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const [data, suppliers, invoices] = await Promise.all([
    api<{ projects: Project[]; rooms: { id: string; number: string }[]; defaultRetentionBp?: number }>(`/properties/${pid}/capex`),
    canEdit ? api<Supplier[]>('/accounting/suppliers').catch(() => [] as Supplier[]) : Promise.resolve([] as Supplier[]),
    canEdit ? api<PurchaseInvoiceRow[]>(`/accounting/purchase-invoices?propertyId=${pid}`).catch(() => [] as PurchaseInvoiceRow[]) : Promise.resolve([] as PurchaseInvoiceRow[]),
  ]);
  const draws = new Map(await Promise.all(data.projects.map(async (p) => [p.id, await api<Drawdown>(`/properties/${pid}/capex/${p.id}/drawdown`).catch(() => null)] as const)));
  const roomNo = new Map(data.rooms.map((r) => [r.id, r.number]));
  const linked = new Set(data.projects.flatMap((p) => p.milestones.map((m) => m.purchaseInvoiceId).filter(Boolean)));
  const invLabel = new Map(invoices.map((i) => [i.id, `${i.serial}/${i.invoiceNo} · ${vnd(i.total)} ₫`]));
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Dự án cải tạo" description="Mỗi dự án chia mốc thanh toán; hoá đơn nhà thầu gắn với mốc chỉ trả được sau khi quản lý nghiệm thu có biên bản ký hai bên (bản scan lưu kèm). Dự án trước khai trương nghiệm thu theo bốn cổng đúng thứ tự. Phần giữ lại bảo hành chỉ trả khi hết hạn bảo hành và không còn lỗi công trình. Phòng thi công bị khoá trong thời gian dự án; phòng sát công trình không xếp khách VIP hoặc khách cần yên tĩnh." />
      <FilterForm className="flex items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
      </FilterForm>
      {canEdit && <NewProject pid={pid} today={today} defaultRetentionBp={data.defaultRetentionBp ?? 500} suppliers={suppliers.filter((s) => s.isActive).map((s) => ({ id: s.id, name: s.name }))} />}
      {data.projects.length === 0 ? <p className={ui.empty}>Chưa có dự án nào.</p> : data.projects.map((p) => {
        const open = p.status === 'PLANNED' || p.status === 'ACTIVE';
        const d = draws.get(p.id) ?? null;
        const supInv = invoices.filter((i) => i.status === 'POSTED' && (!p.supplierId || i.supplierId === p.supplierId) && !linked.has(i.id)).map((i) => ({ id: i.id, label: invLabel.get(i.id)! }));
        return (
          <section key={p.id} className="space-y-3 rounded-xl border bg-card p-4 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-medium">{p.code} · {p.name} <Badge variant={p.budgetType === 'PRE_OPENING' ? 'info' : 'outline'}>{CAPEX_BUDGET_TYPE_LABEL[p.budgetType] ?? p.budgetType}</Badge></h2>
              <span className={cn('text-xs', p.status === 'ACTIVE' && 'text-warning', p.status === 'CANCELLED' && 'text-muted-foreground')}>{STATUS[p.status] ?? p.status} · {fmtDate(p.startDate)} – {fmtDate(p.endDate)}{p.supplier ? ` · ${p.supplier.name}` : ''}</span>
            </div>
            <p className="text-xs text-muted-foreground">Ngân sách {vnd(p.totals.budget)} ₫ · đã chia mốc {vnd(p.totals.planned)} ₫ · đã nghiệm thu {vnd(p.totals.certified)} ₫ · chưa phân bổ {vnd(p.totals.unplanned)} ₫</p>
            {d && <p className="text-xs">Hoá đơn đã gắn {vnd(d.totals.invoiced)} ₫ · chờ nghiệm thu {vnd(d.totals.heldPending)} ₫ · được trả {vnd(d.totals.payable)} ₫ · giữ lại bảo hành {vnd(d.totals.retentionHeld)} ₫{BigInt(d.totals.retentionReleased) > 0n && ` · đã trả giữ lại ${vnd(d.totals.retentionReleased)} ₫`}</p>}
            <p className="text-xs text-muted-foreground">{p.retentionBp ? `Giữ lại ${p.retentionBp / 100}% mỗi hoá đơn, bảo hành ${p.defectLiabilityMonths} tháng` : 'Không giữ lại bảo hành'}{p.finalAcceptedOn && ` · nghiệm thu hoàn thành ${fmtDate(p.finalAcceptedOn)}`}{p.dlpEndsOn && ` · hết bảo hành ${fmtDate(p.dlpEndsOn)}`}{p.retentionReleasedAt && ` · đã trả tiền giữ lại ${fmtDateTime(p.retentionReleasedAt)}`}</p>
            <div className="overflow-x-auto"><table className="w-full [&_td]:px-2 [&_th]:px-2">
              <thead className="text-left text-muted-foreground"><tr><th className="py-1">Mốc</th><th className="text-right">Giá trị</th><th>Hoá đơn</th><th className="text-right">Giữ lại</th><th>Nghiệm thu</th></tr></thead>
              <tbody>
                {p.milestones.map((m) => (
                  <tr key={m.id} className="border-t border-border align-top">
                    <td className="py-1">{m.seq}. {m.name}{m.gate && <div className="text-xs text-muted-foreground">Cổng: {CAPEX_GATE_LABEL[m.gate]}</div>}</td>
                    <td className="text-right tabular-nums">{vnd(m.amount)}</td>
                    <td>{m.purchaseInvoiceId ? (invLabel.get(m.purchaseInvoiceId) ?? 'Đã gắn') : canEdit && open ? <LinkInvoice pid={pid} id={p.id} mid={m.id} invoices={supInv} /> : ''}</td>
                    <td className="text-right tabular-nums">{BigInt(m.retentionAmount) > 0n ? <span className={m.retentionReleasedAt ? 'text-success' : ''}>{vnd(m.retentionAmount)}{m.retentionReleasedAt && ' (đã trả)'}</span> : ''}</td>
                    <td>{m.status === 'CERTIFIED'
                      ? <span className="text-success">BB {m.certificateNo} · {m.contractorSignedBy} · {m.certifiedBy} {m.certifiedAt ? fmtDateTime(m.certifiedAt) : ''}{m.certificateAssetId && <> · <a className="underline" href={`/media/file/${pid}/${m.certificateAssetId}`} target="_blank" rel="noreferrer">bản scan</a></>}</span>
                      : canCert && p.status !== 'CANCELLED' ? <CertifyForm pid={pid} id={p.id} mid={m.id} label={`${p.code} mốc ${m.seq}`} /> : <span className="text-muted-foreground">Chờ nghiệm thu</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            {canEdit && open && !(p.budgetType === 'PRE_OPENING' && p.milestones.filter((m) => m.gate).length >= 4) && <MilestoneForm pid={pid} id={p.id} gated={p.budgetType === 'PRE_OPENING'} usedGates={p.milestones.map((m) => m.gate).filter((g): g is CapexGate => !!g)} />}
            {d && (p.status !== 'PLANNED' || d.snags.length > 0) && (
              <div className="space-y-2 border-t border-border pt-2">
                <h3 className="text-sm font-medium">Lỗi công trình {d.openSnags > 0 && <Badge variant="warning">{d.openSnags} đang mở</Badge>}</h3>
                {d.snags.length > 0 && (
                  <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                    <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Lỗi</th><th>Mức độ</th><th>Ghi nhận</th><th>Trạng thái</th></tr></thead>
                    <tbody>
                      {d.snags.map((s) => (
                        <tr key={s.id} className="border-t border-border align-top">
                          <td className="py-1">{s.title}<div className="text-xs text-muted-foreground">{[s.roomId ? `Phòng ${roomNo.get(s.roomId) ?? '?'}` : null, s.location].filter(Boolean).join(', ')}</div></td>
                          <td>{SEV[s.severity]}</td>
                          <td className="text-xs">{s.reportedBy}, {fmtDateTime(s.reportedAt)}</td>
                          <td>
                            <Badge variant={SNAG_STATUS[s.status][1]}>{SNAG_STATUS[s.status][0]}</Badge>
                            {s.closeNote && <div className="max-w-[14rem] whitespace-normal text-xs text-muted-foreground">{s.closeNote} ({s.closedBy})</div>}
                            {s.status === 'OPEN' && canCert && <div className="mt-1"><SnagClose pid={pid} id={p.id} sid={s.id} title={s.title} /></div>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                )}
                {p.status !== 'CANCELLED' && (canEdit || canCert) && <SnagForm pid={pid} id={p.id} rooms={data.rooms} />}
                {BigInt(d.totals.retentionHeld) > 0n && (d.release.blockedBy
                  ? <p className="text-xs text-muted-foreground">Tiền giữ lại {vnd(d.totals.retentionHeld)} ₫ chưa trả được: {d.release.blockedBy}.</p>
                  : canRelease && <RetentionRelease pid={pid} id={p.id} code={p.code} amount={vnd(d.totals.retentionHeld)} />)}
              </div>
            )}
            {canEdit ? <RoomsForm pid={pid} id={p.id} rooms={data.rooms} work={p.rooms.filter((r) => r.impact === 'WORK_ZONE').map((r) => r.number)} buffer={p.rooms.filter((r) => r.impact === 'NOISE_BUFFER').map((r) => r.number)} locked={p.status !== 'PLANNED'} />
              : <p className="text-xs">Phòng thi công: {p.rooms.filter((r) => r.impact === 'WORK_ZONE').map((r) => r.number).join(', ') || 'không'} · sát công trình: {p.rooms.filter((r) => r.impact === 'NOISE_BUFFER').map((r) => r.number).join(', ') || 'không'}</p>}
            {canEdit && <StatusButtons pid={pid} id={p.id} status={p.status} code={p.code} />}
          </section>
        );
      })}
    </div>
  );
}
