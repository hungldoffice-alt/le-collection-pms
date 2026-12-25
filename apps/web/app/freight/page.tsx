import {
  ALLOCATION_LABEL, CLAIM_SETTLE_LABEL, fmtDate, fmtDateTime, FREIGHT_HUB_LABEL, FREIGHT_MODE_LABEL, LIABLE_LABEL, PACKAGING_KIND_LABEL, PACKAGING_MOVE_LABEL, SHIPMENT_STATUS_LABEL, VARIANCE_LABEL,
} from '@lc/shared';
import Link from 'next/link';
import { EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Badge } from '@/components/ui/badge';
import { LinkTabs } from '@/components/ui/link-tabs';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import {
  AddOrderButton, ArriveButton, CancelShipment, CreateShipment, DepartForm, EtaForm, LineEditor, PackagingMoveForm, PackagingTypeForm, SettleClaimForm, SettleReturnForm, ShipmentEditor,
  TogglePackagingType, UnloadForm,
} from './client';
import type { Candidate, ClaimRow, PackagingBoard, ShipmentRow, ShipmentView, SupplierLite, TransitLedger } from './types';

const L = <T extends string>(m: Record<T, string>, k: string | null | undefined) => (k ? m[k as T] ?? k : '—');
const STATUS_VARIANT: Record<string, 'info' | 'warning' | 'secondary' | 'success' | 'outline'> = { DRAFT: 'outline', DEPARTED: 'info', ARRIVED: 'warning', CLOSED: 'success', CANCELLED: 'secondary' };
const TABS = [
  { key: 'shipments', label: 'Lô hàng' },
  { key: 'transit', label: 'Hàng đi đường' },
  { key: 'claims', label: 'Phiếu đòi tiền' },
  { key: 'packaging', label: 'Vỏ bao bì' },
] as const;
type Tab = (typeof TABS)[number]['key'];
const VIEW = ['STOREKEEPER', 'ACCOUNTANT', 'MANAGER'];

/**
 * Phase 173–176: hàng từ đất liền ra đảo. Gom nhiều đơn mua thành một lô và chia cước, phí cảng vào giá nhập; từ lúc tàu chạy đến lúc dỡ hàng giá trị nằm ở TK 151
 * hàng mua đang đi đường; dỡ hàng đếm đủ / thiếu / hỏng, phần thiếu hỏng thành phiếu đòi tiền nhà xe hoặc nhà cung cấp; vỏ pallet, phuy có ký quỹ gửi trả đất liền.
 */
export default async function FreightPage(
  props0: { searchParams: Promise<{ property?: string; tab?: string; s?: string; view?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const at = (roles: string[], pid: string) => isAdmin || me.roles.some((r) => roles.includes(r.role) && (r.propertyId === null || r.propertyId === pid));
  const perm = (code: string, pid: string) => isAdmin || !!me.perms?.some((x) => (x.propertyId === null || x.propertyId === pid) && x.codes.includes(code));
  const mine = props.filter((p) => p.status !== 'CLOSED' && at(VIEW, p.id));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Trang hàng ra đảo dành cho thủ kho, kế toán, quản lý" />;
  const name = (id: string) => props.find((p) => p.id === id)?.shortName ?? props.find((p) => p.id === id)?.name ?? id;
  const tab: Tab = (TABS.find((t) => t.key === searchParams.tab)?.key ?? 'shipments') as Tab;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const all = searchParams.view === 'all';
  const href = (q: Record<string, string | undefined>) => `/freight?${new URLSearchParams(Object.entries({ property: pid, tab, ...q }).filter((e): e is [string, string] => !!e[1])).toString()}`;
  const sel = searchParams.s && /^[0-9a-f-]{36}$/.test(searchParams.s) ? searchParams.s : null;
  const canFreight = perm('PC.FREIGHT', pid);

  const [shipments, detail, ledger, claims, pack, suppliers] = await Promise.all([
    tab === 'shipments' ? api<ShipmentRow[]>(`/freight/shipments${all ? '?view=all' : ''}`).catch(() => null) : Promise.resolve(null),
    tab === 'shipments' && sel ? api<ShipmentView>(`/freight/shipments/${sel}`).catch(() => null) : Promise.resolve(null),
    tab === 'transit' ? api<TransitLedger>(`/freight/in-transit?propertyId=${encodeURIComponent(pid)}`).catch(() => null) : Promise.resolve(null),
    tab === 'claims' ? api<ClaimRow[]>(`/freight/claims?propertyId=${encodeURIComponent(pid)}${all ? '&view=all' : ''}`).catch(() => null) : Promise.resolve(null),
    tab === 'packaging' ? api<PackagingBoard>(`/properties/${pid}/packaging`).catch(() => null) : Promise.resolve(null),
    (tab === 'shipments' && canFreight) || (tab === 'packaging' && perm('IV.PACKAGING', pid)) ? api<SupplierLite[]>('/accounting/suppliers').catch(() => [] as SupplierLite[]) : Promise.resolve([] as SupplierLite[]),
  ]);
  const candidates = detail?.status === 'DRAFT' && canFreight ? await api<Candidate[]>(`/freight/shipments/${detail.id}/candidates`).catch(() => [] as Candidate[]) : [];
  const rows = (shipments ?? []).filter((s) => s.propertyId === pid || s.properties.includes(pid));

  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader title="Hàng ra đảo" description="Gom đơn mua từ đất liền thành lô, chia cước và phí cảng vào giá nhập, theo dõi hàng đang đi đường đến lúc dỡ ở đảo, đòi tiền hàng thiếu hỏng và thu hồi ký quỹ vỏ pallet, phuy." />
      <PropertyChips items={mine.map((p) => ({ id: p.id, name: p.name }))} active={pid} href={(id) => `/freight?property=${id}&tab=${tab}`} />
      <LinkTabs items={TABS.map((t) => ({ key: t.key, label: t.label, href: `/freight?property=${pid}&tab=${t.key}` }))} active={tab} />

      {tab === 'shipments' && (!shipments ? <EmptyState title="Không đọc được danh sách lô hàng" /> : (
        <div className="space-y-5">
          {detail && <ShipmentDetail s={detail} pid={pid} today={today} name={name} carriers={suppliers} candidates={candidates} canFreight={canFreight} canReceive={perm('PC.RECEIVE', pid)} back={href({ s: undefined })} />}
          <section className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-base font-semibold">Lô hàng có hàng của {name(pid)}</h2>
              <Link className="text-sm underline" href={href({ view: all ? undefined : 'all', s: sel ?? undefined })}>{all ? 'Chỉ xem lô đang mở' : 'Xem cả lô đã dỡ xong, đã huỷ'}</Link>
            </div>
            {!rows.length ? <p className="text-sm text-muted-foreground">Chưa có lô hàng nào.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                  <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Lô</th><th>Trạng thái</th><th>Tuyến</th><th>Nhà xe</th><th className="text-right">Đơn</th><th>Cơ sở</th><th className="text-right">Tiền hàng</th><th className="text-right">Cước, phí</th><th>Giờ đến</th><th className="text-right">Đã dỡ</th></tr></thead>
                  <tbody>
                    {rows.map((s) => (
                      <tr key={s.id} className={cn('border-t border-border', s.id === sel && 'bg-muted/50', s.delayed && 'bg-destructive/5')}>
                        <td className="py-1.5"><Link className="underline" href={href({ s: s.id, view: all ? 'all' : undefined })}>{s.code}</Link></td>
                        <td className="whitespace-nowrap"><Badge variant={STATUS_VARIANT[s.status] ?? 'outline'}>{L(SHIPMENT_STATUS_LABEL, s.status)}</Badge>{s.delayed && <Badge variant="destructive" className="ml-1">Trễ {s.delayHours} giờ</Badge>}</td>
                        <td className="whitespace-nowrap">{L(FREIGHT_HUB_LABEL, s.originHub)}, {L(FREIGHT_MODE_LABEL, s.mode)}</td>
                        <td className="max-w-[10rem] truncate">{s.carrier ?? '—'}</td>
                        <td className="text-right tabular-nums">{s.orders}</td>
                        <td className="text-xs">{s.properties.map(name).join(', ') || '—'}</td>
                        <td className="text-right"><Money value={s.goodsValue} /></td>
                        <td className="text-right"><Money value={s.fees} /></td>
                        <td className="whitespace-nowrap">{s.arrivedAt ? `Cập ${fmtDateTime(s.arrivedAt)}` : s.eta ? fmtDateTime(s.eta) : s.plannedDeparture ? `Chạy ${fmtDate(s.plannedDeparture)}` : '—'}{s.etaRevisions > 0 && <span className="ml-1 text-xs text-muted-foreground">(dời {s.etaRevisions} lần)</span>}</td>
                        <td className="text-right tabular-nums">{s.unloaded}/{s.lineCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {canFreight && (
            <section className="space-y-2 rounded-md border border-border p-3">
              <h2 className="text-base font-semibold">Tạo lô hàng mới</h2>
              <CreateShipment pid={pid} carriers={suppliers} today={today} />
              <p className="text-xs text-muted-foreground">Nhà xe, hãng tàu khai trong danh mục nhà cung cấp để ghi công nợ cước. Một lô có thể gom đơn của nhiều cơ sở; cơ sở tạo lô chịu thuế GTGT trên cước.</p>
            </section>
          )}
        </div>
      ))}

      {tab === 'transit' && (!ledger ? <EmptyState title="Không đọc được sổ hàng đi đường" /> : (
        <section className="space-y-4">
          {(() => {
            const p = ledger.properties.find((x) => x.propertyId === pid);
            const ships = p?.shipments ?? [];
            return (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Stat label="Hàng đang đi đường (sổ chi tiết)" value={<Money value={p?.subledger ?? '0'} />} />
                  <Stat label="Số dư TK 151 trên sổ cái" value={<Money value={p?.gl151 ?? '0'} />} />
                  <Stat label="Chênh lệch" value={<Money value={p?.difference ?? '0'} className={p && p.difference !== '0' ? 'text-destructive' : 'text-success'} />} />
                  <Stat label="Lô trễ giờ đến" value={<span className={ships.some((s) => s.delayed) ? 'text-destructive' : undefined}>{ships.filter((s) => s.delayed).length}</span>} />
                </div>
                <p className="text-xs text-muted-foreground">Giờ đến dự kiến: giờ đã khai trên lô, không khai thì ngày tàu chạy cộng {ledger.leadDays} ngày. Báo trễ khi quá giờ đến {ledger.graceHours} giờ mà chưa cập cảng. Chênh lệch khác 0 khi có bút toán tay vào TK 151: kế toán kiểm lại.</p>
                {!ships.length ? <p className="text-sm text-muted-foreground">Không có hàng đang đi đường.</p> : ships.map((s) => (
                  <div key={s.id} className={cn('space-y-1 rounded-md border border-border p-3', s.delayed && 'border-destructive/40')}>
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <Link className="font-medium underline" href={`/freight?property=${pid}&tab=shipments&s=${s.id}`}>{s.code}</Link>
                      <Badge variant={STATUS_VARIANT[s.status] ?? 'outline'}>{L(SHIPMENT_STATUS_LABEL, s.status)}</Badge>
                      {s.delayed && <Badge variant="destructive">Trễ {s.delayHours} giờ</Badge>}
                      <span className="text-muted-foreground">{L(FREIGHT_HUB_LABEL, s.originHub)}, {s.carrier ?? '—'}, chạy {s.departedOn ? fmtDate(s.departedOn) : '—'} ({s.ageDays} ngày), {s.arrivedAt ? `cập cảng ${fmtDateTime(s.arrivedAt)}` : `đến dự kiến ${s.eta ? fmtDateTime(s.eta) : '—'}`}</span>
                      <span className="ml-auto">Hàng <Money value={s.goods} /> + cước <Money value={s.freight} /></span>
                    </div>
<div className="overflow-x-auto">
                    <table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                      <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Đơn</th><th>Nhà cung cấp</th><th>Hàng</th><th className="text-right">Số lượng</th><th className="text-right">Tiền hàng</th><th className="text-right">Cước phân bổ</th></tr></thead>
                      <tbody>{s.lines.map((l) => <tr key={l.id} className="border-t border-border"><td className="py-1">{l.orderNo}</td><td>{l.supplier}</td><td>{l.item}</td><td className="text-right tabular-nums">{l.qty} {l.unit}</td><td className="text-right"><Money value={l.goods} /></td><td className="text-right"><Money value={l.freight} /></td></tr>)}</tbody>
                    </table>
                    </div>
                  </div>
                ))}
              </>
            );
          })()}
        </section>
      ))}

      {tab === 'claims' && (!claims ? <EmptyState title="Không đọc được phiếu đòi tiền" /> : (
        <section className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Phiếu chưa tất toán" value={claims.filter((c) => c.status === 'OPEN').length} />
            <Stat label="Còn phải đòi" value={<Money value={String(claims.reduce((a, c) => a + BigInt(c.outstanding), 0n))} />} />
          </div>
          <Link className="text-sm underline" href={href({ view: all ? undefined : 'all' })}>{all ? 'Chỉ xem phiếu chưa tất toán' : 'Xem cả phiếu đã tất toán'}</Link>
          {!claims.length ? <p className="text-sm text-muted-foreground">Không có phiếu đòi tiền.</p> : claims.map((c) => (
            <div key={c.id} className="space-y-2 rounded-md border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{c.claimNo}</span>
                <Badge variant={c.status === 'OPEN' ? 'warning' : 'success'}>{c.status === 'OPEN' ? 'Chưa tất toán' : 'Đã tất toán'}</Badge>
                <span>{L(LIABLE_LABEL, c.partyType)}: {c.supplier}</span>
                <span className="text-muted-foreground">lô {c.shipment}, lập {fmtDateTime(c.createdAt)} ({c.createdBy})</span>
                <span className="ml-auto">Đòi <Money value={c.amount} />, còn <Money value={c.outstanding} className="font-medium" /></span>
              </div>
              <ul className="list-disc pl-5 text-xs">
                {c.lines.map((l, i) => <li key={i}>{L(VARIANCE_LABEL, l.kind)}: {l.qty} {l.unit} {l.item} (đơn {l.orderNo}), <Money value={l.value} /> ₫. {l.note}{l.photoIds.length > 0 && <span className="text-muted-foreground"> ({l.photoIds.length} ảnh)</span>}</li>)}
              </ul>
              {c.settlements.length > 0 && <ul className="text-xs text-muted-foreground">{c.settlements.map((x, i) => <li key={i}>{L(CLAIM_SETTLE_LABEL, x.kind)} <Money value={x.amount} /> ₫, {x.createdBy}, {fmtDateTime(x.createdAt)}{x.reason && `: ${x.reason}`}</li>)}</ul>}
              {c.status === 'OPEN' && perm('PC.FREIGHT.CLAIM', c.propertyId) && <SettleClaimForm c={c} />}
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Phiếu đòi tiền ghi Nợ TK 1388 bên phải bồi thường, Có TK 151: hàng thiếu hỏng không vào kho nên giá vốn hàng nhập không bị đội lên. Trừ vào tiền phải trả khi bên đó còn công nợ; xoá vào TK 811 khi không đòi được.</p>
        </section>
      ))}

      {tab === 'packaging' && (!pack ? <EmptyState title="Không đọc được sổ vỏ bao bì" /> : (
        <section className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Vỏ đang giữ" value={pack.types.reduce((a, t) => a + t.onHand, 0)} />
            <Stat label="Vỏ đang trên đường trả" value={pack.types.reduce((a, t) => a + t.inReturn, 0)} />
            <Stat label="Ký quỹ TK 244" value={<Money value={String(pack.types.reduce((a, t) => a + BigInt(t.deposit), 0n))} />} />
            <Stat label={`Giữ quá ${pack.returnDays} ngày`} value={<span className={pack.types.some((t) => t.overdue) ? 'text-warning' : undefined}>{pack.types.filter((t) => t.overdue).length} loại</span>} />
          </div>
          {pack.types.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Loại vỏ</th><th>Nhà cung cấp</th><th className="text-right">Ký quỹ / vỏ</th><th className="text-right">Đang giữ</th><th className="text-right">Đang trả</th><th className="text-right">Đã hoàn</th><th className="text-right">Bị từ chối</th><th className="text-right">Mất</th><th className="text-right">Ký quỹ còn</th><th>Giữ lâu nhất</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
                <tbody>{pack.types.map((t) => (
                  <tr key={t.typeId} className={cn('border-t border-border', t.overdue && 'bg-warning/5', !t.isActive && 'opacity-60')}>
                    <td className="py-1.5">{t.code}: {t.name} <span className="text-xs text-muted-foreground">({L(PACKAGING_KIND_LABEL, t.kind)})</span></td>
                    <td>{t.supplier}</td>
                    <td className="text-right"><Money value={t.depositPerUnit} /></td>
                    <td className="text-right tabular-nums">{t.onHand}</td><td className="text-right tabular-nums">{t.inReturn}</td><td className="text-right tabular-nums">{t.credited}</td><td className="text-right tabular-nums">{t.rejected}</td><td className="text-right tabular-nums">{t.lost}</td>
                    <td className="text-right"><Money value={t.deposit} /></td>
                    <td className="whitespace-nowrap">{t.oldestHeld ? fmtDate(t.oldestHeld) : '—'}{t.overdue && <Badge variant="warning" className="ml-1">Quá hạn trả</Badge>}</td>
                    <td className="text-right">{perm('IV.PACKAGING', pid) && <TogglePackagingType id={t.typeId} isActive={t.isActive} />}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {perm('IV.PACKAGING', pid) && <div className="rounded-md border border-border p-3"><PackagingMoveForm pid={pid} types={pack.types} today={today} canLoss={perm('IV.PACKAGING.SETTLE', pid)} /></div>}
          <div className="space-y-2">
            <h2 className="text-base font-semibold">Chuyến gửi trả</h2>
            {!pack.returns.length ? <p className="text-sm text-muted-foreground">Chưa gửi trả vỏ nào.</p> : (
              <div className="overflow-x-auto">
              <table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Số</th><th>Ngày gửi</th><th>Loại vỏ</th><th className="text-right">Số vỏ</th><th className="text-right">Ký quỹ</th><th>Vận chuyển</th><th>Kết quả</th></tr></thead>
                <tbody>{pack.returns.map((r) => (
                  <tr key={r.id} className="border-t border-border align-top">
                    <td className="py-1.5">{r.returnNo}</td><td className="whitespace-nowrap">{fmtDate(r.dispatchedOn)}</td><td>{r.type}<div className="text-xs text-muted-foreground">{r.supplier}</div></td>
                    <td className="text-right tabular-nums">{r.qty}</td><td className="text-right"><Money value={r.amount} /></td>
                    <td className="text-xs">{[r.carrierName, r.waybill].filter(Boolean).join(', ') || '—'}</td>
                    <td>{r.status === 'SETTLED' ? <span className="text-xs">Nhận lại {r.creditedQty}, từ chối {r.rejectedQty}{r.settleKind === 'BANK' ? ', chuyển khoản' : ', trừ công nợ'}{r.settledAt && `, ${fmtDateTime(r.settledAt)}`}</span> : perm('IV.PACKAGING.SETTLE', pid) ? <SettleReturnForm r={r} /> : <Badge variant="info">Chờ nhà cung cấp hoàn</Badge>}</td>
                  </tr>
                ))}</tbody>
              </table>
              </div>
            )}
          </div>
          {pack.moves.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium">Lịch sử nhận, trả, mất vỏ</summary>
              <div className="mt-2 overflow-x-auto"><table className="w-full [&_td]:px-2 [&_th]:px-2">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Ngày</th><th>Loại vỏ</th><th>Việc</th><th className="text-right">Số vỏ</th><th className="text-right">Ký quỹ</th><th>Chứng từ, ghi chú</th><th>Người ghi</th></tr></thead>
                <tbody>{pack.moves.map((m) => <tr key={m.id} className="border-t border-border"><td className="py-1">{fmtDate(m.moveDate)}</td><td>{pack.types.find((t) => t.typeId === m.typeId)?.code ?? '—'}</td><td>{L(PACKAGING_MOVE_LABEL, m.kind)}</td><td className="text-right tabular-nums">{m.qty}</td><td className="text-right"><Money value={m.amount} /></td><td className="text-xs">{[m.ref, m.note].filter(Boolean).join(': ') || '—'}</td><td className="text-xs">{m.createdBy}</td></tr>)}</tbody>
              </table></div>
            </details>
          )}
          {perm('IV.PACKAGING', pid) && (
            <section className="space-y-2 rounded-md border border-border p-3">
              <h2 className="text-base font-semibold">Thêm loại vỏ</h2>
              <PackagingTypeForm suppliers={suppliers} />
              <p className="text-xs text-muted-foreground">Danh mục loại vỏ dùng chung các cơ sở. Nhận vỏ có ký quỹ ghi Nợ TK 244, Có TK 331 nhà cung cấp; nhà cung cấp hoàn thì trừ công nợ hoặc chuyển khoản về; vỏ bị từ chối hoặc mất ghi TK 811. Bình nước 20 lít cho khách mượn theo dõi ở Xưởng giặt, nước, vỏ bình.</p>
            </section>
          )}
        </section>
      ))}
    </div>
  );
}

function ShipmentDetail({ s, pid, today, name, carriers, candidates, canFreight, canReceive, back }: {
  s: ShipmentView; pid: string; today: string; name: (id: string) => string; carriers: { id: string; code: string; name: string; isActive: boolean }[]; candidates: Candidate[]; canFreight: boolean; canReceive: boolean; back: string;
}) {
  const draft = s.status === 'DRAFT';
  const goods = s.lines.reduce((a, l) => a + BigInt(l.goodsValue), 0n);
  const freight = s.lines.reduce((a, l) => a + BigInt(l.freightAlloc), 0n);
  const mineToUnload = s.lines.some((l) => l.propertyId === pid && !l.unloadedAt);
  return (
    <section className="space-y-3 rounded-md border border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold">Lô {s.code}</h2>
        <Badge variant={STATUS_VARIANT[s.status] ?? 'outline'}>{L(SHIPMENT_STATUS_LABEL, s.status)}</Badge>
        {s.delayed && <Badge variant="destructive">Trễ {s.delayHours} giờ</Badge>}
        <Link href={back} className="ml-auto text-sm underline">Đóng</Link>
      </div>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div><dt className="inline text-muted-foreground">Tuyến: </dt><dd className="inline">{L(FREIGHT_HUB_LABEL, s.originHub)} ra Phú Quốc, {L(FREIGHT_MODE_LABEL, s.mode)}{s.vesselRef && `, ${s.vesselRef}`}</dd></div>
        <div><dt className="inline text-muted-foreground">Nhà xe, hãng tàu: </dt><dd className="inline">{s.carrier ?? 'Chưa chọn'}</dd></div>
        <div><dt className="inline text-muted-foreground">Chia cước: </dt><dd className="inline">{L(ALLOCATION_LABEL, s.allocationMethod)}</dd></div>
        <div><dt className="inline text-muted-foreground">Cơ sở tạo lô: </dt><dd className="inline">{name(s.propertyId)} ({s.createdBy})</dd></div>
        {s.departedOn && <div><dt className="inline text-muted-foreground">Tàu chạy: </dt><dd className="inline">{fmtDate(s.departedOn)} ({s.departedBy})</dd></div>}
        <div><dt className="inline text-muted-foreground">Giờ đến: </dt><dd className="inline">{s.arrivedAt ? `đã cập cảng ${fmtDateTime(s.arrivedAt)}` : s.eta ? `dự kiến ${fmtDateTime(s.eta)}` : '—'}{s.etaRevisions > 0 && ` (dời ${s.etaRevisions} lần: ${s.etaNote ?? ''})`}</dd></div>
        <div><dt className="inline text-muted-foreground">Cước và phí: </dt><dd className="inline"><Money value={String(BigInt(s.freightFee) + BigInt(s.portFee) + BigInt(s.otherFee))} /> ₫{s.feeVat !== '0' && <>, thuế GTGT <Money value={s.feeVat} /> ₫ (hoá đơn {s.feeInvoiceSerial} số {s.feeInvoiceNo})</>}</dd></div>
        {s.cancelReason && <div><dt className="inline text-muted-foreground">Lý do huỷ: </dt><dd className="inline">{s.cancelReason}</dd></div>}
      </dl>

      {draft && canFreight && <details className="rounded-md border border-border p-3" open={!s.lines.length}><summary className="cursor-pointer text-sm font-medium">Sửa nhà xe, cước, phí, giờ đến</summary><div className="mt-2"><ShipmentEditor s={s} carriers={carriers} /></div></details>}

      <div className="space-y-1">
        <h3 className="text-sm font-semibold">Hàng trên lô {draft && <span className="font-normal text-muted-foreground">(giá trị, cước xem trước theo cách chia đang chọn)</span>}</h3>
        {!s.lines.length ? <p className="text-sm text-muted-foreground">Chưa xếp đơn nào.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Đơn</th><th>Cơ sở</th><th>Hàng</th><th className="text-right">{draft ? 'Xếp, kg, kiện' : 'Số xếp'}</th><th className="text-right">Đơn giá</th><th className="text-right">Tiền hàng</th><th className="text-right">Cước phân bổ</th><th>Dỡ hàng</th></tr></thead>
              <tbody>
                {s.lines.map((l) => (
                  <tr key={l.id} className="border-t border-border align-top">
                    <td className="py-1.5">{l.orderNo}<div className="text-xs text-muted-foreground">{l.supplier}</div></td>
                    <td className="text-xs">{name(l.propertyId)}</td>
                    <td>{l.itemCode} {l.itemName}</td>
                    <td className="text-right">{draft && canFreight ? <LineEditor line={l} method={s.allocationMethod} /> : <span className="tabular-nums">{l.loadedQty} {l.unit}{l.weightKg && <span className="text-xs text-muted-foreground">, {l.weightKg} kg</span>}</span>}</td>
                    <td className="text-right"><Money value={l.unitPrice} /></td>
                    <td className="text-right"><Money value={l.goodsValue} /></td>
                    <td className="text-right"><Money value={l.freightAlloc} /></td>
                    <td className="text-xs">{l.unloadedAt ? <>Đủ {l.goodQty}{l.shortQty !== '0' && `, thiếu ${l.shortQty}`}{l.damagedQty !== '0' && `, hỏng ${l.damagedQty}`}{l.claims.length > 0 && <div className="text-muted-foreground">{l.claims.map((c) => c.claimNo).join(', ')}</div>}</> : '—'}</td>
                  </tr>
                ))}
                <tr className="border-t border-border font-medium"><td className="py-1.5" colSpan={5}>Cộng</td><td className="text-right"><Money value={String(goods)} /></td><td className="text-right"><Money value={String(freight)} /></td><td /></tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {draft && canFreight && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Đơn mua còn hàng chưa xếp</h3>
          {!candidates.length ? <p className="text-sm text-muted-foreground">Không còn đơn mua mở có hàng chưa xếp lên lô nào.</p> : (
            <ul className="space-y-1 text-sm">
              {candidates.map((o) => (
                <li key={o.orderId} className="flex flex-wrap items-start gap-2 border-t border-border py-1.5">
                  <div className="min-w-[14rem] flex-1"><span className="font-medium">{o.orderNo}</span> <span className="text-muted-foreground">{o.supplier}, {name(o.propertyId)}{o.expectedDate && `, hẹn giao ${fmtDate(o.expectedDate)}`}</span><div className="text-xs">{o.lines.map((l) => `${l.item}: còn ${l.remaining} ${l.unit}`).join('; ')}</div></div>
                  <AddOrderButton shipmentId={s.id} orderId={o.orderId} label={o.orderNo} />
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-start gap-4 border-t border-border pt-3">
            <DepartForm s={s} today={today} />
            <CancelShipment id={s.id} code={s.code} />
          </div>
        </div>
      )}

      {s.status === 'DEPARTED' && (canFreight || canReceive) && (
        <div className="flex flex-wrap items-end gap-4 border-t border-border pt-3">
          {canFreight && <EtaForm s={s} />}
          <ArriveButton id={s.id} code={s.code} />
        </div>
      )}

      {(s.status === 'DEPARTED' || s.status === 'ARRIVED') && canReceive && mineToUnload && (
        <div className="space-y-2 border-t border-border pt-3">
          <h3 className="text-sm font-semibold">Dỡ hàng tại {name(pid)}</h3>
          <UnloadForm s={s} pid={pid} today={today} />
        </div>
      )}

      {s.claims.length > 0 && (
        <div className="space-y-1 border-t border-border pt-3 text-sm">
          <h3 className="font-semibold">Phiếu đòi tiền của lô</h3>
          <ul>{s.claims.map((c) => <li key={c.id}>{c.claimNo}: {L(LIABLE_LABEL, c.partyType)} {c.supplier}, <Money value={c.amount} /> ₫, đã tất toán <Money value={c.settled} /> ₫ <Badge variant={c.status === 'OPEN' ? 'warning' : 'success'}>{c.status === 'OPEN' ? 'Chưa tất toán' : 'Đã tất toán'}</Badge></li>)}</ul>
        </div>
      )}
    </section>
  );
}
