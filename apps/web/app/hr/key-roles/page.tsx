import { AddSheet } from '@/components/pms/add-sheet';
import { COVERAGE_FLAG_LABEL, fmtDate, fmtDateTime, KEY_ROLE_LABEL, type KeyRole } from '@lc/shared';
import Link from 'next/link';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { ActingForm, AssignForm, RevokeActing, RevokeKeyRole } from './client';
import type { ActingOptions, ActingRow, Candidate, KeyMatrix } from './types';
import { ui } from '@/lib/ui';

const FLAG_VARIANT = { OK: 'success', ZERO_BACKUP_COVERAGE: 'warning', NO_PRIMARY: 'destructive' } as const;
const STATE_LABEL: Record<ActingRow['state'], string> = { ACTIVE: 'Đang hiệu lực', SCHEDULED: 'Chưa tới giờ', EXPIRED: 'Đã hết hạn', REVOKED: 'Đã thu hồi' };
const STATE_VARIANT = { ACTIVE: 'success', SCHEDULED: 'info', EXPIRED: 'secondary', REVOKED: 'secondary' } as const;

/** Phase 159: vị trí then chốt có người phụ trách và người dự phòng được chứng nhận; quyền thay có thời hạn */
export default async function KeyRolesPage(props0: { searchParams: Promise<{ view?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const roleAt = (roles: string[], pid: string) => isAdmin || me.roles.some((r) => roles.includes(r.role) && (r.propertyId === null || r.propertyId === pid));
  const permAt = (code: string, pid: string) => isAdmin || !!me.perms?.some((x) => (x.propertyId === null || x.propertyId === pid) && x.codes.includes(code));
  const keyProps = props.filter((p) => roleAt(['MANAGER', 'HR'], p.id) && permAt('HR.KEYROLE', p.id));
  const actProps = props.filter((p) => p.status !== 'CLOSED' && roleAt(['MANAGER'], p.id) && permAt('HR.ACTING', p.id));
  const seeActing = props.some((p) => roleAt(['MANAGER', 'HR'], p.id) && (permAt('HR.ACTING', p.id) || permAt('HR.KEYROLE', p.id)));
  if (!keyProps.length && !seeActing) return <EmptyState title="Chỉ quản lý và nhân sự có quyền vị trí then chốt xem được trang này" />;
  const view = searchParams.view === 'all' ? 'all' : 'live';
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const [matrix, candidates, acting, options] = await Promise.all([
    keyProps.length ? api<KeyMatrix>('/hr/key-roles').catch(() => null) : Promise.resolve(null),
    keyProps.length ? api<Candidate[]>('/hr/key-roles/candidates').catch(() => [] as Candidate[]) : Promise.resolve([] as Candidate[]),
    seeActing ? api<{ maxDays: number; rows: ActingRow[] }>(`/hr/acting?view=${view}`).catch(() => null) : Promise.resolve(null),
    actProps.length ? api<ActingOptions>('/hr/acting/options').catch(() => null) : Promise.resolve(null),
  ]);
  const pname = new Map(props.map((p) => [p.id, p.name]));
  const cells = matrix?.properties.flatMap((p) => p.roles) ?? [];
  const noPrimary = cells.filter((c) => c.flag === 'NO_PRIMARY').length;
  const zeroBackup = cells.filter((c) => c.flag === 'ZERO_BACKUP_COVERAGE').length;
  const soon = cells.flatMap((c) => c.people).filter((x) => x.expiresSoon).length;
  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader title="Vị trí then chốt" description="Kế toán trưởng, kiểm toán đêm, trưởng buồng phòng, trưởng kỹ thuật và trưởng xưởng cần một người phụ trách và ít nhất một người dự phòng đã được đào tạo hoặc chứng nhận. Thiếu người dự phòng là điểm hỏng đơn lẻ, được báo hằng tháng và đưa vào sổ rủi ro. Khi ai đó vắng, giao quyền thay có thời hạn thay vì cho mượn tài khoản." actions={<Link href="/hr" className="rounded-md border border-border px-3 py-1.5 text-sm">Về nhân sự</Link>} add={matrix && <AddSheet variant="primary" label="Phân công vị trí"><AssignForm properties={matrix.properties.map((p) => ({ id: p.propertyId, name: p.name, roles: p.roles.map((r) => r.roleCode) }))} chainEditable={matrix.chainEditable} candidates={candidates} today={today} /></AddSheet>} />
      {matrix && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Vị trí cần theo dõi" value={cells.length} />
            <Stat label="Chưa có người phụ trách" value={<span className={noPrimary ? 'text-destructive' : ''}>{noPrimary}</span>} />
            <Stat label="Không có người dự phòng" value={<span className={zeroBackup ? 'text-warning' : ''}>{zeroBackup}</span>} />
            <Stat label="Chứng nhận hết hạn trong 30 ngày" value={soon} />
          </div>
          <section className="space-y-3">
            <h2 className="font-medium">Độ phủ theo cơ sở</h2>
            {matrix.properties.map((p) => (
              <div key={p.propertyId} className="rounded-lg border border-border p-3">
                <div className="mb-1 font-medium">{p.name}</div>
                <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                  <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Vị trí</th><th>Độ phủ</th><th>Người phụ trách</th><th>Người dự phòng</th></tr></thead>
                  <tbody>
                    {p.roles.map((c) => (
                      <tr key={c.roleCode} className="border-t border-border align-top">
                        <td className="py-1.5 whitespace-nowrap">{c.label}</td>
                        <td><Badge variant={FLAG_VARIANT[c.flag]}>{COVERAGE_FLAG_LABEL[c.flag]}</Badge></td>
                        {(['PRIMARY', 'BACKUP'] as const).map((k) => (
                          <td key={k} className="space-y-1 py-1.5">
                            {c.people.filter((x) => x.kind === k).length === 0 ? <span className="text-muted-foreground">Chưa có</span> : c.people.filter((x) => x.kind === k).map((x) => (
                              <div key={x.id} className={cn(!x.live && 'opacity-60')}>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span>{x.code} {x.fullName}</span>
                                  {x.chain && <Badge variant="outline">Toàn chuỗi</Badge>}
                                  {x.homePropertyId !== p.propertyId && !x.chain && <span className="text-xs text-muted-foreground">({pname.get(x.homePropertyId) ?? x.homePropertyId})</span>}
                                  {x.why && <Badge variant="destructive">{x.why}</Badge>}
                                  {x.expiresSoon && <Badge variant="warning">Sắp hết hạn</Badge>}
                                  {(!x.chain || matrix.chainEditable) && <RevokeKeyRole id={x.id} who={`${x.fullName}, ${c.label}`} />}
                                </div>
                                {(x.certificationRef || x.validUntil) && <div className="text-xs text-muted-foreground">{x.certificationRef}{x.certifiedOn && `, cấp ${fmtDate(x.certifiedOn)}`}{x.validUntil && `, hiệu lực đến ${fmtDate(x.validUntil)}`}</div>}
                              </div>
                            ))}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              </div>
            ))}
          </section>
        </>
      )}
      {acting && (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-medium">Quyền thay có thời hạn</h2>
            <div className="flex gap-1 text-sm">
              <Link href="/hr/key-roles" aria-current={view === 'live' ? 'page' : undefined} className={cn('rounded-md px-2 py-1', view === 'live' ? 'bg-secondary' : 'text-muted-foreground')}>Đang và sắp hiệu lực</Link>
              <Link href="/hr/key-roles?view=all" aria-current={view === 'all' ? 'page' : undefined} className={cn('rounded-md px-2 py-1', view === 'all' ? 'bg-secondary' : 'text-muted-foreground')}>Tất cả</Link>
            </div>
          </div>
          {options && <ActingForm properties={actProps.map((p) => ({ id: p.id, name: p.name }))} isAdmin={isAdmin} options={options} today={today} />}
          {acting.rows.length === 0 ? <p className={ui.empty}>Không có quyền thay nào.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Người nhận</th><th>Chức danh</th><th>Cơ sở</th><th>Thời hạn</th><th>Lý do</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {acting.rows.map((r) => (
                  <tr key={r.id} className="border-t border-border align-top">
                    <td className="py-1">{r.delegate.fullName}<div className="text-xs text-muted-foreground">{r.delegate.username}{r.forUsername && `, thay ${r.forUsername}`}</div></td>
                    <td>{r.position.name}{r.keyRole && <div className="text-xs text-muted-foreground">{KEY_ROLE_LABEL[r.keyRole as KeyRole] ?? r.keyRole}</div>}</td>
                    <td>{r.propertyId ? pname.get(r.propertyId) ?? r.propertyId : 'Toàn chuỗi'}</td>
                    <td className="whitespace-nowrap">{fmtDateTime(r.startsAt)}<div>{fmtDateTime(r.endsAt)}</div></td>
                    <td className="whitespace-normal max-w-[14rem]">{r.reason}<div className="text-xs text-muted-foreground">Giao bởi {r.createdBy}{r.revokedBy && `, thu hồi bởi ${r.revokedBy}: ${r.revokeReason ?? ''}`}</div></td>
                    <td><Badge variant={STATE_VARIANT[r.state]}>{STATE_LABEL[r.state]}</Badge></td>
                    <td className="text-right">{r.canRevoke && <RevokeActing id={r.id} who={`${r.delegate.fullName} thay ${r.position.name}`} />}</td>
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
