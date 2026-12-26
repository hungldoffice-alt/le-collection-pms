import Link from 'next/link';
import { Check } from 'lucide-react';
import type { Me, PermCatalog, PositionRow } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import { LinkTabs } from '@/components/ui/link-tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { LoadTemplatesButton, PositionDialog } from '../admin-client';
import { ROLE_ORDER, ROLE_VI } from '../labels';

const TABS = [
  ['matrix', 'Ma trận quyền'],
  ['list', 'Chức danh'],
  ['roles', 'Vai trò hệ thống'],
] as const;
type Tab = (typeof TABS)[number][0];
type SP = { tab?: string; dept?: string; module?: string };

/** Chức danh và phân quyền theo phân hệ (tham khảo ma trận phân quyền Smile FO/POS/BO, nhóm quyền Opera) */
export default async function PositionsPage(props: { searchParams: Promise<SP> }) {
  const sp = await props.searchParams;
  const [me, cat, positions] = await Promise.all([api<Me>('/auth/me'), api<PermCatalog>('/permissions'), api<PositionRow[]>('/positions')]);
  // Chức danh dùng chung mọi cơ sở: chỉ quản trị toàn hệ thống sửa; người quản lý tài khoản xem được
  const canEdit = me.roles.some((r) => r.role === 'ADMIN' && r.propertyId === null);
  const canView = canEdit || me.roles.some((r) => r.role === 'ADMIN') || !!me.perms?.some((p) => p.codes.includes('SYS.USER'));
  if (!canView && !me.roles.some((r) => r.role === 'MANAGER' || r.role === 'VIEWER'))
    return <EmptyState title="Bạn chưa được cấp quyền xem phân quyền" description="Liên hệ bộ phận CNTT hoặc quản trị hệ thống." action={<Link className={ui.ghost} href="/">Về trang chủ</Link>} />;
  const tab: Tab = (TABS.some(([k]) => k === sp.tab) ? sp.tab : 'matrix') as Tab;
  const depts = [...new Set(positions.map((p) => p.department))];
  const dept = depts.includes(sp.dept ?? '') ? sp.dept! : depts[0] ?? '';
  // Mặc định chỉ mở một phân hệ: cả ma trận dài ~20.000px; "Mọi phân hệ" vẫn chọn được
  const mod = sp.module === 'ALL' || cat.modules.some((m) => m.key === sp.module) ? sp.module! : cat.modules[0]?.key ?? 'ALL';
  const href = (patch: Partial<SP>) => `/admin/positions?${new URLSearchParams(Object.entries({ tab, dept, module: mod, ...patch }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Chức danh, phân quyền"
        description="Chức danh quyết định màn hình được mở (vai trò hệ thống) và từng thao tác được làm (quyền chi tiết). Gán chức danh cho tài khoản theo từng cơ sở ở trang Tài khoản."
        actions={
          canEdit ? (
            <div className="flex flex-wrap gap-2">
              <LoadTemplatesButton />
              <PositionDialog cat={cat} trigger={<button type="button" className={ui.primary}>Thêm chức danh</button>} />
            </div>
          ) : canView ? <span className="text-sm text-muted-foreground">Chỉ quản trị toàn hệ thống được thêm hoặc sửa chức danh</span> : undefined
        }
      />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Phân hệ" value={cat.modules.length} />
        <Stat label="Quyền chi tiết" value={cat.permissions.length} />
        <Stat label="Chức danh" value={positions.filter((p) => p.isActive).length} sub={`${depts.length} bộ phận`} />
        <Stat label="Người đang giữ chức danh" value={positions.reduce((s, p) => s + p.userCount, 0)} />
      </div>
      <LinkTabs active={tab} items={TABS.map(([k, label]) => ({ key: k, label, href: href({ tab: k }) }))} />
      {positions.length === 0 && tab !== 'roles' ? (
        <EmptyState title="Chưa có chức danh" description="Nạp bộ chức danh mẫu theo khách sạn 4-5 sao rồi chỉnh lại cho phù hợp." action={canEdit ? <LoadTemplatesButton /> : undefined} />
      ) : (
        <>
          {tab === 'matrix' && <Matrix cat={cat} positions={positions.filter((p) => p.department === dept)} depts={depts} dept={dept} mod={mod} href={href} canEdit={canEdit} />}
          {tab === 'list' && <PositionList cat={cat} positions={positions} depts={depts} canEdit={canEdit} />}
        </>
      )}
      {tab === 'roles' && <Roles cat={cat} />}
    </div>
  );
}

function Chips({ items, active, href }: { items: { key: string; label: string }[]; active: string; href: (k: string) => string }) {
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-1">
      {items.map((i) => (
        <Link key={i.key} href={href(i.key)} aria-current={i.key === active ? 'page' : undefined} className={cn('whitespace-nowrap rounded-full border px-3 py-1 text-sm', i.key === active ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
          {i.label}
        </Link>
      ))}
    </div>
  );
}

function Matrix({ cat, positions, depts, dept, mod, href, canEdit }: { cat: PermCatalog; positions: PositionRow[]; depts: string[]; dept: string; mod: string; href: (p: Partial<SP>) => string; canEdit: boolean }) {
  const modules = cat.modules.filter((m) => mod === 'ALL' || m.key === mod);
  return (
    <div className="space-y-3">
      <Chips items={depts.map((d) => ({ key: d, label: d }))} active={dept} href={(d) => href({ dept: d })} />
      <Chips items={[{ key: 'ALL', label: 'Mọi phân hệ' }, ...cat.modules.map((m) => ({ key: m.key, label: m.label }))]} active={mod} href={(m) => href({ module: m })} />
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 bg-muted/60">
            <tr>
              <th className="sticky left-0 z-10 min-w-64 bg-muted px-3 py-2 text-left font-medium">Quyền</th>
              {positions.map((p) => (
                <th key={p.id} className="min-w-24 px-2 py-2 text-center align-bottom font-medium">
                  {canEdit ? <PositionDialog cat={cat} position={p} trigger={<button type="button" className="font-medium underline-offset-2 hover:underline">{p.name}</button>} /> : p.name}
                  <div className="text-2xs font-normal text-muted-foreground">{p.code}{p.isActive ? '' : ' (ngưng)'}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {modules.map((m) => (
              <MatrixModule key={m.key} m={m} cat={cat} positions={positions} />
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">{canEdit ? 'Bấm tên chức danh để sửa quyền. ' : ''}Quyền có nhãn Nhạy cảm cần cân nhắc trước khi cấp. Cột Smile là mã tham chiếu trong quy định phân quyền Smile.</p>
    </div>
  );
}

function MatrixModule({ m, cat, positions }: { m: PermCatalog['modules'][number]; cat: PermCatalog; positions: PositionRow[] }) {
  const perms = cat.permissions.filter((p) => p.module === m.key);
  return (
    <>
      <tr className="border-t bg-secondary/40">
        <td className="sticky left-0 z-10 bg-secondary px-3 py-1.5 font-semibold" colSpan={1}>
          {m.label} <span className="font-normal text-muted-foreground">({m.smile})</span>
        </td>
        {positions.map((p) => (
          <td key={p.id} className="px-2 py-1.5 text-center text-xs text-muted-foreground tabular-nums">
            {perms.filter((x) => p.perms.includes(x.code)).length}/{perms.length}
          </td>
        ))}
      </tr>
      {perms.map((x) => (
        <tr key={x.code} className="border-t">
          <td className="sticky left-0 z-10 bg-card px-3 py-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {x.label}
              {x.sensitive && <Badge variant="warning">Nhạy cảm</Badge>}
            </div>
            <div className="text-2xs text-muted-foreground">{x.code} · Smile: {x.smile}</div>
          </td>
          {positions.map((p) => (
            <td key={p.id} className="px-2 py-1.5 text-center">
              {p.perms.includes(x.code) ? <Check aria-label="Có quyền" className="mx-auto size-4 text-success" /> : <span aria-label="Không" className="text-muted-foreground/40">·</span>}
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

function PositionList({ cat, positions, depts, canEdit }: { cat: PermCatalog; positions: PositionRow[]; depts: string[]; canEdit: boolean }) {
  return (
    <div className="space-y-5">
      {depts.map((d) => (
        <section key={d} className="space-y-2">
          <h2 className="font-display text-lg">{d}</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Chức danh</TableHead>
                <TableHead className="hidden md:table-cell">Vai trò hệ thống</TableHead>
                <TableHead className="text-right">Quyền</TableHead>
                <TableHead className="text-right">Người giữ</TableHead>
                <TableHead><span className="sr-only">Thao tác</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {positions.filter((p) => p.department === d).map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <div className="font-medium">{p.name} {!p.isActive && <Badge variant="outline">Ngưng dùng</Badge>}</div>
                    <div className="text-xs text-muted-foreground">{p.code}</div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <div className="flex flex-wrap gap-1">{p.roles.map((r) => <Badge key={r} variant="outline">{ROLE_VI[r] ?? r}</Badge>)}</div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{p.perms.length}/{cat.permissions.length}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.userCount}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">{canEdit && <PositionDialog cat={cat} position={p} trigger={<button type="button" className={ui.small}>Sửa</button>} />}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ))}
    </div>
  );
}

function Roles({ cat }: { cat: PermCatalog }) {
  const roles = [...cat.roles].sort((a, b) => ROLE_ORDER.indexOf(a.code) - ROLE_ORDER.indexOf(b.code));
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Vai trò hệ thống quyết định màn hình nào được mở. Tài khoản cũ gán vai trò trực tiếp vẫn giữ nguyên quyền mặc định dưới đây. Chức danh có thể cấp ít hoặc nhiều hơn mặc định.</p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Vai trò</TableHead>
            <TableHead className="text-right">Quyền mặc định</TableHead>
            <TableHead className="hidden md:table-cell">Theo phân hệ</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {roles.map((r) => (
            <TableRow key={r.code}>
              <TableCell>
                <div className="font-medium">{ROLE_VI[r.code] ?? r.label}</div>
                <div className="text-xs text-muted-foreground">{r.code}</div>
              </TableCell>
              <TableCell className="text-right tabular-nums">{r.perms.length}</TableCell>
              <TableCell className="hidden md:table-cell">
                <div className="flex flex-wrap gap-1">
                  {cat.modules.map((m) => {
                    const n = cat.permissions.filter((p) => p.module === m.key && r.perms.includes(p.code)).length;
                    return n ? <Badge key={m.key} variant="outline">{m.label} {n}</Badge> : null;
                  })}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
