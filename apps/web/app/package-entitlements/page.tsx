import { FilterForm } from '@/components/pms/filter-form';
import Link from 'next/link';
import { DEPARTMENTS, ENTITLEMENT_STATUS_LABEL, fmtDate, fmtDateTime, type EntitlementStatus } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Badge } from '@/components/ui/badge';
import { LinkTabs } from '@/components/ui/link-tabs';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { EntitlementActions } from './client';

type Item = {
  id: string; seq: number; name: string; department: string; netAmount: string; status: EntitlementStatus; statusLabel: string; validUntil: string; expiredNow: boolean;
  sellingPropertyId: string; sellingPropertyName: string; deliveryPropertyId: string; deliveryPropertyName: string; reservationCode: string; guestName: string | null; checkIn: string; checkOut: string;
  redeemedAt: string | null; redeemedBy: string | null; reference: string | null; voidedAt: string | null; voidReason: string | null;
};
type List = { side: 'DELIVERY' | 'SELLING'; businessDate: string; items: Item[]; totals: { open: string; redeemed: string; expired: string; void: string; openCount: number } };
type Flows = { month: string; total: string; flows: { sellingPropertyId: string; deliveryPropertyId: string; department: string; count: number; amount: string }[] };
const VARIANT: Record<EntitlementStatus, 'info' | 'success' | 'secondary' | 'outline'> = { OPEN: 'info', REDEEMED: 'success', EXPIRED: 'secondary', VOID: 'outline' };
const ROLES = ['ADMIN', 'MANAGER', 'FRONT_OFFICE', 'SPA', 'FNB', 'ACCOUNTANT'];

/**
 * Phase 143: gói liên cơ sở (phòng ở cơ sở này + spa / ăn uống / đưa đón ở cơ sở anh em cùng công ty). Kiểm toán đêm cơ sở bán sinh
 * lượt dùng; cơ sở phục vụ ghi đã phục vụ thì doanh thu phần đó chuyển sang cơ sở phục vụ; quá hạn không dùng thì ở lại cơ sở bán.
 */
export default async function PackageEntitlementsPage(
  props0: { searchParams: Promise<{ property?: string; side?: string; status?: string; q?: string }> }
) {
  const sp = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const ok = (pid: string) => me.roles.some((r) => ROLES.includes(r.role) && (r.propertyId === null || r.propertyId === pid));
  const mine = props.filter((p) => ok(p.id));
  const pid = mine.find((p) => p.id === sp.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Dành cho lễ tân, spa, nhà hàng, kế toán và quản lý" />;
  const side = sp.side === 'SELLING' ? 'SELLING' : 'DELIVERY';
  const status = sp.status && Object.keys(ENTITLEMENT_STATUS_LABEL).includes(sp.status) ? sp.status : '';
  const q = new URLSearchParams({ side, ...(status ? { status } : {}), ...(sp.q?.trim() ? { q: sp.q.trim() } : {}) });
  const month = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
  const [list, flows] = await Promise.all([api<List>(`/properties/${pid}/package-entitlements?${q}`), api<Flows>(`/package-entitlements/flows?month=${month}`).catch(() => null)]);
  const canRedeem = side === 'DELIVERY' && hasPermAt(me, 'POS.PACKAGE.REDEEM', pid);
  const isMgr = me.roles.some((r) => r.role === 'ADMIN' || (r.role === 'MANAGER' && (r.propertyId === null || r.propertyId === pid)));
  const name = (id: string) => props.find((p) => p.id === id)?.name ?? id;
  return (
    <div className="max-w-6xl space-y-4">
      <PageHeader title="Gói liên cơ sở" description="Khách mua gói ở một cơ sở, dùng spa, ăn uống, đưa đón ở cơ sở anh em cùng công ty. Ghi đã phục vụ để doanh thu phần đó về đúng cơ sở làm ra dịch vụ; hoá đơn và thuế vẫn ở cơ sở bán." />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/package-entitlements?property=${id}&side=${side}`} />}
      <LinkTabs items={[{ key: 'DELIVERY', label: 'Cơ sở này phục vụ', href: `/package-entitlements?property=${pid}&side=DELIVERY` }, { key: 'SELLING', label: 'Cơ sở này đã bán', href: `/package-entitlements?property=${pid}&side=SELLING` }]} active={side} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Lượt chưa dùng" value={list.totals.openCount} sub={<Money value={list.totals.open} />} />
        <Stat label="Đã phục vụ" value={<Money value={list.totals.redeemed} />} />
        <Stat label="Hết hạn (ở lại cơ sở bán)" value={<Money value={list.totals.expired} />} />
        <Stat label="Ngày kinh doanh" value={fmtDate(list.businessDate)} />
      </div>
      <FilterForm className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="property" value={pid} />
        <input type="hidden" name="side" value={side} />
        <label className="block text-xs text-muted-foreground">Trạng thái
          <select name="status" defaultValue={status} className={cn(ui.input, 'block w-40')}>
            <option value="">Chưa dùng và gần đây</option>
            {Object.entries(ENTITLEMENT_STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className="block text-xs text-muted-foreground">Mã đặt phòng hoặc tên khách<input name="q" defaultValue={sp.q ?? ''} className={cn(ui.input, 'block w-56')} /></label>
        {status && <Link className="text-sm underline" href={`/package-entitlements?property=${pid}&side=${side}`}>Bỏ lọc</Link>}
      </FilterForm>
      {list.items.length === 0 ? <EmptyState title={side === 'DELIVERY' ? 'Không có lượt gói nào cơ sở này cần phục vụ' : 'Cơ sở này chưa bán gói nào do cơ sở khác phục vụ'} /> : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground">
              <tr><th className="px-3 py-2 font-medium">Khách</th><th className="px-3 py-2 font-medium">Dịch vụ</th><th className="px-3 py-2 font-medium">{side === 'DELIVERY' ? 'Cơ sở bán' : 'Cơ sở phục vụ'}</th><th className="px-3 py-2 font-medium">Hạn dùng</th><th className="px-3 py-2 text-right font-medium">Doanh thu</th><th className="px-3 py-2 font-medium">Trạng thái</th><th className="px-3 py-2"><span className="sr-only">Thao tác</span></th></tr>
            </thead>
            <tbody>
              {list.items.map((e) => (
                <tr key={e.id} className="border-t align-top">
                  <td className="px-3 py-2">{e.guestName ?? '—'}<div className="text-xs text-muted-foreground">{e.reservationCode} · {fmtDate(e.checkIn)} đến {fmtDate(e.checkOut)}</div></td>
                  <td className="px-3 py-2">{e.name}<div className="text-xs text-muted-foreground">{DEPARTMENTS[e.department as keyof typeof DEPARTMENTS]?.name ?? e.department} · lượt {e.seq}</div></td>
                  <td className="px-3 py-2">{side === 'DELIVERY' ? e.sellingPropertyName : e.deliveryPropertyName}</td>
                  <td className={cn('whitespace-nowrap px-3 py-2 tabular-nums', e.expiredNow && 'text-destructive')}>{fmtDate(e.validUntil)}</td>
                  <td className="px-3 py-2 text-right"><Money value={e.netAmount} /></td>
                  <td className="px-3 py-2">
                    <Badge variant={VARIANT[e.status]}>{e.statusLabel}</Badge>
                    {e.redeemedAt && <div className="mt-1 text-xs text-muted-foreground">{fmtDateTime(e.redeemedAt)} · {e.reference} · {e.redeemedBy}</div>}
                    {e.voidReason && <div className="mt-1 text-xs text-muted-foreground">{e.voidReason}</div>}
                  </td>
                  <td className="px-3 py-2">{e.status === 'OPEN' && (canRedeem || isMgr) && <EntitlementActions id={e.id} subject={`${e.guestName ?? e.reservationCode} · ${e.name} (lượt ${e.seq})`} amount={e.netAmount} canRedeem={canRedeem && !e.expiredNow} canVoid={isMgr} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {flows && flows.flows.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">Doanh thu đã chuyển giữa các cơ sở tháng {month.slice(5)}/{month.slice(0, 4)}</h2>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Cơ sở bán</th><th className="px-3 py-2 font-medium">Cơ sở phục vụ</th><th className="px-3 py-2 font-medium">Bộ phận</th><th className="px-3 py-2 text-right font-medium">Số lượt</th><th className="px-3 py-2 text-right font-medium">Doanh thu chuyển</th></tr></thead>
              <tbody>
                {flows.flows.map((f) => (
                  <tr key={`${f.sellingPropertyId}-${f.deliveryPropertyId}-${f.department}`} className="border-t">
                    <td className="px-3 py-2">{name(f.sellingPropertyId)}</td><td className="px-3 py-2">{name(f.deliveryPropertyId)}</td>
                    <td className="px-3 py-2">{DEPARTMENTS[f.department as keyof typeof DEPARTMENTS]?.name ?? f.department}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{f.count}</td><td className="px-3 py-2 text-right"><Money value={f.amount} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="text-2xs text-muted-foreground">Doanh thu chuyển là phần chưa thuế, chưa phí phục vụ của từng lượt. Bút toán quản trị: Nợ doanh thu cơ sở bán, Có cùng tài khoản cơ sở phục vụ (cùng bộ phận). Lượt quá hạn được kiểm toán đêm của cơ sở bán đánh dấu hết hạn.</p>
    </div>
  );
}
