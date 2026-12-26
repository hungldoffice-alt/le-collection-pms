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
import { PageNav } from '@/components/pms/page-nav';
import { auditSubject, auditText, entityLabel } from '@/lib/audit-text';

const PAGE = 25;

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
  const data = await api<AuditLogPage>(`/audit-logs?${qs({ page: String(page) })}&size=${PAGE}`).catch((e) => {
    if (e instanceof ApiError && (e.status === 403 || e.status === 400)) return e.message;
    throw e;
  });
  const chain = me.roles.some((r) => r.propertyId === null);
  const names: Record<string, string> = Object.fromEntries(props.map((p) => [p.id, p.name]));
  const mine = chain ? props : props.filter((p) => me.roles.some((r) => r.propertyId === p.id && r.role === 'MANAGER'));

  return (
    <div className="space-y-5">
      <PageHeader title="Nhật ký hệ thống" description="Mọi thao tác ghi sổ, sửa cấu hình, phân quyền, nhận trả phòng đều được ghi lại, không sửa và không xoá được." />
      <FilterForm className="grid grid-cols-2 gap-2 text-sm lg:grid-cols-4 xl:grid-cols-[repeat(4,minmax(0,1fr))_auto_auto_auto]">
        <PropertyGate name="propertyId"><select name="propertyId" aria-label="Cơ sở" defaultValue={sp.propertyId ?? ''} className={ui.input}>
          {chain && <option value="">Mọi cơ sở</option>}
          {mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></PropertyGate>
        <input name="actor" aria-label="Người thao tác" defaultValue={sp.actor} placeholder="Người thao tác" className={ui.input} />
        <select name="entity" aria-label="Đối tượng" defaultValue={sp.entity ?? ''} className={ui.input}>
          <option value="">Mọi đối tượng</option>
          {typeof data !== 'string' && data.entities.map((e) => [entityLabel(e), e] as const).sort((a, b) => a[0].localeCompare(b[0], 'vi')).map(([label, e]) => <option key={e} value={e}>{label}</option>)}
        </select>
        <input name="action" aria-label="Mã thao tác" defaultValue={sp.action} placeholder="Mã thao tác, vd check_in" className={ui.input} />
        {/* ô ngày giãn theo cột trên điện thoại; từ xl bọc cố định 11rem để cột auto của lưới không co về 0 */}
        <span className="xl:w-44"><DateInput name="from" aria-label="Từ ngày" defaultValue={sp.from} className={cn(ui.input, 'w-full')} /></span>
        <span className="xl:w-44"><DateInput name="to" aria-label="Đến ngày" defaultValue={sp.to} className={cn(ui.input, 'w-full')} /></span>
      </FilterForm>

      {typeof data === 'string' ? (
        <EmptyState title="Không xem được nhật ký" description={data} />
      ) : data.rows.length === 0 ? (
        <EmptyState title="Không có thao tác nào khớp bộ lọc" description="Bỏ bớt điều kiện lọc hoặc chọn khoảng ngày khác." action={KEYS.some((k) => sp[k]) ? <Link className={ui.ghost} href="/admin/audit">Bỏ lọc</Link> : undefined} />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{data.total.toLocaleString('vi-VN')} thao tác{KEYS.some((k) => sp[k]) && <>. <Link className="underline" href="/admin/audit">Bỏ lọc</Link></>}</p>
          {/* Rà giao diện 26/12: mỗi dòng một câu "ai, làm gì, ở đâu"; mã thao tác và mọi trường thay đổi nằm trong Chi tiết kỹ thuật */}
          <ul className="divide-y rounded-xl border bg-card">
            {data.rows.map((r) => {
              const d = diff(r.before, r.after);
              const t = auditText(r.action, r.entity);
              const hidden = r.sensitive && r.before === null && r.after === null;
              const subject = auditSubject(r.before, r.after);
              return (
                <li key={r.id} className="px-3 py-2.5 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                    <p className="min-w-0">
                      {r.actor ? <Link className="font-medium hover:underline" href={`/admin/audit?${qs({ actor: r.actor, page: '' })}`}>{r.actor}</Link> : <span className="font-medium">Hệ thống</span>}{' '}
                      {t.known ? t.text : <>{t.text === r.action ? 'làm thao tác ' : ''}<span className={t.text === r.action ? 'font-mono text-xs' : undefined}>{t.text}</span></>}
                      {subject && <span className="font-medium tabular-nums"> {subject}</span>}
                      <span className="text-muted-foreground">, {r.propertyId ? names[r.propertyId] ?? r.propertyId : 'toàn chuỗi'}</span>
                      {r.sensitive && <Badge variant="outline" className="ml-1.5">nhạy cảm</Badge>}
                    </p>
                    <time dateTime={r.at} className="shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground">{fmt.format(new Date(r.at))}</time>
                  </div>
                  <details className="text-xs">
                    <summary className="flex min-h-11 w-fit cursor-pointer items-center text-muted-foreground hover:text-foreground lg:min-h-8">Chi tiết kỹ thuật{hidden ? ', nội dung chỉ quản trị xem được' : d.length > 0 ? `, ${d.length} trường thay đổi` : ''}</summary>
                    <div className="mt-1 space-y-1 rounded-md bg-muted/50 p-2">
                      <p>Mã thao tác: <span className="font-mono">{r.action}</span></p>
                      <p>Đối tượng: <Link className="underline-offset-2 hover:underline" href={`/admin/audit?${qs({ entity: r.entity, entityId: r.entityId ?? '', page: '' })}`}>{entityLabel(r.entity)}{r.entityId ? <span className="font-mono"> {r.entityId}</span> : ''}</Link>{r.entityId && <span className="text-muted-foreground"> (bấm để xem mọi thao tác trên đối tượng này)</span>}</p>
                      {!hidden && d.length > 0 && <ul className="space-y-0.5">{d.map((x) => <DiffLine key={x.key} x={x} />)}</ul>}
                      {!hidden && d.length === 0 && <p className="text-muted-foreground">Không ghi trường thay đổi nào.</p>}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
          <PageNav total={data.total} page={page} size={data.size} href={(n) => `/admin/audit?${qs({ page: String(n) })}`} unit="thao tác" />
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
