import { fmtDateTime } from '@lc/shared';
import Link from 'next/link';
import type { LinkableEmployee, Me, PositionRow, Property, UserRow } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import { LinkTabs } from '@/components/ui/link-tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ui } from '@/lib/ui';
import { NewUserDialog, UserDialog } from '../admin-client';
import { ROLE_VI } from '../labels';

type SP = { q?: string; status?: string };
const when = (iso: string | null) => (iso ? fmtDateTime(iso) : 'Chưa đăng nhập');

/** Tài khoản người dùng (theo quy chế Smile): cấp theo chức danh, kiêm nhiệm, khoá khi nghỉ việc */
export default async function UsersPage(props0: { searchParams: Promise<SP> }) {
  const sp = await props0.searchParams;
  let users: UserRow[];
  try {
    users = await api<UserRow[]>('/users');
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) return <EmptyState title="Bạn chưa được cấp quyền quản lý tài khoản" description="Liên hệ bộ phận CNTT hoặc quản trị hệ thống." action={<Link className={ui.ghost} href="/">Về trang chủ</Link>} />;
    throw e;
  }
  const [me, allPositions, props, employees] = await Promise.all([api<Me>('/auth/me'), api<PositionRow[]>('/positions'), api<Property[]>('/properties'), api<LinkableEmployee[]>('/users/linkable-employees').catch(() => [] as LinkableEmployee[])]);
  // Chỉ quản trị toàn hệ thống cấp được chức danh đặc quyền và phạm vi toàn chuỗi (máy chủ kiểm lại); người khác chỉ thấy lựa chọn dùng được
  const chain = me.roles.some((r) => r.role === 'ADMIN' && r.propertyId === null);
  const mine = (pid: string) => chain || me.roles.some((r) => r.role === 'ADMIN' && r.propertyId === pid) || !!me.perms?.some((p) => (p.propertyId === null || p.propertyId === pid) && p.codes.includes('SYS.USER'));
  const grant = { chain, positions: chain ? allPositions : allPositions.filter((p) => !p.privileged.length), props: props.filter((p) => mine(p.id)) };
  const pname = new Map(props.map((p) => [p.id, p.name]));
  const status = sp.status === 'locked' || sp.status === 'active' ? sp.status : 'all';
  const q = (sp.q ?? '').trim().toLowerCase();
  const list = users.filter(
    (u) =>
      (status === 'all' || (status === 'active') === u.isActive) &&
      (!q || u.username.toLowerCase().includes(q) || u.fullName.toLowerCase().includes(q) || u.positions.some((p) => p.position.name.toLowerCase().includes(q))),
  );
  const href = (s: string) => `/admin/users?${new URLSearchParams({ status: s, ...(q ? { q } : {}) })}`;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Tài khoản"
        description="Mỗi tài khoản được cấp quyền theo chức danh tại từng cơ sở. Kiêm nhiệm thì cộng gộp quyền. Nhân viên nghỉ việc bị khoá tài khoản tự động."
        actions={<NewUserDialog grant={grant} />}
      />
      {!chain && <p className="text-sm text-muted-foreground">Bạn cấp và sửa được tài khoản nhân viên thông thường ở cơ sở mình quản lý. Tài khoản quản lý, kế toán, nhân sự, kiểm toán, quản trị hoặc phạm vi toàn chuỗi do quản trị toàn hệ thống cấp.</p>}
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Tổng tài khoản" value={users.length} />
        <Stat label="Đang hoạt động" value={users.filter((u) => u.isActive).length} />
        <Stat label="Đang khoá" value={users.filter((u) => !u.isActive).length} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <LinkTabs active={status} items={[{ key: 'all', label: 'Tất cả', href: href('all') }, { key: 'active', label: 'Hoạt động', href: href('active') }, { key: 'locked', label: 'Đang khoá', href: href('locked') }]} />
        <form className="flex gap-2">
          <input type="hidden" name="status" value={status} />
          <input name="q" defaultValue={sp.q ?? ''} placeholder="Tìm tên, tài khoản, chức danh" aria-label="Tìm tài khoản" className={ui.input} />
          <button className={ui.ghost}>Tìm</button>
        </form>
      </div>
      {list.length === 0 ? (
        <EmptyState title="Không có tài khoản phù hợp" description="Đổi bộ lọc hoặc thêm tài khoản mới." action={sp.q || status !== 'all' ? <Link className={ui.ghost} href="/admin/users">Xoá bộ lọc</Link> : undefined} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tài khoản</TableHead>
              <TableHead>Chức danh, cơ sở</TableHead>
              <TableHead className="hidden lg:table-cell">Nhân viên</TableHead>
              <TableHead className="hidden md:table-cell">Đăng nhập gần nhất</TableHead>
              <TableHead className="hidden md:table-cell">Trạng thái</TableHead>
              <TableHead><span className="sr-only">Thao tác</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((u) => (
              <TableRow key={u.id}>
                <TableCell>
                  <div className="font-medium">{u.fullName}</div>
                  <div className="text-xs text-muted-foreground">{u.username}</div>
                  <div className="mt-1 md:hidden">{u.isActive ? <Badge variant="success" className="whitespace-nowrap">Hoạt động</Badge> : <Badge variant="destructive" className="whitespace-nowrap">Khoá</Badge>}</div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {u.positions.map((p) => (
                      <Badge key={p.id} variant="outline" title={p.position.department}>
                        {p.position.name} · {p.propertyId ? pname.get(p.propertyId) ?? '?' : 'Toàn chuỗi'}
                      </Badge>
                    ))}
                    {u.roles.map((r, i) => (
                      <Badge key={`r${i}`} variant={r.role === 'ADMIN' ? 'gold' : 'secondary'} title="Vai trò gán trực tiếp">
                        {ROLE_VI[r.role] ?? r.role} · {r.propertyId ? pname.get(r.propertyId) ?? '?' : 'Toàn chuỗi'}
                      </Badge>
                    ))}
                    {u.positions.length + u.roles.length === 0 && <span className="text-xs text-muted-foreground">Chưa có quyền</span>}
                  </div>
                </TableCell>
                <TableCell className="hidden lg:table-cell text-sm">{u.employee ? `${u.employee.code} ${u.employee.fullName}` : <span className="text-muted-foreground">Chưa liên kết</span>}</TableCell>
                <TableCell className="hidden md:table-cell text-sm tabular-nums">{when(u.lastLoginAt)}</TableCell>
                <TableCell className="hidden max-w-56 md:table-cell">
                  {u.isActive ? <Badge variant="success" className="whitespace-nowrap">Hoạt động</Badge> : <Badge variant="destructive" title={u.lockReason ?? ''}>Khoá{u.lockReason ? `: ${u.lockReason}` : ''}</Badge>}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  <Link href={`/admin/users/${u.id}/sessions`} className={`${ui.small} mr-1`}>Thiết bị</Link>
                  <UserDialog user={u} grant={grant} self={u.id === me.id} employees={employees} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
