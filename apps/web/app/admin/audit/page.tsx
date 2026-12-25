import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { dmyText } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import Link from 'next/link';
import type { AuditLogPage, Me, Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

type SP = { propertyId?: string; actor?: string; entity?: string; action?: string; entityId?: string; from?: string; to?: string; page?: string };
const KEYS: (keyof SP)[] = ['propertyId', 'actor', 'entity', 'action', 'entityId', 'from', 'to'];
const fmt = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Thay đổi giữa trước và sau: chỉ các trường khác nhau, giá trị rút gọn */
function diff(before: unknown, after: unknown): { key: string; from: string; to: string }[] {
  const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
  const b = obj(before);
  const a = obj(after);
  const s = (v: unknown) => (v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 120);
  if (!b && !a) return before || after ? [{ key: '', from: s(before), to: s(after) }] : [];
  const keys = [...new Set([...Object.keys(b ?? {}), ...Object.keys(a ?? {})])];
  return keys.filter((k) => JSON.stringify(b?.[k]) !== JSON.stringify(a?.[k])).map((k) => ({ key: k, from: s(b?.[k]), to: s(a?.[k]) }));
}

/** Nhật ký hệ thống (Opera Changes Log): ai làm gì, khi nào, trên đối tượng nào; lọc theo người, cơ sở, đối tượng, ngày */
export default async function AuditPage(props0: { searchParams: Promise<SP> }) {
  const sp = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const page = Math.max(1, Number(sp.page) || 1);
  const qs = (patch: Partial<SP>) => new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, v]) => v) as [string, string][]).toString();
  const data = await api<AuditLogPage>(`/audit-logs?${qs({ page: String(page) })}`).catch((e) => {
    if (e instanceof ApiError && (e.status === 403 || e.status === 400)) return e.message;
    throw e;
  });
  const chain = me.roles.some((r) => r.propertyId === null);
  const mine = chain ? props : props.filter((p) => me.roles.some((r) => r.propertyId === p.id && r.role === 'MANAGER'));

  return (
    <div className="space-y-5">
      <PageHeader title="Nhật ký hệ thống" description="Mọi thao tác ghi sổ, sửa cấu hình, phân quyền, nhận trả phòng đều được ghi lại, không sửa và không xoá được." />
      <FilterForm className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-[repeat(4,minmax(0,1fr))_auto_auto_auto]">
        <PropertyGate name="propertyId"><select name="propertyId" aria-label="Cơ sở" defaultValue={sp.propertyId ?? ''} className={ui.input}>
          {chain && <option value="">Mọi cơ sở</option>}
          {mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></PropertyGate>
        <input name="actor" aria-label="Người thao tác" defaultValue={sp.actor} placeholder="Người thao tác" className={ui.input} />
        <select name="entity" aria-label="Đối tượng" defaultValue={sp.entity ?? ''} className={ui.input}>
          <option value="">Mọi đối tượng</option>
          {typeof data !== 'string' && data.entities.map((e) => <option key={e} value={e}>{e}</option>)}
        </select>
        <input name="action" aria-label="Thao tác" defaultValue={sp.action} placeholder="Thao tác, vd checkin" className={ui.input} />
        <DateInput name="from" aria-label="Từ ngày" defaultValue={sp.from} className={cn(ui.input, 'w-44')} />
        <DateInput name="to" aria-label="Đến ngày" defaultValue={sp.to} className={cn(ui.input, 'w-44')} />
      </FilterForm>

      {typeof data === 'string' ? (
        <EmptyState title="Không xem được nhật ký" description={data} />
      ) : data.rows.length === 0 ? (
        <EmptyState title="Không có thao tác nào khớp bộ lọc" description="Bỏ bớt điều kiện lọc hoặc chọn khoảng ngày khác." />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{data.total.toLocaleString('vi-VN')} thao tác{KEYS.some((k) => sp[k]) && <>. <Link className="underline" href="/admin/audit">Bỏ lọc</Link></>}</p>
          <div className="scroll-table rounded-xl border bg-card" tabIndex={0} role="region" aria-label="Bảng nhật ký thao tác">
            <table className="w-full min-w-[48rem] text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Thời gian</th>
                  <th className="px-3 py-2 font-medium">Người</th>
                  <th className="px-3 py-2 font-medium">Cơ sở</th>
                  <th className="px-3 py-2 font-medium">Thao tác</th>
                  <th className="px-3 py-2 font-medium">Thay đổi</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.rows.map((r) => {
                  const d = diff(r.before, r.after);
                  return (
                    <tr key={r.id} className="align-top">
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-muted-foreground">{fmt.format(new Date(r.at))}</td>
                      <td className="px-3 py-2">{r.actor ? <Link className="hover:underline" href={`/admin/audit?${qs({ actor: r.actor, page: '' })}`}>{r.actor}</Link> : <span className="text-muted-foreground">hệ thống</span>}</td>
                      <td className="px-3 py-2 text-muted-foreground">{r.propertyId ?? 'chuỗi'}</td>
                      <td className="px-3 py-2">
                        <div className="font-mono text-xs">{r.action}</div>
                        <Link className="text-xs text-muted-foreground hover:underline" href={`/admin/audit?${qs({ entity: r.entity, entityId: r.entityId ?? '', page: '' })}`}>{r.entity}{r.entityId ? ` ${r.entityId.slice(0, 8)}` : ''}</Link>
                        {r.sensitive && <Badge variant="outline" className="ml-1">nhạy cảm</Badge>}
                      </td>
                      <td className="max-w-md px-3 py-2 text-xs">
                        {r.sensitive && r.before === null && r.after === null ? (
                          <span className="text-muted-foreground">Chỉ quản trị xem được nội dung</span>
                        ) : d.length === 0 ? (
                          <span className="text-muted-foreground">Không có chi tiết</span>
                        ) : (
                          <ul className="space-y-0.5">
                            {/* Sơ đồ menu 21/12: trang dài ~6.900px; hiện 3 trường, phần còn lại bấm để xem */}
                            {d.slice(0, 3).map((x) => <DiffLine key={x.key} x={x} />)}
                            {d.length > 3 && (
                              <li>
                                <details>
                                  <summary className="cursor-pointer text-muted-foreground">và {d.length - 3} trường khác</summary>
                                  <ul className="mt-0.5 space-y-0.5">{d.slice(3).map((x) => <DiffLine key={x.key} x={x} />)}</ul>
                                </details>
                              </li>
                            )}
                          </ul>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <nav className="flex items-center justify-between text-sm" aria-label="Trang">
            <span className="text-muted-foreground">Trang {page} / {Math.max(1, Math.ceil(data.total / data.size))}</span>
            <span className="flex gap-2">
              {page > 1 && <Link className={ui.small} href={`/admin/audit?${qs({ page: String(page - 1) })}`}>Trang trước</Link>}
              {page * data.size < data.total && <Link className={cn(ui.small)} href={`/admin/audit?${qs({ page: String(page + 1) })}`}>Trang sau</Link>}
            </span>
          </nav>
        </>
      )}
    </div>
  );
}

function DiffLine({ x }: { x: { key: string; from?: string | null; to?: string | null } }) {
  return (
    <li className="break-words">
      {x.key && <span className="text-muted-foreground">{x.key}: </span>}
      {x.from && <span className="line-through decoration-destructive/60">{dmyText(x.from)}</span>}
      {x.from && x.to && ' → '}
      <span>{x.to ? dmyText(x.to) : x.to}</span>
    </li>
  );
}
