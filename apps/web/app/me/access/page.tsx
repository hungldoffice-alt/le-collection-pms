import Link from 'next/link';
import { MODULES, PERMISSIONS, ROLE_LABELS, type RoleCode } from '@lc/shared';
import type { MyAccess, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import { ui } from '@/lib/ui';

const PERM = new Map(PERMISSIONS.map((p) => [p.code, p]));

/**
 * Quyền của tôi: mỗi người tự xem mình làm được gì, ở cơ sở nào (chức danh, vai trò, thao tác được phép theo phân hệ).
 * Chỉ để xem; muốn thêm quyền thì nhờ quản trị chuỗi gán chức danh ở Hệ thống, Tài khoản.
 */
export default async function MyAccessPage() {
  const [a, props] = await Promise.all([api<MyAccess>('/auth/me/access'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const name = (pid: string | null) => (pid === null ? 'Toàn chuỗi' : props.find((p) => p.id === pid)?.name ?? pid);
  const admin = a.roles.filter((r) => r.role === 'ADMIN');
  // Phạm vi: toàn chuỗi trước, rồi từng cơ sở theo thứ tự danh mục
  const scopes = [...new Set<string | null>([...a.roles.map((r) => r.propertyId), ...a.positions.map((p) => p.propertyId), ...a.perms.map((p) => p.propertyId)])]
    .sort((x, y) => (x === null ? -1 : y === null ? 1 : props.findIndex((p) => p.id === x) - props.findIndex((p) => p.id === y)));

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title="Quyền của tôi"
        description={`${a.fullName} (${a.username}). Quyền ở mục Toàn chuỗi dùng được tại mọi cơ sở. Cần thêm quyền thì nhờ quản trị chuỗi gán chức danh.`}
        actions={<Link href="/me" className={ui.ghost}>Về trang Của tôi</Link>}
      />
      {admin.length > 0 && (
        <section className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm">
          <p className="font-medium">Quản trị hệ thống {admin.some((r) => r.propertyId === null) ? 'toàn chuỗi' : admin.map((r) => name(r.propertyId)).join(', ')}</p>
          <p className="text-muted-foreground">Được mọi thao tác ở phạm vi này. Một số việc vẫn cần người thứ hai: đảo bút toán do chính mình lập, duyệt bảng lương do chính mình tính.</p>
        </section>
      )}
      {!scopes.length && <EmptyState title="Tài khoản chưa có chức danh hay vai trò nào" description="Nhờ quản trị chuỗi gán chức danh để dùng các màn hình nghiệp vụ." />}
      {scopes.map((pid) => {
        const positions = a.positions.filter((p) => p.propertyId === pid);
        const roles = a.roles.filter((r) => r.propertyId === pid);
        const codes = new Set(a.perms.filter((p) => p.propertyId === pid).flatMap((p) => p.codes));
        const byModule = MODULES.map((m) => ({ m, list: PERMISSIONS.filter((p) => p.module === m.key && [...codes].some((c) => c === p.code || (c === 'SYS.CONFIG' && p.code.startsWith('SYS.CONFIG.')))) })).filter((x) => x.list.length);
        const unknown = [...codes].filter((c) => !PERM.has(c));
        return (
          <section key={pid ?? 'chain'} className="space-y-3 rounded-xl border bg-card p-4">
            <h2 className="text-lg font-semibold">{name(pid)}</h2>
            <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
              <dt className="text-muted-foreground">Chức danh</dt>
              <dd className="flex flex-wrap gap-1.5">{positions.length ? positions.map((p) => <Badge key={p.code} variant="secondary">{p.name}</Badge>) : <span className="text-muted-foreground">Không có</span>}</dd>
              <dt className="text-muted-foreground">Vai trò gán trực tiếp</dt>
              <dd className="flex flex-wrap gap-1.5">{roles.length ? roles.map((r) => <Badge key={r.role} variant="outline">{ROLE_LABELS[r.role as RoleCode] ?? r.role}</Badge>) : <span className="text-muted-foreground">Không có</span>}</dd>
            </dl>
            {byModule.length > 0 ? (
              <div className="space-y-3">
                {/* Sơ đồ menu 21/12: trang dài ~11.000px; mỗi phân hệ thu gọn, bấm để xem danh sách thao tác */}
                {byModule.map(({ m, list }) => (
                  <details key={m.key} className="border-t pt-1">
                    <summary className="flex min-h-11 cursor-pointer items-center gap-2">
                      <h3 className="font-medium">{m.label}</h3>
                      <span className="text-sm text-muted-foreground">{list.length} thao tác</span>
                    </summary>
                    <ul className="space-y-1 pb-2 text-sm">
                      {list.map((p) => (
                        <li key={p.code} className="flex flex-wrap items-baseline gap-2">
                          <span>{p.label}</span>
                          {p.sensitive && <Badge variant="outline">Nhạy cảm</Badge>}
                          {p.requiresAuditLog && <Badge variant="outline">Ghi nhật ký mỗi lần dùng</Badge>}
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
              </div>
            ) : (
              !admin.length && <p className="text-sm text-muted-foreground">Không có thao tác riêng ở phạm vi này.</p>
            )}
            {unknown.length > 0 && <p className="text-xs text-muted-foreground">Mã quyền khác: {unknown.join(', ')}</p>}
          </section>
        );
      })}
    </div>
  );
}
