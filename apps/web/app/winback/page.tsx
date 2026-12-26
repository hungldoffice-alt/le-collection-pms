import { addDays, fmtDate, formatVnd, hasRooms, WINBACK_LABEL, WINBACK_STATUS_LABEL, type WinbackStatus, type WinbackWindow } from '@lc/shared';
import Link from 'next/link';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Badge } from '@/components/ui/badge';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { Reopen, RunNow, WinbackSettings } from './client';
import { NoAccess } from '@/components/pms/no-access';

type Setting = { setting: { enabled: boolean; promotionId: string | null; validDays: number; updatedBy: string | null; updatedAt: string | null }; promotions: { id: string; code: string; name: string }[] };
type Report = {
  from: string; to: string; avgOtaBp: number;
  windows: { window: WinbackWindow; issued: number; redeemed: number; conversionPct: number | null; revenue: string; commissionAvoided: string }[];
  totals: { issued: number; redeemed: number; revenue: string; commissionAvoided: string };
  repeat: { bookings: number; direct: number; ota: number; other: number; directPct: number | null; directRevenue: string; otaRevenue: string; otaCommission: string };
  optedOut: number;
};
type Offer = { id: string; code: string; window: WinbackWindow; status: WinbackStatus; guest: string; optOut: boolean; promotion: { code: string; name: string }; validUntil: string; createdAt: string; redeemedAt: string | null; redeemedChannel: string | null; reservation: { code: string; status: string; checkIn: string } | null };
const VARIANT: Record<WinbackStatus, 'info' | 'success' | 'secondary' | 'outline'> = { ISSUED: 'info', REDEEMED: 'success', EXPIRED: 'secondary', VOID: 'outline' };
const pct = (v: number | null) => (v === null ? '—' : `${v}%`);

/**
 * Phase 168: mời khách cũ quay lại đặt trực tiếp. Khách trả phòng cách đây 90 / 180 ngày, đã đồng ý nhận tin, chưa quay lại, nhận mã riêng (WBxxxxxx)
 * chỉ dùng cho kênh trực tiếp; báo cáo đo tỉ lệ đổi mã và khách cũ đặt lại trực tiếp so với qua OTA (hoa hồng mất cho OTA trên khách của mình).
 */
export default async function WinbackPage(
  props0: { searchParams: Promise<{ property?: string; from?: string; to?: string; status?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const at = (roles: string[], pid: string) => isAdmin || me.roles.some((r) => roles.includes(r.role) && (r.propertyId === null || r.propertyId === pid));
  const perm = (pid: string) => isAdmin || !!me.perms?.some((x) => (x.propertyId === null || x.propertyId === pid) && x.codes.includes('SM.WINBACK'));
  const mine = props.filter((p) => p.status !== 'CLOSED' && hasRooms(p.kind) && at(['MANAGER', 'SALES', 'FRONT_OFFICE'], p.id) && perm(p.id));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <NoAccess what="mời khách quay lại" who="kinh doanh và quản lý" code="SM.WINBACK" />;
  const canEdit = at(['MANAGER', 'SALES'], pid);
  const bd = mine.find((p) => p.id === pid)!.businessDate.slice(0, 10);
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const to = iso.test(searchParams.to ?? '') ? searchParams.to! : bd;
  const from = iso.test(searchParams.from ?? '') && searchParams.from! <= to ? searchParams.from! : addDays(to, -89);
  const status = (['ISSUED', 'REDEEMED', 'EXPIRED', 'VOID'] as const).find((s) => s === searchParams.status);
  const [setting, report, offers] = await Promise.all([
    api<Setting>(`/properties/${pid}/winback-settings`).catch(() => null),
    api<Report>(`/properties/${pid}/winback?from=${from}&to=${to}`).catch(() => null),
    api<Offer[]>(`/properties/${pid}/winback-offers${status ? `?status=${status}` : ''}`).catch(() => [] as Offer[]),
  ]);
  const href = (o: Record<string, string | undefined>) => {
    const q = new URLSearchParams({ property: pid, from, to, ...(status ? { status } : {}) });
    for (const [k, v] of Object.entries(o)) v === undefined ? q.delete(k) : q.set(k, v);
    return `/winback?${q}`;
  };
  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader title="Mời khách cũ quay lại" description="Mỗi ngày, khách trả phòng cách đây 90 hoặc 180 ngày (đã đồng ý nhận tin, chưa quay lại, không nhắn ngừng) nhận một mã riêng qua Zalo / WhatsApp / email. Mã chỉ dùng khi đặt trực tiếp, nên doanh thu khách quay lại không mất hoa hồng OTA." />
      {mine.length > 1 && <PropertyChips items={mine.map((p) => ({ id: p.id, name: p.name }))} active={pid} href={(id) => `/winback?property=${id}`} />}

      {setting && (
        <section className="space-y-2 rounded-lg border border-border p-3">
          <h2 className="font-medium">Chương trình</h2>
          {canEdit ? <WinbackSettings pid={pid} enabled={setting.setting.enabled} promotionId={setting.setting.promotionId} validDays={setting.setting.validDays} promotions={setting.promotions} /> : (
            <p className="text-sm">{setting.setting.enabled ? 'Đang bật' : 'Đang tắt'}</p>
          )}
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {setting.setting.updatedBy && <span>Sửa lần cuối: {setting.setting.updatedBy}</span>}
            {canEdit && <RunNow pid={pid} disabled={!setting.setting.enabled} />}
            <span>Tin mời gửi theo mẫu WINBACK_90 / WINBACK_180 ở trang Tin nhắn khách; chưa có mẫu thì mã vẫn phát, lễ tân gửi tay.</span>
          </div>
        </section>
      )}

      {report && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-medium">Kết quả {fmtDate(report.from)} – {fmtDate(report.to)}</h2>
            <div className="flex gap-1 text-xs">
              {[30, 90, 180].map((d) => <Link key={d} href={href({ from: addDays(to, -(d - 1)), to })} className={cn('rounded-full border px-2.5 py-1', from === addDays(to, -(d - 1)) ? 'border-primary bg-primary/10' : 'border-border')}>{d} ngày</Link>)}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Mã đã phát" value={report.totals.issued} />
            <Stat label="Khách đặt lại bằng mã" value={report.totals.redeemed} sub={pct(report.totals.issued ? Math.round((report.totals.redeemed * 1000) / report.totals.issued) / 10 : null)} />
            <Stat label="Doanh thu phòng từ mã" value={formatVnd(BigInt(report.totals.revenue))} />
            <Stat label="Hoa hồng OTA tránh được" value={formatVnd(BigInt(report.totals.commissionAvoided))} sub={`ước theo ${report.avgOtaBp / 100}%`} />
          </div>
          <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Mốc</th><th className="text-right">Đã phát</th><th className="text-right">Đặt lại</th><th className="text-right">Tỉ lệ</th><th className="text-right">Doanh thu phòng</th><th className="text-right">Hoa hồng tránh được</th></tr></thead>
            <tbody>
              {report.windows.map((w) => (
                <tr key={w.window} className="border-t border-border">
                  <td className="py-1.5">{WINBACK_LABEL[w.window]}</td>
                  <td className="text-right tabular-nums">{w.issued}</td>
                  <td className="text-right tabular-nums">{w.redeemed}</td>
                  <td className="text-right tabular-nums">{pct(w.conversionPct)}</td>
                  <td className="text-right tabular-nums">{formatVnd(BigInt(w.revenue))}</td>
                  <td className="text-right tabular-nums">{formatVnd(BigInt(w.commissionAvoided))}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <div className="rounded-lg border border-border p-3 text-sm">
            <h3 className="mb-1 font-medium">Khách cũ đặt lại trong kỳ (mọi kênh)</h3>
            <p>{report.repeat.bookings} lượt đặt: trực tiếp {report.repeat.direct} ({pct(report.repeat.directPct)}), qua OTA {report.repeat.ota}, kênh khác {report.repeat.other}.</p>
            <p className="text-muted-foreground">Doanh thu phòng trực tiếp {formatVnd(BigInt(report.repeat.directRevenue))}; qua OTA {formatVnd(BigInt(report.repeat.otaRevenue))}, hoa hồng đã trả OTA cho khách của mình khoảng {formatVnd(BigInt(report.repeat.otaCommission))}. {report.optedOut} khách đã ngừng nhận tin.</p>
          </div>
        </section>
      )}

      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <h2 className="mr-2 text-sm font-medium">Mã đã phát</h2>
          <Link href={href({ status: undefined })} className={cn('rounded-full border px-2.5 py-1', !status ? 'border-primary bg-primary/10' : 'border-border')}>Tất cả</Link>
          {(['ISSUED', 'REDEEMED', 'EXPIRED', 'VOID'] as const).map((s) => <Link key={s} href={href({ status: s })} className={cn('rounded-full border px-2.5 py-1', status === s ? 'border-primary bg-primary/10' : 'border-border')}>{WINBACK_STATUS_LABEL[s]}</Link>)}
        </div>
        {offers.length === 0 ? <EmptyState title="Chưa có mã nào" description="Bật chương trình và chọn mã khuyến mãi; mã phát tự động mỗi ngày." /> : (
          <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Mã</th><th>Khách</th><th>Mốc</th><th>Khuyến mãi</th><th>Dùng đến</th><th>Trạng thái</th><th>Đặt phòng</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {offers.map((o) => (
                <tr key={o.id} className="border-t border-border align-top">
                  <td className="py-1.5 font-mono">{o.code}</td>
                  <td>{o.guest}{o.optOut && <span className="ml-1 text-xs text-muted-foreground">(ngừng nhận tin)</span>}</td>
                  <td>{WINBACK_LABEL[o.window]}</td>
                  <td className="text-xs">{o.promotion.code}</td>
                  <td className="whitespace-nowrap">{fmtDate(o.validUntil)}</td>
                  <td><Badge variant={VARIANT[o.status]}>{WINBACK_STATUS_LABEL[o.status]}</Badge></td>
                  <td className="text-xs">{o.reservation ? <>{o.reservation.code} · {fmtDate(o.reservation.checkIn)}{o.redeemedChannel && ` · ${o.redeemedChannel}`}</> : '—'}</td>
                  <td>{canEdit && o.status === 'REDEEMED' && o.reservation && ['CANCELLED', 'NO_SHOW'].includes(o.reservation.status) && <Reopen id={o.id} code={o.code} />}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}
