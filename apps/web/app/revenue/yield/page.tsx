import { AddSheet } from '@/components/pms/add-sheet';
import { fmtDate, hasRooms } from '@lc/shared';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { RateLockForm, ToggleRule, UnlockButton, YieldRuleForm } from './yield-client';
import { ui } from '@/lib/ui';

type Rule = { id: string; name: string; roomType: { code: string; name: string } | null; minOccPct: number; maxOccPct: number; adjustBp: number; withinDays: number | null; isActive: boolean; createdBy: string };
type Lock = { id: string; roomType: { code: string; name: string } | null; fromDate: string; toDate: string; reason: string; createdBy: string };
const pct = (bp: number) => `${bp > 0 ? '+' : ''}${String(bp / 100).replace('.', ',')}%`;

/** Phase 57: giá tự điều chỉnh theo công suất, khoá giá những ngày đã hứa giá */
export default async function YieldPage(props0: { searchParams: Promise<{ property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const allowed = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id && ['MANAGER', 'SALES', 'FRONT_OFFICE'].includes(r.role))));
  const prop = allowed.find((p) => p.id === searchParams.property) ?? allowed[0];
  if (!prop) return <EmptyState title="Phần này dành cho quản lý, kinh doanh và lễ tân" />;
  const [data, detail] = await Promise.all([
    api<{ rules: Rule[]; locks: Lock[] }>(`/properties/${prop.id}/yield-rules`),
    api<{ roomTypes: { id: string; code: string; name: string }[] }>(`/properties/${prop.id}`),
  ]);
  const isManager = global || me.roles.some((r) => r.propertyId === prop.id && r.role === 'MANAGER');
  return (
    <div className="space-y-4">
      <Link href={`/revenue?property=${prop.id}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Doanh thu, giá</Link>
      <PageHeader title="Giá theo công suất" description="Khi công suất của cơ sở (hoặc của hạng phòng) trong một đêm vào khoảng đã đặt, giá đêm đó tự cộng hoặc trừ theo phần trăm, làm tròn nghìn đồng. Áp cho giá theo mã giá: báo giá, đặt phòng mới, trang đặt phòng trực tuyến và gợi ý giá. Đặt phòng đã có không đổi giá. Lễ tân, kinh doanh được khoá giá; chỉ quản lý gỡ khoá." />
      <PropertyChips items={allowed} active={prop.id} href={(id) => `/revenue/yield?property=${id}`} />
      <section className="space-y-2">
        <h2 className="font-medium">Quy tắc</h2>
        {data.rules.length === 0 ? <EmptyState title="Chưa có quy tắc" description="Chưa có quy tắc thì giá giữ nguyên như bảng giá." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th className="py-1">Tên</th><th>Hạng phòng</th><th>Công suất</th><th className="text-right">Điều chỉnh</th><th>Áp dụng</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {data.rules.map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="py-2">{r.name}<div className="text-xs text-muted-foreground">{r.createdBy}</div></td>
                    <td>{r.roomType ? `${r.roomType.code} ${r.roomType.name}` : 'Mọi hạng (công suất cả cơ sở)'}</td>
                    <td className="tabular-nums">{r.minOccPct}% – {r.maxOccPct > 100 ? 'kín' : `dưới ${r.maxOccPct}%`}</td>
                    <td className={`text-right tabular-nums ${r.adjustBp < 0 ? 'text-destructive' : ''}`}>{pct(r.adjustBp)}</td>
                    <td>{r.withinDays === null ? 'mọi ngày' : `trong ${r.withinDays} ngày tới`}</td>
                    <td>{r.isActive ? 'Đang dùng' : 'Tắt'}</td>
                    <td className="text-right">{isManager && <ToggleRule id={r.id} active={r.isActive} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {isManager ? <AddSheet label="Thêm quy tắc giá"><YieldRuleForm pid={prop.id} types={detail.roomTypes} /></AddSheet> : <p className="text-xs text-muted-foreground">Chỉ quản lý được giao việc giá thêm, bật, tắt quy tắc.</p>}
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Ngày khoá giá</h2>
        {data.locks.length === 0 ? <p className={ui.empty}>Không có ngày nào đang khoá.</p> : (
          <ul className="space-y-1 text-sm">
            {data.locks.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border px-3 py-2">
                <span className="tabular-nums">{fmtDate(l.fromDate)} – {fmtDate(l.toDate)}</span>
                <span>{l.roomType ? `${l.roomType.code} ${l.roomType.name}` : 'Mọi hạng'}</span>
                <span className="text-muted-foreground">{l.reason} ({l.createdBy})</span>
                {isManager && <span className="ml-auto"><UnlockButton id={l.id} /></span>}
              </li>
            ))}
          </ul>
        )}
        <AddSheet label="Khoá giá theo ngày"><RateLockForm pid={prop.id} types={detail.roomTypes} /></AddSheet>
      </section>
    </div>
  );
}
