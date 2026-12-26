import { AdminCode } from '@/components/pms/access';
import { FilterForm } from '@/components/pms/filter-form';
import { fmtDate, fmtDateTime } from '@lc/shared';
import { vnd, type Me, type Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { DateInput } from '@/components/pms/date-input';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { ui } from '@/lib/ui';
import { MemberLookup, RatesForm, ScanButton, VelocityHoldActions } from './client';

type Liability = {
  from: string; to: string;
  config: { enabled: boolean; defaultRateBp: number; pointValue: number; expiryMonths: number };
  properties: { propertyId: string; property: string; outstanding: string; outstandingPoints: string; expiredUnused: string; earnedInPeriod: string; redeemedHere: string; redeemedElsewhere: string }[];
  clearings: { from: string; to: string; fromName: string; toName: string; crossEntity: boolean; amount: string; count: number; unposted: number }[];
};

type VelocityHold = { id: string; propertyId: string; folioId: string; folioLabel: string; guestName: string; phone: string | null; points: string; value: string; reason: string; status: string; createdAt: string };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const vnToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const ROLE_AT = (me: Me, pid: string, roles: string[]) => me.roles.some((r) => (r.propertyId === null || r.propertyId === pid) && (roles.includes(r.role) || r.role === 'ADMIN'));

/**
 * Phase 131: điểm thưởng dùng chung cả chuỗi. Khách tích ở cơ sở này, dùng ở cơ sở khác;
 * cơ sở tích ghi nợ phải trả (3387), khi dùng ở cơ sở khác máy ghi bù trừ nội bộ (136/336 cùng pháp nhân, 1388/3388 khác pháp nhân).
 */
export default async function LoyaltyPage(props0: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const desk = props.filter((p) => ROLE_AT(me, p.id, ['FRONT_OFFICE', 'FNB', 'SPA', 'MANAGER', 'ACCOUNTANT']));
  if (!desk.length) return <EmptyState title="Cần quyền lễ tân, nhà hàng, spa, quản lý hoặc kế toán" />;
  const rateProps = props.filter((p) => ROLE_AT(me, p.id, ['MANAGER', 'ACCOUNTANT']));
  const finance = props.some((p) => ROLE_AT(me, p.id, ['MANAGER', 'ACCOUNTANT']) && hasPermAt(me, 'FIN.LOYALTY', p.id));
  const velocity = props.some((p) => ROLE_AT(me, p.id, ['MANAGER']) && hasPermAt(me, 'LOY.VELOCITY', p.id));
  const holds = velocity ? await api<VelocityHold[]>('/loyalty/velocity-holds').catch(() => [] as VelocityHold[]) : [];
  const pname = (id: string) => props.find((p) => p.id === id)?.name ?? id;
  const to = ISO.test(searchParams.to ?? '') ? searchParams.to! : vnToday();
  const from = ISO.test(searchParams.from ?? '') ? searchParams.from! : `${to.slice(0, 7)}-01`;
  let rates: Record<string, Record<string, number>> = {};
  let liab: Liability | null = null;
  try {
    const [r, l] = await Promise.all([
      Promise.all(rateProps.map((p) => api<Record<string, number>>(`/properties/${p.id}/loyalty-rates`).then((x) => [p.id, x] as const))),
      finance ? api<Liability>(`/loyalty/liability?from=${from}&to=${to}`) : Promise.resolve(null),
    ]);
    rates = Object.fromEntries(r);
    liab = l;
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được điểm thưởng.'}</Alert>;
  }
  const cfg = liab?.config;

  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader
        title="Điểm thưởng cả chuỗi"
        description="Khách thành viên tích điểm khi đóng folio (tiền phòng, ăn uống, spa đã thanh toán, trừ phần trả bằng công nợ, phiếu quà tặng, điểm). Dùng điểm như một hình thức thanh toán ở bất kỳ cơ sở nào."
        actions={finance ? <ScanButton /> : undefined}
      />
      {cfg && !cfg.enabled && <Alert variant="warning">Điểm thưởng đang tắt, máy chưa tích điểm cho folio nào. Khi đã chốt tỉ lệ và giá trị điểm, nhờ quản trị hệ thống bật trong cấu hình máy chủ.<AdminCode>LOYALTY_ENABLED</AdminCode></Alert>}
      {cfg && <p className="text-sm text-muted-foreground">1 điểm = {vnd(cfg.pointValue)} ₫ · tỉ lệ mặc định {String(cfg.defaultRateBp / 100).replace('.', ',')}% · điểm hết hạn sau {cfg.expiryMonths} tháng (cuối tháng).</p>}

      {velocity && (
        <section className="space-y-2">
          <h2 className="font-semibold">Điểm bị giữ vì vượt trần trong ngày</h2>
          <p className="text-sm text-muted-foreground">Một ví tích quá nhiều điểm hoặc quá nhiều folio trong một ngày thì điểm của folio vượt trần được giữ lại để quản lý kiểm (tách bill, dùng chung số điện thoại). Dùng điểm quá trần ngày bị chặn ở quầy, quản lý có thể cho phép kèm lý do.</p>
          {holds.length === 0 ? <p className={ui.empty}>Không có điểm nào đang bị giữ.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Khách</th><th>Folio</th><th className="text-right">Điểm</th><th>Lý do giữ</th><th>Lúc</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
                <tbody>
                  {holds.map((h) => (
                    <tr key={h.id} className="border-t border-border align-top">
                      <td className="py-1.5">{h.guestName}<div className="text-xs text-muted-foreground">{h.phone ?? ''} · {pname(h.propertyId)}</div></td>
                      <td className="whitespace-nowrap">{h.folioLabel}</td>
                      <td className="text-right tabular-nums">{Number(h.points).toLocaleString('vi-VN')}<div className="text-xs text-muted-foreground">{vnd(h.value)} ₫</div></td>
                      <td className="max-w-[18rem] whitespace-normal text-xs">{h.reason}</td>
                      <td className="whitespace-nowrap text-xs">{fmtDateTime(h.createdAt)}</td>
                      <td><VelocityHoldActions id={h.id} subject={`${h.guestName} · ${h.folioLabel}`} points={h.points} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-semibold">Tra ví khách</h2>
        <MemberLookup />
      </section>

      {rateProps.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">Tỉ lệ tích điểm theo cơ sở</h2>
          <p className="text-sm text-muted-foreground">Phần trăm doanh thu (trước thuế) đổi thành điểm. 0% là bộ phận đó không tích điểm.</p>
          {rateProps.map((p) => (
            <div key={p.id} className="space-y-1 rounded-lg border border-border p-3">
              <div className="text-sm font-medium">{p.name}</div>
              <RatesForm propertyId={p.id} rates={rates[p.id] ?? {}} canEdit={ROLE_AT(me, p.id, ['MANAGER']) && hasPermAt(me, 'SM.LOYALTY', p.id)} />
            </div>
          ))}
        </section>
      )}

      {liab && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="font-semibold">Nợ phải trả điểm thưởng, {fmtDate(liab.from)} – {fmtDate(liab.to)}</h2>
            <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
              <DateInput name="from" defaultValue={from} className={cn(ui.input, 'w-36')} aria-label="Từ ngày" />
              <DateInput name="to" defaultValue={to} className={cn(ui.input, 'w-36')} aria-label="Đến ngày" />
            </FilterForm>
          </div>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr><th className="py-1">Cơ sở tích</th><th className="text-right">Tích trong kỳ</th><th className="text-right">Dùng tại đây</th><th className="text-right">Dùng ở cơ sở khác</th><th className="text-right">Còn phải trả (3387)</th><th className="text-right">Đã hết hạn chưa dùng</th></tr>
            </thead>
            <tbody>
              {liab.properties.map((p) => (
                <tr key={p.propertyId} className="border-t border-border">
                  <td className="py-1.5">{p.property}</td>
                  <td className="text-right tabular-nums">{vnd(p.earnedInPeriod)}</td>
                  <td className="text-right tabular-nums">{vnd(p.redeemedHere)}</td>
                  <td className="text-right tabular-nums">{vnd(p.redeemedElsewhere)}</td>
                  <td className="text-right font-medium tabular-nums">{vnd(p.outstanding)}<div className="text-xs font-normal text-muted-foreground">{Number(p.outstandingPoints).toLocaleString('vi-VN')} điểm</div></td>
                  <td className="text-right tabular-nums">{vnd(p.expiredUnused)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <p className="text-xs text-muted-foreground">Điểm hết hạn chưa dùng chỉ báo cáo; kế toán quyết định ghi vào thu nhập khác hay giữ lại, máy không tự ghi sổ.</p>

          <h3 className="text-sm font-semibold">Bù trừ giữa các cơ sở trong kỳ</h3>
          {liab.clearings.length === 0 ? <p className={ui.empty}>Không có lượt dùng điểm ở cơ sở khác trong kỳ.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Cơ sở tích → cơ sở dùng</th><th>Tài khoản</th><th className="text-right">Lượt</th><th className="text-right">Số tiền</th><th>Ghi sổ</th></tr></thead>
              <tbody>
                {liab.clearings.map((c) => (
                  <tr key={`${c.from}>${c.to}`} className="border-t border-border">
                    <td className="py-1.5">{c.fromName} → {c.toName}</td>
                    <td className="text-xs">{c.crossEntity ? 'Khác pháp nhân: 1388 / 3388' : 'Cùng pháp nhân: 136 / 336'}</td>
                    <td className="text-right tabular-nums">{c.count}</td>
                    <td className="text-right tabular-nums">{vnd(c.amount)} ₫</td>
                    <td>{c.unposted ? <Badge variant="warning">{c.unposted} chờ ghi</Badge> : <Badge variant="success">Đã ghi</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </section>
      )}
    </div>
  );
}
