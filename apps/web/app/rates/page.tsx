import { hasRooms, PROMO_REDEMPTION_RULE_LABEL, type PromoRedemptionRule } from '@lc/shared';
import type { Availability, ExchangeRateRow, Me, Property, RatePlan, RatePromotion, SpecialService } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, Money, PageHeader } from '@/components/pms/layout';
import { PropertyChips, propertyShort } from '@/components/pms/property';
import { LinkTabs } from '@/components/ui/link-tabs';
import { dmy } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FX_CURRENCIES, MEAL_PLAN } from './labels';
import { FxForm, PackagesEditor, PlanForm, PlanToggle, PolicyEditor, PriceDelete, PriceForm, PromotionForm, PromotionToggle, ServiceForm, ServiceToggle } from './rates-client';

const TABS = [['plans', 'Mã giá'], ['promos', 'Khuyến mãi'], ['services', 'Dịch vụ đặc biệt'], ['fx', 'Tỷ giá']] as const;
const addDays = (s: string, n: number) => new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Mã giá (giá theo mùa, gói ăn sáng), danh mục dịch vụ đặc biệt và tỷ giá ngoại tệ. */
export default async function RatesPage(props0: { searchParams: Promise<{ property?: string; tab?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const allowed = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id)));
  const prop = allowed.find((p) => p.id === searchParams.property) ?? allowed[0];
  if (!prop) return <EmptyState title="Chưa có cơ sở nào bạn được giao" />;
  const has = (...roles: string[]) => me.roles.some((r) => r.role === 'ADMIN' || (roles.includes(r.role) && (r.propertyId === null || r.propertyId === prop.id)));
  const tab = TABS.some(([k]) => k === searchParams.tab) ? searchParams.tab! : 'plans';
  const bd = prop.businessDate.slice(0, 10);

  return (
    <div className="space-y-4">
      <PageHeader title="Giá, gói, dịch vụ" meta={`${prop.name} · ngày kinh doanh ${dmy(bd)}`} description="Giá đã gồm phí phục vụ 5% và VAT. Gói kèm theo (ăn sáng…) được tách khỏi tiền phòng khi chạy kiểm toán đêm." />
      <PropertyChips items={allowed} active={prop.id} href={(id) => `/rates?property=${id}&tab=${tab}`} />
      <LinkTabs items={TABS.map(([k, label]) => ({ key: k, label, href: `/rates?property=${prop.id}&tab=${k}` }))} active={tab} />
      {tab === 'plans' && <Plans pid={prop.id} bd={bd} canEdit={has('MANAGER', 'SALES')} sisters={props.filter((x) => x.id !== prop.id && (x.organizationId ?? null) === (prop.organizationId ?? null)).map((x) => ({ id: x.id, name: x.name }))} />}
      {tab === 'promos' && <Promos pid={prop.id} canEdit={has('MANAGER', 'SALES')} others={allowed.filter((x) => x.id !== prop.id).map((x) => ({ id: x.id, name: x.name }))} />}
      {tab === 'services' && <Services pid={prop.id} canEdit={has('MANAGER', 'FRONT_OFFICE')} />}
      {tab === 'fx' && <Fx bd={bd} canEdit={has('ACCOUNTANT', 'MANAGER')} />}
    </div>
  );
}

async function Plans({ pid, bd, canEdit, sisters }: { pid: string; bd: string; canEdit: boolean; sisters: { id: string; name: string }[] }) {
  const sisterName = new Map(sisters.map((x) => [x.id, x.name]));
  const [plans, av] = await Promise.all([api<RatePlan[]>(`/properties/${pid}/rate-plans?all=1`), api<Availability>(`/properties/${pid}/availability?from=${bd}&to=${addDays(bd, 1)}`)]);
  const types = av.roomTypes.map((t) => ({ id: t.id, name: t.name, baseRate: t.baseRate }));
  const typeName = new Map(types.map((t) => [t.id, t.name]));
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-4">
        {plans.length === 0 && <EmptyState title="Chưa có mã giá" description="Đặt phòng không chọn mã giá thì dùng giá công bố của hạng phòng." />}
        {plans.map((p) => (
          <section key={p.id} className={cn('space-y-3 rounded-xl border bg-card p-4', !p.isActive && 'opacity-60')}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-medium"><span className="tabular-nums">{p.code}</span> · {p.name}</h2>
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span>{MEAL_PLAN[p.mealPlan] ?? p.mealPlan}</span>
                <span>{p.refundable ? 'Được hoàn huỷ' : 'Không hoàn huỷ'}</span>
                {!p.isActive && <span>Ngừng bán</span>}
                {canEdit && <PlanToggle id={p.id} active={p.isActive} others={plans.filter((o) => o.isActive && o.id !== p.id).map((o) => ({ id: o.id, label: `${o.code} · ${o.name}` }))} />}
              </div>
            </div>
            {p.description && <p className="text-sm text-muted-foreground">{p.description}</p>}
            {canEdit ? (
              <PolicyEditor id={p.id} refundable={p.refundable} value={{ cancelFreeDays: p.cancelFreeDays, cancelFeeNights: p.cancelFeeNights, noShowFeeNights: p.noShowFeeNights }} />
            ) : (
              <p className="text-xs text-muted-foreground">{p.refundable ? `Huỷ miễn phí trước ngày đến ${p.cancelFreeDays} ngày, huỷ muộn thu ${p.cancelFeeNights} đêm, không đến thu ${p.noShowFeeNights} đêm.` : 'Không hoàn huỷ: thu toàn bộ tiền phòng.'}</p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 font-medium">Hạng phòng</th><th className="py-1 font-medium">Từ ngày</th><th className="py-1 font-medium">Đến ngày</th><th className="py-1 text-right font-medium">Giá/đêm</th>{canEdit && <th><span className="sr-only">Thao tác</span></th>}</tr></thead>
                <tbody>
                  {p.prices.length === 0 && <tr><td colSpan={5} className="py-2 text-muted-foreground">Chưa có giá: các đêm không có giá sẽ dùng giá công bố của hạng phòng.</td></tr>}
                  {p.prices.map((x) => (
                    <tr key={x.id} className={cn('border-t', x.toDate.slice(0, 10) < bd && 'text-muted-foreground')}>
                      <td className="py-1.5">{typeName.get(x.roomTypeId) ?? '?'}</td>
                      <td className="py-1.5 tabular-nums">{dmy(x.fromDate)}</td>
                      <td className="py-1.5 tabular-nums">{dmy(x.toDate)}</td>
                      <td className="py-1.5 text-right"><Money value={x.price} /></td>
                      {canEdit && <td className="py-1.5 text-right"><PriceDelete id={x.id} /></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="text-sm">
              <span className="text-muted-foreground">Gói kèm theo mỗi đêm: </span>
              {p.packages.length === 0 ? 'không có' : p.packages.map((k) => <span key={k.id} className="mr-3">{k.name} <Money value={k.adultAmount} />/người lớn{k.childAmount !== '0' && <>, <Money value={k.childAmount} />/trẻ em</>}{k.deliveryPropertyId && <span className="text-muted-foreground"> (do {sisterName.get(k.deliveryPropertyId) ?? k.deliveryPropertyId} phục vụ, {k.entitlementQty ?? 1} lượt)</span>}</span>)}
            </div>
            {canEdit && (
              <div className="grid gap-3 md:grid-cols-2">
                <PriceForm planId={p.id} types={types} bd={bd} />
                <PackagesEditor planId={p.id} sisters={sisters} initial={p.packages.map((k) => ({ department: k.department, name: k.name, adultAmount: k.adultAmount, childAmount: k.childAmount, perStay: !!k.perStay, deliveryPropertyId: k.deliveryPropertyId ?? '', entitlementQty: String(k.entitlementQty ?? 1) }))} />
              </div>
            )}
          </section>
        ))}
      </div>
      {canEdit ? <PlanForm propertyId={pid} /> : <p className="text-sm text-muted-foreground">Chỉ quản lý và kinh doanh được sửa mã giá.</p>}
    </div>
  );
}

/** Phase 33: mã khuyến mãi áp vào giá theo mã giá khi đặt phòng; mã không cộng dồn chỉ dùng một mình, không phá giá sàn */
/** Ngày theo giờ Việt Nam của một mốc thời gian ISO */
const vnDay = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

async function Promos({ pid, canEdit, others }: { pid: string; canEdit: boolean; others: { id: string; name: string }[] }) {
  const list = await api<RatePromotion[]>(`/properties/${pid}/promotions?all=1`);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <section className="overflow-x-auto rounded-xl border bg-card">
        {list.length === 0 ? <EmptyState title="Chưa có mã khuyến mãi" description="Tạo mã ở bên phải. Lễ tân nhập mã khi đặt phòng có chọn mã giá." /> : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="p-3">Mã</th><th>Giảm</th><th>Cộng dồn</th><th>Thứ tự</th><th>Đêm ở</th><th className="p-3"><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {list.map((x) => (
                <tr key={x.id} className={cn('border-t', !x.isActive && 'opacity-60')}>
                  <td className="p-3"><span className="font-medium tabular-nums">{x.code}</span><div className="text-xs text-muted-foreground">{x.name}</div></td>
                  <td className="tabular-nums">{x.kind === 'PERCENT' ? `${x.valueBp / 100}%` : <Money value={x.amount} />}</td>
                  <td>{x.stackable ? 'Được' : 'Dùng một mình'}{x.redemptionRule && x.redemptionRule !== 'UNLIMITED' && <div className="text-xs text-muted-foreground">{PROMO_REDEMPTION_RULE_LABEL[x.redemptionRule as PromoRedemptionRule] ?? x.redemptionRule}</div>}</td>
                  <td className="tabular-nums">{x.priority}</td>
                  <td className="text-xs">{x.stayFrom || x.stayTo ? `${x.stayFrom ? dmy(x.stayFrom.slice(0, 10)) : '…'} – ${x.stayTo ? dmy(x.stayTo.slice(0, 10)) : '…'}` : 'Mọi ngày'}{x.minNights > 1 ? ` · từ ${x.minNights} đêm` : ''}
                    {(x.validFrom || x.validTo) && <div className="text-muted-foreground">Nhập mã: {x.validFrom ? dmy(vnDay(x.validFrom)) : '…'} – {x.validTo ? dmy(vnDay(x.validTo)) : '…'}</div>}
                    {x.propertyId !== pid && <div className="text-muted-foreground">Mã của {propertyShort(x.propertyId)}</div>}
                    {(x.applicablePropertyIds ?? []).length > 0 && <div className="text-muted-foreground">Áp thêm: {x.applicablePropertyIds!.join(', ')}</div>}</td>
                  <td className="p-3 text-right">{canEdit && x.propertyId === pid ? <PromotionToggle id={x.id} active={x.isActive} /> : !x.isActive && <span className="text-xs">Đã lưu trữ</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {canEdit ? <PromotionForm propertyId={pid} others={others} /> : <p className="text-sm text-muted-foreground">Chỉ quản lý và kinh doanh được tạo khuyến mãi.</p>}
    </div>
  );
}

async function Services({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const list = await api<SpecialService[]>(`/properties/${pid}/special-services?all=1`);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <section className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Mã</th><th className="px-4 py-2 font-medium max-lg:min-w-[11rem]">Tên</th><th className="px-4 py-2 text-right font-medium">Giá</th><th className="px-4 py-2 font-medium max-lg:min-w-[11rem]">Buồng phòng chuẩn bị</th>{canEdit && <th><span className="sr-only">Thao tác</span></th>}</tr></thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.id} className={cn('border-t', !s.isActive && 'text-muted-foreground')}>
                <td className="px-4 py-2 tabular-nums">{s.code}</td>
                <td className="px-4 py-2">{s.name}{!s.isActive && ' (ngừng dùng)'}</td>
                <td className="px-4 py-2 text-right">{s.price === '0' ? 'Tặng' : <Money value={s.price} />}</td>
                <td className="px-4 py-2">{s.forHousekeeping ? 'Có' : 'Không'}</td>
                {canEdit && <td className="px-4 py-2 text-right"><ServiceToggle id={s.id} active={s.isActive} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {canEdit && <ServiceForm propertyId={pid} />}
    </div>
  );
}

async function Fx({ bd, canEdit }: { bd: string; canEdit: boolean }) {
  const rows = await api<ExchangeRateRow[]>(`/exchange-rates?from=${addDays(bd, -30)}&to=${addDays(bd, 1)}`);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <section className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Ngày</th><th className="px-4 py-2 font-medium">Ngoại tệ</th><th className="px-4 py-2 text-right font-medium">Tỷ giá (VND)</th><th className="px-4 py-2 font-medium">Người nhập</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={4} className="px-4 py-3 text-muted-foreground">Chưa có tỷ giá trong 30 ngày qua. Lễ tân chỉ thu ngoại tệ được khi có tỷ giá trong 7 ngày gần nhất.</td></tr>}
            {rows.map((r) => (
              <tr key={r.currency + r.date} className="border-t">
                <td className="px-4 py-2 tabular-nums">{dmy(r.date)}</td>
                <td className="px-4 py-2">{r.currency}</td>
                <td className="px-4 py-2 text-right tabular-nums">{Number(r.rate).toLocaleString('vi-VN')}</td>
                <td className="px-4 py-2 text-muted-foreground">{r.createdBy ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {canEdit ? <FxForm bd={bd} currencies={FX_CURRENCIES} /> : <p className="text-sm text-muted-foreground">Kế toán và quản lý nhập tỷ giá.</p>}
    </div>
  );
}
