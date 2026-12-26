import { AddSheet } from '@/components/pms/add-sheet';
import { addDays, fmtDate, fmtDateTime } from '@lc/shared';
import Link from 'next/link';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Badge } from '@/components/ui/badge';
import { LinkTabs } from '@/components/ui/link-tabs';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { CloseRecall, RecallButton, RecallLineForm, TreatmentLogForm } from './client';
import type { LotHit, Recall, TreatmentLimits, TreatmentLog, Trace } from './types';
import { ui } from '@/lib/ui';

type Batch = { id: string; batchNo: string; plant: string; product: string; runDate: string; unit: string; outputQty: string; dispatchedQty: number; qcStatus: string | null };
const TABS = [
  { key: 'logs', label: 'Nhật ký xử lý nước' },
  { key: 'trace', label: 'Truy xuất lô' },
  { key: 'recalls', label: 'Thu hồi' },
] as const;
const QC: Record<string, string> = { QC_PENDING: 'Chờ kiểm tra', QC_PASSED: 'Đạt', QC_REJECTED: 'Không đạt' };
const VIEW = ['STOREKEEPER', 'HOUSEKEEPING', 'MANAGER', 'ACCOUNTANT'];

/** Phase 158: truy xuất hai chiều lô nước đóng chai (nhật ký xử lý nước, lô vật tư, kiểm nghiệm → nơi nhận) và thu hồi một lần bấm */
export default async function WaterTracePage(
  props0: { searchParams: Promise<{ property?: string; tab?: string; batch?: string; lot?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const roleAt = (roles: string[], pid: string) => isAdmin || me.roles.some((r) => roles.includes(r.role) && (r.propertyId === null || r.propertyId === pid));
  const permAt = (code: string, pid: string) => isAdmin || !!me.perms?.some((x) => (x.propertyId === null || x.propertyId === pid) && x.codes.includes(code));
  const mine = props.filter((p) => p.status !== 'CLOSED' && roleAt([...VIEW, 'FRONT_OFFICE', 'FNB'], p.id));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Chỉ kho, buồng phòng, quản lý, kế toán xem được truy xuất lô nước" />;
  const canView = roleAt(VIEW, pid);
  const canLog = roleAt(['STOREKEEPER', 'MANAGER'], pid) && permAt('IV.WATER.TRACE', pid);
  const canRecall = roleAt(['MANAGER'], pid) && permAt('IV.RECALL', pid);
  const isMgr = roleAt(['MANAGER'], pid);
  const tab = canView ? (TABS.find((t) => t.key === searchParams.tab) ?? TABS[0]) : TABS[2];
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const lot = (searchParams.lot ?? '').trim();
  const [logs, batches, recalls, trace, lotHit] = await Promise.all([
    canView && tab.key === 'logs' ? api<{ limits: TreatmentLimits; rows: TreatmentLog[] }>(`/properties/${pid}/water/treatment-logs?from=${addDays(today, -30)}&to=${today}`) : Promise.resolve(null),
    canView && tab.key === 'trace' ? api<Batch[]>(`/properties/${pid}/production-batches?plant=WATER&from=${addDays(today, -90)}&to=${today}`).catch(() => [] as Batch[]) : Promise.resolve([] as Batch[]),
    api<Recall[]>(`/properties/${pid}/water/recalls`).catch(() => [] as Recall[]),
    canView && tab.key === 'trace' && searchParams.batch && /^[0-9a-f-]{36}$/i.test(searchParams.batch) ? api<Trace>(`/properties/${pid}/water/batches/${searchParams.batch}/trace`).catch(() => null) : Promise.resolve(null),
    canView && tab.key === 'trace' && lot.length >= 2 ? api<LotHit>(`/properties/${pid}/water/material-lot?lotNo=${encodeURIComponent(lot)}`).catch(() => null) : Promise.resolve(null),
  ]);
  const water = batches.filter((b) => b.plant === 'WATER');
  const openRecalls = recalls.filter((r) => r.status === 'OPEN');
  const href = (k: string, extra = '') => `/production/trace?property=${pid}&tab=${k}${extra}`;
  const tabs = canView ? TABS : TABS.filter((t) => t.key === 'recalls');
  return (
    <div className="max-w-6xl space-y-4">
      <PageHeader title="Truy xuất lô nước" description="Mỗi lô nước đóng chai truy được ngược về nhật ký xử lý nước của ngày chạy mẻ, lô vật tư đã xuất kho và kết quả kiểm nghiệm; xuôi tới từng nơi đã nhận. Khi thu hồi, số còn lại bị khoá không giao được nữa và các cơ sở đã nhận được báo ngay." actions={<Link href="/production" className="rounded-md border border-border px-3 py-1.5 text-sm">Về trang xưởng</Link>} />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/production/trace?property=${id}&tab=${tab.key}`} />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Đợt thu hồi đang mở" value={<span className={openRecalls.length ? 'text-destructive' : ''}>{openRecalls.length}</span>} />
        <Stat label="Nơi nhận chưa có kết quả" value={openRecalls.reduce((a, r) => a + r.open, 0)} />
        <Stat label="Đơn vị đang bị khoá ở xưởng" value={openRecalls.filter((r) => r.isPlant).reduce((a, r) => a + r.quarantinedQty, 0).toLocaleString('vi-VN')} />
      </div>
      <LinkTabs items={tabs.map((t) => ({ key: t.key, label: t.label, href: href(t.key), count: t.key === 'recalls' ? openRecalls.length : undefined }))} active={tab.key} />

      {tab.key === 'logs' && logs && (
        <section className="space-y-3">
          {canLog && <AddSheet label="Ghi nhật ký xử lý nước"><TreatmentLogForm pid={pid} today={today} limits={logs.limits} operator={me.fullName || me.username} /></AddSheet>}
          {logs.rows.length === 0 ? <p className={ui.empty}>Chưa có nhật ký trong 30 ngày qua. Lô chạy vào ngày không có nhật ký đạt sẽ không kết luận đạt được.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Ngày</th><th>Ca</th><th>Người vận hành</th><th className="text-right">TDS cấp</th><th className="text-right">TDS sau RO</th><th className="text-right">Áp RO</th><th>UV</th><th className="text-right">Ozone</th><th>Kết quả</th></tr></thead>
              <tbody>
                {logs.rows.map((r) => (
                  <tr key={r.id} className="border-t border-border align-top">
                    <td className="py-1 whitespace-nowrap">{fmtDate(r.logDate)}</td><td>{r.shiftLabel}</td><td>{r.operator}</td>
                    <td className="text-right tabular-nums">{r.roFeedTds}</td>
                    <td className={cn('text-right tabular-nums', r.roPermeateTds > logs.limits.roPermeateTdsMax && 'text-destructive')}>{r.roPermeateTds}</td>
                    <td className="text-right tabular-nums">{r.roPressureBar ?? ''}</td>
                    <td>{r.uvOk ? 'Sáng' : <span className="text-destructive">Hỏng</span>}{r.uvLampHours !== null && <span className="text-xs text-muted-foreground"> · {r.uvLampHours.toLocaleString('vi-VN')} giờ</span>}</td>
                    <td className="text-right tabular-nums">{r.ozonePpm}</td>
                    <td className="whitespace-normal max-w-[16rem]">{r.ok ? <Badge variant="success">Đạt</Badge> : <><Badge variant="destructive">Không đạt</Badge><div className="text-xs text-destructive">{r.issues.join('; ')}</div></>}{r.note && <div className="text-xs text-muted-foreground">{r.note}</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </section>
      )}

      {tab.key === 'trace' && (
        <section className="space-y-4">
          <form className="flex flex-wrap items-center gap-2 text-sm">
            <input type="hidden" name="property" value={pid} /><input type="hidden" name="tab" value="trace" />
            <input name="lot" defaultValue={lot} placeholder="Số lô vật tư (phôi, nắp, nhãn)" aria-label="Số lô vật tư (phôi, nắp, nhãn)" className="w-64 rounded-md border border-border bg-background px-2 py-1" />
            <button className="rounded-md border border-border px-2 py-1">Tra ngược lô vật tư</button>
          </form>
          {lotHit && (
            <div className="rounded-lg border border-border p-3 text-sm">
              <div className="font-medium">Lô vật tư {lotHit.lotNo}: {lotHit.batches.length ? `đã vào ${lotHit.batches.length} mẻ nước` : 'chưa vào mẻ nước nào'}</div>
              {lotHit.batches.map((b) => (
                <div key={b.id} className="mt-1 border-t border-border pt-1">
                  <Link className={ui.rowLink} href={href('trace', `&batch=${b.id}`)}>{b.batchNo}</Link> · {fmtDate(b.runDate)} · {b.itemName}{b.recalledAt && <Badge variant="destructive" className="ml-2">Đã thu hồi</Badge>}
                  <div className="text-xs text-muted-foreground">{b.recipients.length ? b.recipients.map((x) => `${x.label} (${x.deliveredQty})`).join(', ') : 'Chưa giao cho ai'}</div>
                </div>
              ))}
            </div>
          )}
          {trace && (
            <div className="space-y-3 rounded-lg border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-base font-medium">Lô {trace.batch.batchNo} · {trace.batch.product}{trace.batch.recalledAt && <Badge variant="destructive" className="ml-2">Đã thu hồi {fmtDateTime(trace.batch.recalledAt)}</Badge>}</div>
                  <div className="text-xs text-muted-foreground">Chạy ngày {fmtDate(trace.batch.runDate)} · {trace.batch.outputQty.toLocaleString('vi-VN')} {trace.batch.unit} · đã giao {trace.batch.dispatchedQty.toLocaleString('vi-VN')} · còn {trace.batch.remainingQty.toLocaleString('vi-VN')}</div>
                </div>
                {canRecall && !trace.batch.recalledAt && <RecallButton pid={pid} batchId={trace.batch.id} batchNo={trace.batch.batchNo} remaining={trace.batch.remainingQty} recipients={trace.downstream.recipients.length} />}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-2">
                  <h3 className="font-medium">Ngược dòng</h3>
                  <div>
                    <div className="text-xs text-muted-foreground">Nhật ký xử lý nước ngày chạy mẻ</div>
                    {trace.upstream.treatment.length === 0 ? <p className="text-destructive">Không có nhật ký</p> : trace.upstream.treatment.map((l) => (
                      <div key={l.id}>{l.shiftLabel} · {l.operator} · TDS {l.roFeedTds}→{l.roPermeateTds} · ozone {l.ozonePpm} · {l.ok ? <span className="text-success">đạt</span> : <span className="text-destructive">{l.issues.join('; ')}</span>}</div>
                    ))}
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Lô vật tư đã xuất kho cho mẻ</div>
                    {trace.upstream.materialLots.length === 0 && trace.upstream.inputs.length === 0 ? <p className="text-muted-foreground">Mẻ không ghi vật tư</p> : (
                      <>
                        {trace.upstream.materialLots.map((m) => <div key={m.lotId}>{m.itemCode} {m.itemName} · lô <Link className="underline" href={href('trace', `&lot=${encodeURIComponent(m.lotNo ?? m.lotId)}`)}>{m.lotNo ?? 'không số'}</Link>{m.expiryDate && ` · hạn ${fmtDate(m.expiryDate)}`} · {Number(m.qty).toLocaleString('vi-VN')}</div>)}
                        {trace.upstream.inputs.filter((i) => !i.itemId).map((i, k) => <div key={k}>{i.name} · {i.qty} {i.unit}{i.lotNo && <> · lô <Link className="underline" href={href('trace', `&lot=${encodeURIComponent(i.lotNo)}`)}>{i.lotNo}</Link></>}</div>)}
                      </>
                    )}
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Kiểm nghiệm</div>
                    <div>{QC[trace.upstream.qc.status ?? ''] ?? 'Chưa kiểm'}{trace.upstream.qc.ph !== null && ` · pH ${trace.upstream.qc.ph}`}{trace.upstream.qc.tdsPpm !== null && ` · TDS ${trace.upstream.qc.tdsPpm} ppm`}{trace.upstream.qc.by && ` · ${trace.upstream.qc.by}`}{trace.upstream.qc.at && ` · ${fmtDateTime(trace.upstream.qc.at)}`}</div>
                    {trace.upstream.qc.issues.length > 0 && <div className="text-xs text-destructive">{trace.upstream.qc.issues.join('; ')}</div>}
                  </div>
                </div>
                <div className="space-y-2">
                  <h3 className="font-medium">Xuôi dòng</h3>
                  {trace.downstream.recipients.length === 0 ? <p className="text-muted-foreground">Chưa giao cho nơi nào</p> : (
                    <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                      <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Nơi nhận</th><th className="text-right">Số lượng</th><th>Giao từ ngày</th><th>Đến ngày</th></tr></thead>
                      <tbody>{trace.downstream.recipients.map((x) => <tr key={x.accountId} className="border-t border-border"><td className="py-1">{x.label}</td><td className="text-right tabular-nums">{x.deliveredQty.toLocaleString('vi-VN')}</td><td>{fmtDate(x.firstDeliveredOn)}</td><td>{fmtDate(x.lastDeliveredOn)}</td></tr>)}</tbody>
                    </table></div>
                  )}
                </div>
              </div>
            </div>
          )}
          <div>
            <h2 className="mb-1 font-medium">Lô nước 90 ngày gần đây</h2>
            {water.length === 0 ? <p className={ui.empty}>Chưa có lô nước nào.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Số lô</th><th>Ngày chạy</th><th>Sản phẩm</th><th className="text-right">Thành phẩm</th><th className="text-right">Đã giao</th><th>Kiểm nghiệm</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
                <tbody>
                  {water.map((b) => (
                    <tr key={b.id} className={cn('border-t border-border', b.id === searchParams.batch && 'bg-muted/50')}>
                      <td className="py-1">{b.batchNo}</td><td>{fmtDate(b.runDate)}</td><td>{b.product}</td>
                      <td className="text-right tabular-nums">{Math.floor(Number(b.outputQty)).toLocaleString('vi-VN')}</td>
                      <td className="text-right tabular-nums">{b.dispatchedQty.toLocaleString('vi-VN')}</td>
                      <td>{QC[b.qcStatus ?? ''] ?? ''}</td>
                      <td className="text-right"><Link className="underline" href={href('trace', `&batch=${b.id}`)}>Truy xuất</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </div>
        </section>
      )}

      {tab.key === 'recalls' && (
        <section className="space-y-3">
          {recalls.length === 0 ? <p className={ui.empty}>Chưa có đợt thu hồi nào liên quan cơ sở này.</p> : recalls.map((r) => {
            const plantEdit = r.isPlant && canRecall;
            return (
              <div key={r.id} className="space-y-2 rounded-lg border border-border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{r.recallNo}</span>
                  <Badge variant={r.status === 'OPEN' ? 'destructive' : 'secondary'}>{r.status === 'OPEN' ? 'Đang thu hồi' : 'Đã đóng'}</Badge>
                  <span>Lô {r.batch?.batchNo} · {r.batch?.product}</span>
                  <span className="text-muted-foreground">{r.classLabel}</span>
                </div>
                <div className="text-xs text-muted-foreground">{r.reason} · {r.initiatedBy} lúc {fmtDateTime(r.initiatedAt)} · khoá {r.quarantinedQty.toLocaleString('vi-VN')} ở xưởng · đã giao {r.dispatchedQty.toLocaleString('vi-VN')} · mã băm danh sách {r.manifestSha256.slice(0, 12)}</div>
                <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                  <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Nơi nhận</th><th className="text-right">Đã nhận</th><th className="text-right">Thu về</th><th>Kết quả</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
                  <tbody>
                    {r.lines.map((l) => {
                      const mayEdit = r.status === 'OPEN' && (plantEdit || (isMgr && l.counterpartyPropertyId === pid));
                      return (
                        <tr key={l.id} className="border-t border-border align-top">
                          <td className="py-1">{l.label}<div className="text-xs text-muted-foreground">{fmtDate(l.firstDeliveredOn)} đến {fmtDate(l.lastDeliveredOn)}</div></td>
                          <td className="text-right tabular-nums">{l.deliveredQty.toLocaleString('vi-VN')}</td>
                          <td className="text-right tabular-nums">{l.retrievedQty.toLocaleString('vi-VN')}</td>
                          <td className="whitespace-normal max-w-[14rem]">{l.statusLabel}{l.note && <div className="text-xs text-muted-foreground">{l.note}</div>}</td>
                          <td>{mayEdit && <RecallLineForm line={l} />}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></div>
                {r.status === 'OPEN' && plantEdit && <CloseRecall pid={pid} id={r.id} recallNo={r.recallNo} />}
                {r.status === 'CLOSED' && <div className="text-xs text-muted-foreground">Đóng bởi {r.closedBy}{r.closedAt && ` lúc ${fmtDateTime(r.closedAt)}`}: {r.closeNote}</div>}
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
