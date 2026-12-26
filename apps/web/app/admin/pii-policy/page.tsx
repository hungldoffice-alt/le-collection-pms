import Link from 'next/link';
import { Eye, EyeOff, FileDown, Lock, ScanEye } from 'lucide-react';
import { guestIdLevel, PII_STORAGE_RULES, PII_SURFACES, PII_VIEW_LABEL, piiAccess, piiAccessForRole, ROLE_LABELS, type PiiAccessCell, type PiiView, type RoleCode } from '@lc/shared';
import type { Me, PositionRow } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import { LinkTabs } from '@/components/ui/link-tabs';
import { cn } from '@/lib/utils';
import { ROLE_ORDER } from '../labels';
import { ui } from '@/lib/ui';

const TABS = [
  ['positions', 'Theo chức danh'],
  ['roles', 'Theo vai trò hệ thống'],
  ['screens', 'Theo màn hình'],
] as const;
type Tab = (typeof TABS)[number][0];

const VIEW_TONE: Record<PiiView, 'success' | 'warning' | 'info' | 'outline'> = { FULL: 'warning', REVEAL: 'info', MASKED: 'success', NONE: 'outline' };
const VIEW_ICON: Record<PiiView, typeof Eye> = { FULL: Eye, REVEAL: ScanEye, MASKED: EyeOff, NONE: Lock };
const LEVEL_TEXT: Record<PiiView, string> = {
  FULL: 'Thấy đầy đủ số giấy tờ khách ở ít nhất một màn hình',
  REVEAL: 'Che, được bấm xem đủ có ghi lý do',
  MASKED: 'Chỉ thấy 4 số cuối',
  NONE: 'Không thấy số giấy tờ khách',
};

/** Chính sách che dữ liệu cá nhân: chức danh / vai trò nào thấy đầy đủ, ai thấy bị che, ở màn hình nào (đọc từ phân quyền thật) */
export default async function PiiPolicyPage(props: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await props.searchParams;
  const me = await api<Me>('/auth/me');
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  if (!isAdmin && !me.perms?.some((p) => p.codes.includes('SYS.USER')) && !me.roles.some((r) => r.role === 'MANAGER'))
    return <EmptyState title="Bạn chưa được cấp quyền xem chính sách này" description="Trang dành cho quản lý và quản trị hệ thống." action={<Link className={ui.ghost} href="/">Về trang chủ</Link>} />;
  const positions = (await api<PositionRow[]>('/positions').catch(() => [] as PositionRow[])).filter((p) => p.isActive);
  const tab: Tab = (TABS.some(([k]) => k === sp.tab) ? sp.tab : 'positions') as Tab;

  const rows = positions.map((p) => ({ p, cells: piiAccess(p.roles, p.perms) }));
  const count = (v: PiiView) => rows.filter((r) => guestIdLevel(r.cells) === v).length;
  const holders = (v: PiiView) => rows.filter((r) => guestIdLevel(r.cells) === v).reduce((s, r) => s + r.p.userCount, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Che dữ liệu cá nhân"
        description="Ai thấy đầy đủ số CCCD, hộ chiếu, liên hệ của khách và giấy tờ của nhân viên, ai chỉ thấy 4 số cuối. Bảng này tính từ chức danh và quyền đang cấp; muốn đổi thì sửa quyền ở trang Chức danh, phân quyền."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link className="rounded-full border px-4 py-2.5 text-sm hover:bg-secondary" href="/admin/positions">Chức danh, phân quyền</Link>
            <Link className="rounded-full border px-4 py-2.5 text-sm hover:bg-secondary" href="/admin/audit?action=guest.pii_access">Nhật ký xem giấy tờ</Link>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Thấy đầy đủ (ít nhất 1 màn hình)" value={count('FULL')} sub={`chức danh · ${holders('FULL')} người`} />
        <Stat label="Bấm xem có lý do" value={count('REVEAL')} sub={`chức danh · ${holders('REVEAL')} người`} />
        <Stat label="Chỉ 4 số cuối" value={count('MASKED')} sub={`chức danh · ${holders('MASKED')} người`} />
        <Stat label="Không thấy giấy tờ khách" value={count('NONE')} sub={`chức danh · ${holders('NONE')} người`} />
      </div>

      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {PII_STORAGE_RULES.map((r) => (
          <div key={r.title} className="rounded-2xl border bg-card p-4">
            <div className="font-medium">{r.title}</div>
            <p className="mt-1 text-sm text-muted-foreground">{r.text}</p>
          </div>
        ))}
      </section>

      <Legend />
      <LinkTabs active={tab} items={TABS.map(([k, label]) => ({ key: k, label, href: `/admin/pii-policy?tab=${k}` }))} />

      {tab === 'positions' &&
        (rows.length === 0 ? (
          <EmptyState title="Chưa có chức danh" description="Nạp chức danh mẫu ở trang Chức danh, phân quyền. Tài khoản gán vai trò trực tiếp xem ở tab Theo vai trò hệ thống." action={<Link className={ui.ghost} href="/admin/positions">Mở Chức danh, phân quyền</Link>} />
        ) : (
          <AccessTable
            first="Chức danh"
            rows={rows
              .sort((a, b) => a.p.department.localeCompare(b.p.department, 'vi') || a.p.name.localeCompare(b.p.name, 'vi'))
              .map(({ p, cells }) => ({ key: p.id, title: p.name, sub: `${p.code} · ${p.department} · ${p.userCount} người giữ`, cells }))}
          />
        ))}

      {tab === 'roles' && (
        <>
          <p className="text-sm text-muted-foreground">Tài khoản gán vai trò trực tiếp (không qua chức danh) có bộ quyền mặc định của vai trò. Tài khoản Chỉ xem và Kiểm toán độc lập không mở được trang có giấy tờ.</p>
          <AccessTable
            first="Vai trò"
            rows={[...ROLE_ORDER, 'EXTERNAL_AUDITOR']
              .filter((r): r is RoleCode => r in ROLE_LABELS)
              .map((r) => ({ key: r, title: ROLE_LABELS[r], sub: r, cells: piiAccessForRole(r) }))}
          />
        </>
      )}

      {tab === 'screens' && <Screens />}
    </div>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap gap-2 text-sm">
      {(['FULL', 'REVEAL', 'MASKED', 'NONE'] as const).map((v) => (
        <Cell key={v} view={v} />
      ))}
      <span className="inline-flex items-center gap-1 text-muted-foreground"><FileDown className="size-4" aria-hidden /> được xuất file có số đầy đủ (ghi nhật ký)</span>
    </div>
  );
}

function Cell({ view, exp }: { view: PiiView; exp?: boolean }) {
  const Icon = VIEW_ICON[view];
  return (
    <span className="inline-flex items-center gap-1">
      <Badge variant={VIEW_TONE[view]} className={cn('gap-1 whitespace-nowrap', view === 'NONE' && 'text-muted-foreground')}>
        <Icon className="size-3.5" aria-hidden />
        {PII_VIEW_LABEL[view]}
      </Badge>
      {exp && <FileDown className="size-4 text-muted-foreground" aria-label="Được xuất file" />}
    </span>
  );
}

function AccessTable({ first, rows }: { first: string; rows: { key: string; title: string; sub: string; cells: PiiAccessCell[] }[] }) {
  return (
    <div tabIndex={0} role="region" aria-label="Bảng chính sách dữ liệu cá nhân" className="overflow-x-auto rounded-2xl border">
      <table className="w-full border-collapse text-sm">
        <thead className="bg-muted/60">
          <tr>
            <th className="sticky left-0 z-10 min-w-56 bg-muted px-3 py-2 text-left font-medium">{first}</th>
            <th className="min-w-44 px-3 py-2 text-left font-medium">Giấy tờ khách</th>
            {PII_SURFACES.map((s) => (
              <th key={s.key} className="min-w-40 px-3 py-2 text-left align-bottom font-medium">{s.screen}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const level = guestIdLevel(r.cells);
            return (
              <tr key={r.key} className="border-t">
                <td className="sticky left-0 z-10 bg-card px-3 py-2">
                  <div className="font-medium">{r.title}</div>
                  <div className="text-xs text-muted-foreground">{r.sub}</div>
                </td>
                <td className="px-3 py-2 text-xs text-muted-foreground">{LEVEL_TEXT[level]}</td>
                {r.cells.map((c) => (
                  <td key={c.surface} className="px-3 py-2"><Cell view={c.view} exp={c.canExport} /></td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Screens() {
  return (
    <div className="space-y-3">
      {PII_SURFACES.map((s) => (
        <div key={s.key} className="rounded-2xl border bg-card p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={s.href} className="lc-row-link font-medium underline-offset-2 hover:underline">{s.screen}</Link>
            <Cell view={s.base} />
            {s.revealPerm && <Cell view="REVEAL" />}
          </div>
          <p className="mt-1 text-sm">{s.data}</p>
          <p className="mt-1 text-sm text-muted-foreground">{s.why}</p>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>Mở được: {s.roles.map((r) => ROLE_LABELS[r]).join(', ')}{s.openPerm ? ` (cần quyền ${s.openPerm})` : ''}</span>
            {s.revealPerm && <span>Bấm xem đủ: quyền {s.revealPerm}</span>}
            {s.exportPerm && <span>Xuất file: quyền {s.exportPerm}</span>}
            {s.audit && <Link className={`${ui.link} -ml-2`} href={`/admin/audit?action=${s.audit}`}>Nhật ký {s.audit}</Link>}
          </div>
        </div>
      ))}
    </div>
  );
}
