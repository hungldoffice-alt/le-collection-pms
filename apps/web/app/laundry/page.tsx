import { AddSheet } from '@/components/pms/add-sheet';
import { addDays, CLAIM_STATUS_LABEL, fmtDate, fmtDateTime, LAUNDRY_ORDER_STATUS_LABEL, VALET_CONDITION_LABEL, VALET_SERVICE_LABEL } from '@lc/shared';
import { EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Badge } from '@/components/ui/badge';
import { LinkTabs } from '@/components/ui/link-tabs';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { B2bDeliver, B2bOrderForm, ClaimActions, ClaimOpen, ClientForm, ClientToggle, ItemPhoto, OrderActions, SlaTimer, ValetIntakeForm } from './client';
import type { Batch, InHouse, LaundryClaim, LaundryClient, LaundryList, LaundryOrder } from './types';
import { ui } from '@/lib/ui';

const TABS = [
  { key: 'valet', label: 'Đồ giặt của khách', stream: 'GUEST_VALET_ITEMIZED' },
  { key: 'b2b', label: 'Khách sỉ', stream: 'EXTERNAL_B2B_CLIENT' },
  { key: 'chain', label: 'Đồ vải nội bộ', stream: 'CHAIN_INTERNAL_LINEN' },
  { key: 'claims', label: 'Khiếu nại', stream: '' },
] as const;
const STATUS_VARIANT: Record<string, 'outline' | 'info' | 'warning' | 'success' | 'secondary'> = { RECEIVED: 'outline', PROCESSING: 'info', READY: 'warning', DELIVERED: 'success', CANCELLED: 'secondary' };

/** Phase 154: xưởng giặt 3 luồng tách riêng: đồ vải nội bộ của chuỗi, đồ giặt của khách (kê từng món, hạn trả trong ngày), khách sỉ (ký nhận, khiếu nại) */
export default async function LaundryPage(
  props0: { searchParams: Promise<{ property?: string; tab?: string; status?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const global = me.roles.some((r) => r.propertyId === null);
  const mine = props.filter((p) => p.status !== 'CLOSED' && (global || me.roles.some((r) => r.propertyId === p.id)));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Tài khoản chưa được gán cơ sở nào" />;
  const at = (roles: string[]) => isAdmin || me.roles.some((r) => roles.includes(r.role) && (r.propertyId === null || r.propertyId === pid));
  const perm = (code: string) => isAdmin || !!me.perms?.some((x) => (x.propertyId === null || x.propertyId === pid) && x.codes.includes(code));
  const canPlant = at(['HOUSEKEEPING', 'STOREKEEPER', 'MANAGER']) && perm('IV.LAUNDRY');
  const canValet = at(['FRONT_OFFICE', 'HOUSEKEEPING', 'MANAGER']) && perm('HK.VALET');
  const canDecide = at(['MANAGER']) && perm('IV.LAUNDRY.CLAIM');
  const canSettle = at(['MANAGER', 'ACCOUNTANT']) && perm('IV.LAUNDRY.CLAIM');
  const isMgr = at(['MANAGER']);
  const tab = TABS.find((t) => t.key === searchParams.tab) ?? TABS[0];
  const status = searchParams.status === 'all' ? undefined : 'OPEN';
  const [list, claims, clients, guests, batches] = await Promise.all([
    tab.stream ? api<LaundryList>(`/properties/${pid}/laundry/orders?stream=${tab.stream}${status ? `&status=${status}` : ''}`) : api<LaundryList>(`/properties/${pid}/laundry/orders?status=OPEN`),
    tab.key === 'claims' ? api<LaundryClaim[]>(`/properties/${pid}/laundry/claims`).catch(() => [] as LaundryClaim[]) : Promise.resolve([] as LaundryClaim[]),
    tab.key === 'b2b' ? api<LaundryClient[]>(`/properties/${pid}/laundry/clients`).catch(() => [] as LaundryClient[]) : Promise.resolve([] as LaundryClient[]),
    tab.key === 'valet' && canValet ? api<InHouse[]>(`/properties/${pid}/laundry/in-house`).catch(() => [] as InHouse[]) : Promise.resolve([] as InHouse[]),
    canPlant && tab.key !== 'claims' ? api<Batch[]>(`/properties/${pid}/production-batches?plant=LAUNDRY&from=${addDays(new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10), -3)}`).catch(() => [] as Batch[]) : Promise.resolve([] as Batch[]),
  ]);
  const s = list.summary;
  const href = (k: string, extra = '') => `/laundry?property=${pid}&tab=${k}${extra}`;
  const plants = mine.filter((p) => p.id !== pid).map((p) => ({ id: p.id, name: p.name }));
  return (
    <div className="space-y-4">
      <PageHeader title="Phiếu giặt là" description={`Ba luồng tách riêng, không giặt chung mẻ. Đồ khách nhận trước ${list.sla.cutoff} trả trong ngày lúc ${list.sla.dueTime}, nhận sau trả ngày hôm sau; giặt nhanh trả sau ${list.sla.expressHours} giờ.`} />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/laundry?property=${id}&tab=${tab.key}`} />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label="Phiếu đang mở" value={s.open} />
        <Stat label="Đồ khách đang giặt" value={s.valetOpen} />
        <Stat label="Sắp tới hạn (≤ 1 giờ)" value={s.valetDueSoon} />
        <Stat label="Quá hạn trả" value={<span className={s.valetLate ? 'text-destructive' : ''}>{s.valetLate}</span>} />
        <Stat label="Khiếu nại chưa đóng" value={s.openClaims} />
      </div>
      <LinkTabs items={TABS.map((t) => ({ key: t.key, label: t.label, href: href(t.key) }))} active={tab.key} />
      {tab.key === 'valet' && canValet && <AddSheet variant="primary" label="Nhận đồ giặt của khách"><ValetIntakeForm pid={pid} guests={guests} plants={plants} /></AddSheet>}
      {tab.key === 'b2b' && (
        <section className="space-y-2">
          {canPlant && <B2bOrderForm pid={pid} clients={clients} />}
          <details className="rounded-lg border border-border p-3 text-sm">
            <summary className="cursor-pointer font-medium">Khách sỉ ({clients.length})</summary>
            <div className="mt-2 space-y-2">
              {canPlant && <AddSheet label="Thêm khách sỉ"><ClientForm pid={pid} /></AddSheet>}
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Mã</th><th>Tên</th><th>Mã số thuế</th><th>Liên hệ</th><th className="text-right">Hạn khiếu nại</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
                <tbody>
                  {clients.map((c) => (
                    <tr key={c.id} className="border-t border-border">
                      <td className="py-1">{c.code}</td><td>{c.name}{!c.isActive && <Badge variant="secondary" className="ml-2">Ngừng</Badge>}</td><td>{c.taxCode ?? ''}</td><td>{[c.contactName, c.phone].filter(Boolean).join(', ')}</td><td className="text-right">{c.claimDays} ngày</td>
                      <td className="text-right">{canPlant && <ClientToggle c={c} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </div>
          </details>
        </section>
      )}
      {tab.key === 'chain' && <p className="text-sm text-muted-foreground">Phiếu đồ vải nội bộ tự tạo khi xưởng xác nhận nhận chuyến trên trang Giao nhận đồ vải, và tự giao xong khi cơ sở gửi đếm nhận về. Ở đây xưởng gắn mẻ giặt để không trộn với đồ khách, khách sỉ.</p>}
      {tab.key !== 'claims' ? (
        <section className="space-y-2">
          <nav aria-label="Lọc phiếu" className="flex flex-wrap items-center gap-2 text-sm">
            <a aria-current={status ? undefined : 'page'} className={ui.chip} href={href(tab.key)}>Đang mở</a>
            <a aria-current={status ? 'page' : undefined} className={ui.chip} href={href(tab.key, '&status=all')}>Tất cả</a>
          </nav>
          {list.orders.length === 0 ? <p className={ui.empty}>Không có phiếu.</p> : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {list.orders.map((o) => <OrderRow key={o.id} o={o} batches={batches} canPlant={canPlant && o.plantPropertyId === pid} canValet={canValet} isMgr={isMgr} />)}
            </ul>
          )}
        </section>
      ) : (
        <ClaimsTable claims={claims} canDecide={canDecide} canSettle={canSettle} />
      )}
    </div>
  );
}

function OrderRow({ o, batches, canPlant, canValet, isMgr }: { o: LaundryOrder; batches: Batch[]; canPlant: boolean; canValet: boolean; isMgr: boolean }) {
  const open = !['DELIVERED', 'CANCELLED'].includes(o.status);
  return (
    <li className="space-y-2 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">
          {o.orderNo}
          {o.stream === 'GUEST_VALET_ITEMIZED' && <> · phòng {o.roomNumber ?? '-'} · {o.guestName}</>}
          {o.client && <> · {o.client.name}</>}
          {o.express && <Badge variant="gold" className="ml-2">Giặt nhanh</Badge>}
        </span>
        <span className="inline-flex items-center gap-2">
          {o.dueAt && open && o.minutesLeft !== null && <SlaTimer dueAt={o.dueAt} initial={o.minutesLeft} />}
          {o.slaBreachedAt && <Badge variant="destructive">Trả trễ</Badge>}
          <Badge variant={STATUS_VARIANT[o.status]}>{LAUNDRY_ORDER_STATUS_LABEL[o.status] ?? o.status}</Badge>
        </span>
      </div>
      <div className="text-xs text-muted-foreground">
        Nhận {fmtDateTime(o.receivedAt)} ({o.receivedBy}){o.dueAt ? ` · hạn trả ${fmtDateTime(o.dueAt)}` : ''}{o.batch ? ` · mẻ ${o.batch.batchNo}` : ''}{o.deliveredAt ? ` · giao ${fmtDateTime(o.deliveredAt)} (${o.deliveredBy})` : ''}{o.signoffName ? ` · người nhận ký: ${o.signoffName}` : ''}{o.cancelReason ? ` · huỷ: ${o.cancelReason}` : ''}{o.note ? ` · ${o.note}` : ''}
      </div>
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <tbody>
          {o.items.map((it) => (
            <tr key={it.id} className="border-t border-border/60 align-top">
              <td className="w-40 py-1 font-mono text-xs">{it.tag}</td>
              <td className="py-1">{it.description}{it.service ? <span className="text-xs text-muted-foreground"> · {VALET_SERVICE_LABEL[it.service as keyof typeof VALET_SERVICE_LABEL] ?? it.service}</span> : null}
                {it.conditionCode && it.conditionCode !== 'GOOD' && <div className="max-w-[18rem] whitespace-normal text-xs text-warning">{VALET_CONDITION_LABEL[it.conditionCode as keyof typeof VALET_CONDITION_LABEL]}{it.conditionNote ? `: ${it.conditionNote}` : ''}</div>}</td>
              <td className="w-20 text-right tabular-nums">{it.quantity}{it.deliveredQty !== null ? <div className="text-xs text-muted-foreground">giao {it.deliveredQty}{it.damagedQty ? `, hỏng ${it.damagedQty}` : ''}</div> : null}</td>
              <td className="w-28 text-right">{it.unitPrice !== '0' ? <Money value={it.unitPrice} /> : ''}</td>
              <td className="w-40 text-right">
                {it.photoMediaId && <a className="mr-2 text-xs underline" href={`/laundry/photo?id=${o.id}&media=${it.photoMediaId}`} target="_blank" rel="noreferrer">Ảnh</a>}
                {o.stream === 'GUEST_VALET_ITEMIZED' && (o.status === 'RECEIVED' || (!it.photoMediaId && open)) && (canValet || canPlant) && <ItemPhoto orderId={o.id} itemId={it.id} has={!!it.photoMediaId} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {o.signoffMediaId && <a className={`${ui.link} -ml-2`} href={`/laundry/photo?id=${o.id}&media=${o.signoffMediaId}`} target="_blank" rel="noreferrer">Xem chữ ký nhận</a>}
      {o.claims.length > 0 && <div className="text-xs text-muted-foreground">Khiếu nại: {o.claims.map((c) => `${c.claimNo} (${CLAIM_STATUS_LABEL[c.status] ?? c.status})`).join(', ')}</div>}
      <div className="flex flex-wrap items-center gap-2">
        <OrderActions o={o} batches={batches} canPlant={canPlant} canValet={canValet} isMgr={isMgr} />
        {o.stream === 'EXTERNAL_B2B_CLIENT' && o.status === 'READY' && canPlant && <B2bDeliver o={o} />}
        {o.status === 'DELIVERED' && o.stream !== 'CHAIN_INTERNAL_LINEN' && (canPlant || canValet) && <ClaimOpen o={o} />}
      </div>
    </li>
  );
}

function ClaimsTable({ claims, canDecide, canSettle }: { claims: LaundryClaim[]; canDecide: boolean; canSettle: boolean }) {
  if (!claims.length) return <p className={ui.empty}>Chưa có khiếu nại.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Số</th><th>Phiếu</th><th>Nội dung</th><th className="text-right">Yêu cầu</th><th>Trạng thái</th><th className="text-right">Bồi thường</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
        <tbody>
          {claims.map((c) => (
            <tr key={c.id} className="border-t border-border align-top">
              <td className="whitespace-nowrap py-1.5">{c.claimNo}<div className="text-xs text-muted-foreground">{fmtDate(c.openedAt.slice(0, 10))}{c.source === 'AUTO' ? ' · tự mở khi giao' : ''}</div></td>
              <td className="whitespace-nowrap">{c.order?.orderNo}<div className="text-xs text-muted-foreground">{c.order?.client?.name ?? (c.order?.roomNumber ? `phòng ${c.order.roomNumber}` : '')}</div></td>
              <td className="max-w-[20rem] whitespace-normal">{c.quantity} · {c.description}{c.decisionNote && <div className="text-xs text-muted-foreground">Quyết định: {c.decisionNote} ({c.decidedBy})</div>}</td>
              <td className="text-right"><Money value={c.amountClaimed} /></td>
              <td><Badge variant={c.status === 'OPEN' ? 'warning' : c.status === 'REJECTED' ? 'secondary' : c.status === 'SETTLED' ? 'success' : 'info'}>{CLAIM_STATUS_LABEL[c.status] ?? c.status}</Badge>{c.settlementRef && <div className="text-xs text-muted-foreground">{c.settlementRef}</div>}</td>
              <td className="text-right">{c.amountAccepted ? <Money value={c.amountAccepted} /> : ''}</td>
              <td><ClaimActions c={c} canDecide={canDecide} canSettle={canSettle} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
