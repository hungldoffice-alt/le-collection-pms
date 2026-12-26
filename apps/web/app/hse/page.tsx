import { AddSheet } from '@/components/pms/add-sheet';
import {
  CERT_STATUS_LABEL, CHEM_AREA_LABEL, DRILL_LABEL, DRILL_STATE_LABEL, fmtDate, fmtDateTime, GHS_LABEL, HEALTH_RESULT_LABEL, HSE_CERT_KINDS, HSE_CERT_LABEL, HSE_DEPARTMENT_LABEL,
  INCIDENT_KIND_LABEL, INCIDENT_STATUS_LABEL, INJURY_SEVERITY_LABEL, PPE_LABEL, PPE_STATE_LABEL, ROOT_CAUSE_LABEL, SAFETY_ROLE_LABEL, statutoryPeriod,
} from '@lc/shared';
import Link from 'next/link';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Badge } from '@/components/ui/badge';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { ActionDone, ActionForm, ActionVerify, CertForm, CloseIncident, DrillForm, DutyTick, InvestigateForm, PpeIssueForm, ReportIncident, RevokeCert, RuleForm, SdsForm, WithdrawSds } from './client';
import type { CertMatrix, ChemBoard, CoverageBoard, IncidentList, IncidentReport, IncidentView, Person } from './types';
import { ui } from '@/lib/ui';

const L = <T extends string>(m: Record<T, string>, k: string | null | undefined) => (k ? m[k as T] ?? k : '—');
const CERT_VARIANT = { VALID: 'success', EXPIRING: 'warning', EXPIRED: 'destructive', MISSING: 'outline', UNFIT: 'destructive' } as const;
const STATE_VARIANT = { OK: 'success', DUE_SOON: 'warning', OVERDUE: 'destructive', NEVER: 'outline' } as const;
const INC_VARIANT: Record<string, 'info' | 'warning' | 'secondary' | 'success'> = { OPEN: 'info', INVESTIGATING: 'warning', ACTIONS: 'warning', CLOSED: 'secondary' };
const ACTION_LABEL = { OPEN: 'Đang làm', DONE: 'Chờ xác nhận', VERIFIED: 'Đã xác nhận' } as const;
const dept = (d: string | null | undefined) => (d ? HSE_DEPARTMENT_LABEL[d.toUpperCase()] ?? d : '—');
const TABS = [['incidents', 'Sự cố, tai nạn'], ['certs', 'Giấy sức khoẻ, chứng chỉ'], ['coverage', 'Trực an toàn, diễn tập'], ['chemicals', 'Hoá chất, đồ bảo hộ']] as const;
type Tab = (typeof TABS)[number][0];
const STAFF = ['MANAGER', 'FRONT_OFFICE', 'ACCOUNTANT', 'HOUSEKEEPING', 'SPA', 'FNB', 'SALES', 'STOREKEEPER', 'HR'];

/**
 * Phase 169–172: an toàn, vệ sinh lao động. Giấy khám sức khoẻ và tập huấn ATTP theo bộ phận, người trực PCCC / cứu hộ / sơ cứu mỗi ca và diễn tập,
 * phiếu an toàn hoá chất (SDS) và cấp phát đồ bảo hộ, sổ sự cố / tai nạn lao động có điều tra nguyên nhân, hành động khắc phục và báo cáo định kỳ.
 */
export default async function HsePage(
  props0: { searchParams: Promise<{ property?: string; tab?: string; i?: string; year?: string; half?: string; all?: string; status?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const at = (roles: string[], pid: string) => isAdmin || me.roles.some((r) => roles.includes(r.role) && (r.propertyId === null || r.propertyId === pid));
  const perm = (code: string, pid: string) => isAdmin || !!me.perms?.some((x) => (x.propertyId === null || x.propertyId === pid) && x.codes.includes(code));
  const can = {
    incidents: (pid: string) => at(STAFF, pid),
    certs: (pid: string) => at(['MANAGER', 'HR'], pid),
    coverage: (pid: string) => at(['MANAGER', 'HR'], pid),
    chemicals: (pid: string) => at(['MANAGER', 'HR', 'HOUSEKEEPING', 'STOREKEEPER'], pid),
  };
  const mine = props.filter((p) => p.status !== 'CLOSED' && can.incidents(p.id));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Trang an toàn lao động dành cho nhân viên các cơ sở" />;
  const tabs = TABS.filter(([k]) => can[k](pid));
  const tab: Tab = (tabs.find(([k]) => k === searchParams.tab)?.[0] ?? 'incidents') as Tab;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const href = (q: Record<string, string | undefined>) => `/hse?${new URLSearchParams(Object.entries({ property: pid, tab, ...q }).filter((e): e is [string, string] => !!e[1])).toString()}`;
  const manageInc = perm('HSE.INCIDENT', pid) && at(['MANAGER', 'HR'], pid);
  const needPeople = tab === 'certs' || tab === 'coverage' || (tab === 'incidents' && manageInc);
  // kỳ báo cáo đang đến hạn: 01/01–10/01 cả năm trước, 11/01–05/7 sáu tháng đầu năm nay, sau đó cả năm nay
  const md = today.slice(5);
  const dueYear = md <= '01-10' ? Number(today.slice(0, 4)) - 1 : Number(today.slice(0, 4));
  const dueHalf: 'H1' | 'FY' = md <= '01-10' || md > '07-05' ? 'FY' : 'H1';
  const year = Number(searchParams.year) >= 2020 && Number(searchParams.year) <= 2100 ? Number(searchParams.year) : dueYear;
  const half: 'H1' | 'FY' = searchParams.half === 'H1' || searchParams.half === 'FY' ? searchParams.half : dueHalf;
  const [matrix, coverage, chem, incidents, inc, report] = await Promise.all([
    needPeople ? api<CertMatrix>(`/properties/${pid}/hse/certificates`).catch(() => null) : Promise.resolve(null),
    tab === 'coverage' ? api<CoverageBoard>(`/properties/${pid}/hse/coverage`).catch(() => null) : Promise.resolve(null),
    tab === 'chemicals' ? api<ChemBoard>(`/properties/${pid}/hse/chemicals${searchParams.all ? '?view=all' : ''}`).catch(() => null) : Promise.resolve(null),
    tab === 'incidents' ? api<IncidentList>(`/properties/${pid}/hse/incidents${searchParams.status === 'all' ? '?status=all' : ''}`).catch(() => null) : Promise.resolve(null),
    tab === 'incidents' && searchParams.i && /^[0-9a-f-]{36}$/.test(searchParams.i) ? api<IncidentView>(`/hse/incidents/${searchParams.i}`).catch(() => null) : Promise.resolve(null),
    tab === 'incidents' && manageInc ? api<IncidentReport>(`/properties/${pid}/hse/incident-report?year=${year}&half=${half}`).catch(() => null) : Promise.resolve(null),
  ]);
  const people: Person[] = (matrix?.rows ?? []).map((r) => ({ id: r.id, code: r.code, fullName: r.fullName, department: r.department }));

  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader title="An toàn lao động" description="Mọi nhân viên báo được sự cố và việc suýt xảy ra tai nạn. Nhân sự, quản lý theo dõi giấy khám sức khoẻ, tập huấn an toàn thực phẩm, người trực PCCC / cứu hộ mỗi ca, phiếu an toàn hoá chất và đồ bảo hộ." />
      <PropertyChips items={mine.map((p) => ({ id: p.id, name: p.name }))} active={pid} href={(id) => `/hse?property=${id}&tab=${tab}`} />
      <nav aria-label="Trang con" className="flex flex-wrap gap-1 border-b border-border text-sm">
        {tabs.map(([k, label]) => <Link key={k} href={`/hse?property=${pid}&tab=${k}`} className={cn('-mb-px inline-flex min-h-11 items-center border-b-2 px-3', k === tab ? 'border-primary font-medium' : 'border-transparent text-muted-foreground')}>{label}</Link>)}
      </nav>

      {tab === 'incidents' && (
        !incidents ? <EmptyState title="Không đọc được sổ sự cố" /> : (
          <div className="space-y-5">
            {inc && <IncidentDetail inc={inc} today={today} people={people} manage={manageInc && !!inc.duties} back={href({ i: undefined })} />}
            <section className="space-y-2">
              <h2 className="text-base font-semibold">Báo sự cố, suýt xảy ra tai nạn</h2>
              <ReportIncident pid={pid} today={today} canManage={manageInc} people={people} />
            </section>
            <section className="space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-base font-semibold">{incidents.canManage ? 'Sổ sự cố của cơ sở' : 'Báo cáo của tôi'}</h2>
                <Link className={ui.link} href={href({ status: searchParams.status === 'all' ? undefined : 'all' })}>{searchParams.status === 'all' ? 'Chỉ xem sự cố chưa đóng' : 'Xem cả sự cố đã đóng'}</Link>
              </div>
              {!incidents.rows.length ? <p className={ui.empty}>Chưa có sự cố nào.</p> : (
                <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                  <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Mã</th><th>Lúc</th><th>Loại</th><th>Nơi xảy ra</th>{incidents.canManage && <th className="text-right">Người bị nạn</th>}{incidents.canManage && <th className="text-right">Ngày nghỉ</th>}<th className="text-right">Hành động</th><th>Trạng thái</th></tr></thead>
                  <tbody>
                    {incidents.rows.map((r) => (
                      <tr key={r.id} className={cn('border-t border-border', r.id === inc?.id && 'bg-muted/50')}>
                        <td className="py-1.5"><Link className="underline" href={href({ i: r.id })}>{r.code}</Link></td>
                        <td className="whitespace-nowrap">{fmtDateTime(r.occurredAt)}</td>
                        <td>{L(INCIDENT_KIND_LABEL, r.kind)}{r.severity && <Badge variant={r.severity === 'MINOR' ? 'outline' : 'destructive'} className="ml-1">{L(INJURY_SEVERITY_LABEL, r.severity)}</Badge>}</td>
                        <td className="max-w-[14rem] truncate">{r.location}</td>
                        {incidents.canManage && <td className="text-right tabular-nums">{r.injuredCount ?? 0}</td>}
                        {incidents.canManage && <td className="text-right tabular-nums">{r.daysLost ?? 0}</td>}
                        <td className="text-right tabular-nums">{r.actions ? `${r.actions - r.openActions}/${r.actions}` : '—'}{r.overdue > 0 && <span className="ml-1 text-xs text-destructive">{r.overdue} quá hạn</span>}</td>
                        <td><Badge variant={INC_VARIANT[r.status] ?? 'outline'}>{L(INCIDENT_STATUS_LABEL, r.status)}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              )}
            </section>
            {report && <PeriodReport report={report} year={year} half={half} href={href} />}
          </div>
        )
      )}

      {tab === 'certs' && (!matrix ? <EmptyState title="Không đọc được giấy tờ an toàn của nhân viên" /> : (
        <section className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Nhân viên đang làm" value={matrix.summary.employees} />
            <Stat label="Giấy bắt buộc" value={matrix.summary.required} />
            <Stat label="Thiếu hoặc hết hạn" value={<span className={matrix.summary.bad ? 'text-destructive' : 'text-success'}>{matrix.summary.bad}</span>} />
            <Stat label={`Hết hạn trong ${matrix.alertDays} ngày`} value={<span className={matrix.summary.expiring ? 'text-warning' : undefined}>{matrix.summary.expiring}</span>} />
          </div>
          <p className="text-xs text-muted-foreground">Bắt buộc: nhà hàng, bếp, xưởng nước cần khám sức khoẻ hằng năm và giấy tập huấn kiến thức an toàn thực phẩm; spa cần khám sức khoẻ. Người chưa đủ sức khoẻ hoặc thiếu giấy được báo trong cảnh báo nhân sự; xếp ca vẫn cho phép, quản lý tự quyết định.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Nhân viên</th><th>Bộ phận</th>{HSE_CERT_KINDS.map((k) => <th key={k} className="max-lg:min-w-[6.5rem]">{HSE_CERT_LABEL[k]}</th>)}</tr></thead>
              <tbody>
                {matrix.rows.map((r) => (
                  <tr key={r.id} className={cn('border-t border-border align-top', r.problems.length > 0 && 'bg-destructive/5')}>
                    <td className="py-1.5 whitespace-nowrap">{r.code}: {r.fullName}</td>
                    <td className="whitespace-nowrap">{dept(r.department)}</td>
                    {HSE_CERT_KINDS.map((k) => {
                      const c = r.cells[k];
                      if (!c.id && !c.required) return <td key={k} className="text-xs text-muted-foreground">—</td>;
                      return (
                        <td key={k} className="min-w-[8rem]">
                          <Badge variant={CERT_VARIANT[c.status]}>{CERT_STATUS_LABEL[c.status]}</Badge>
                          {c.expiresOn && <div className="text-xs text-muted-foreground">đến {fmtDate(c.expiresOn)}</div>}
                          {c.result && c.result !== 'FIT' && <div className="text-xs text-warning">{L(HEALTH_RESULT_LABEL, c.result)}{c.restriction && `: ${c.restriction}`}</div>}
                          {c.id && perm('HSE.CERT', pid) && <RevokeCert id={c.id} label={`${HSE_CERT_LABEL[k]} của ${r.code}: ${r.fullName}`} />}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {perm('HSE.CERT', pid) && (
            <section className="space-y-2 rounded-md border border-border p-3">
              <h2 className="text-base font-semibold">Ghi giấy mới</h2>
              <AddSheet label="Ghi giấy mới"><CertForm people={people} today={today} /></AddSheet>
              <p className="text-xs text-muted-foreground">Giấy đã ghi không sửa được; ghi nhầm thì thu hồi rồi ghi lại. Khám lại hoặc tập huấn lại thì ghi giấy mới, giấy cũ vẫn giữ trong lịch sử.</p>
            </section>
          )}
        </section>
      ))}

      {tab === 'coverage' && (!coverage ? <EmptyState title="Không đọc được lịch trực an toàn" /> : (
        <section className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label={`Ca thiếu người trực (${coverage.days} ngày tới)`} value={<span className={coverage.gaps ? 'text-destructive' : 'text-success'}>{coverage.gaps}</span>} />
            {coverage.drills.map((d) => <Stat key={d.kind} label={d.label} value={<Badge variant={STATE_VARIANT[d.state]}>{DRILL_STATE_LABEL[d.state]}</Badge>} sub={d.lastOn ? `Lần gần nhất ${fmtDate(d.lastOn)}${d.dueOn ? `, hạn ${fmtDate(d.dueOn)}` : ''}` : 'Chưa có biên bản'} />)}
          </div>
          <div className="space-y-2">
            <h2 className="text-base font-semibold">Quy định người trực mỗi ca</h2>
            {coverage.rules.length ? (
              <ul className="text-sm">{coverage.rules.map((r) => <li key={r.id} className={cn(!r.isActive && 'text-muted-foreground line-through')}>{L(SAFETY_ROLE_LABEL, r.role)}: ít nhất {r.minPerShift} người mỗi ca{r.windowStart && r.windowEnd ? `, trong khung ${r.windowStart}–${r.windowEnd}` : ''}<span className="ml-2 text-xs text-muted-foreground">({r.updatedBy}, {fmtDateTime(r.updatedAt)})</span></li>)}</ul>
            ) : <p className={ui.empty}>Chưa có quy định: chưa kiểm số người trực.</p>}
            {perm('HSE.SAFETY', pid) && <RuleForm pid={pid} rules={coverage.rules} />}
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-base font-semibold">Ca theo lịch xếp ca từ {fmtDate(coverage.from)}</h2>
              <Link className={ui.link} href={href({ all: searchParams.all ? undefined : '1' })}>{searchParams.all ? 'Chỉ xem ca thiếu' : 'Xem tất cả ca'}</Link>
            </div>
            {(() => {
              const cells = coverage.cells.filter((c) => searchParams.all || c.covered < c.required);
              if (!coverage.rules.some((r) => r.isActive)) return null;
              if (!cells.length) return <p className="text-sm text-success">Các ca đã xếp đều đủ người có chứng chỉ còn hạn.</p>;
              return (
                <div className="overflow-x-auto max-w-4xl"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                  <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Ngày</th><th>Ca</th><th>Vai trò</th><th className="text-right">Cần</th><th className="text-right">Có chứng chỉ</th><th className="text-right">Người trong ca</th><th>Người trực</th></tr></thead>
                  <tbody>
                    {cells.map((c) => (
                      <tr key={`${c.date}-${c.shiftId}-${c.role}`} className={cn('border-t border-border', c.covered < c.required && 'bg-destructive/5')}>
                        <td className="py-1 whitespace-nowrap">{fmtDate(c.date)}</td>
                        <td>{c.shiftName}</td>
                        <td>{L(SAFETY_ROLE_LABEL, c.role)}</td>
                        <td className="text-right tabular-nums">{c.required}</td>
                        <td className={cn('text-right tabular-nums', c.covered < c.required && 'font-medium text-destructive')}>{c.covered}</td>
                        <td className="text-right tabular-nums">{c.rostered}</td>
                        <td className="max-w-[18rem] whitespace-normal text-xs">{c.names.join(', ') || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              );
            })()}
          </div>
          <div className="space-y-2">
            <h2 className="text-base font-semibold">Người có chứng chỉ còn hạn</h2>
            {coverage.people.length ? (
              <div className="overflow-x-auto max-w-4xl"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Vai trò</th><th>Nhân viên</th><th>Bộ phận</th><th>Số chứng chỉ</th><th>Hết hạn</th></tr></thead>
                <tbody>{coverage.people.map((p) => <tr key={p.id} className="border-t border-border"><td className="py-1">{L(SAFETY_ROLE_LABEL, p.role)}</td><td>{p.code}: {p.fullName}</td><td>{dept(p.department)}</td><td>{p.certificateNo ?? '—'}</td><td>{p.expiresOn ? fmtDate(p.expiresOn) : '—'}</td></tr>)}</tbody>
              </table></div>
            ) : <p className={ui.empty}>Chưa ghi chứng chỉ PCCC, cứu hộ hay sơ cứu nào. Ghi ở thẻ Giấy sức khoẻ, chứng chỉ.</p>}
          </div>
          <div className="space-y-2">
            <h2 className="text-base font-semibold">Diễn tập</h2>
            {coverage.recentDrills.length > 0 && (
              <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Ngày</th><th>Loại</th><th className="text-right">Phút</th><th className="text-right">Người</th><th>Tình huống, nhận xét</th><th>Người ghi</th></tr></thead>
                <tbody>{coverage.recentDrills.map((d) => (
                  <tr key={d.id} className="border-t border-border align-top">
                    <td className="py-1 whitespace-nowrap">{fmtDate(d.heldOn)}</td><td>{L(DRILL_LABEL, d.kind)}{d.authorityPresent && <Badge variant="info" className="ml-1">Có cơ quan chức năng</Badge>}</td>
                    <td className="text-right tabular-nums">{d.durationMin}</td><td className="text-right tabular-nums">{d.participants}</td>
                    <td className="max-w-[24rem] whitespace-normal text-xs">{d.scenario}{d.findings && <div className="text-muted-foreground">Nhận xét: {d.findings}</div>}</td><td className="text-xs">{d.createdBy}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
            {perm('HSE.SAFETY', pid) && <div className="rounded-md border border-border p-3"><AddSheet label="Ghi buổi diễn tập"><DrillForm pid={pid} today={today} people={people} /></AddSheet></div>}
          </div>
        </section>
      ))}

      {tab === 'chemicals' && (!chem ? <EmptyState title="Không đọc được danh mục hoá chất" /> : (
        <section className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Phiếu an toàn đang dùng" value={chem.summary.sheets} />
            <Stat label={`Quá ${chem.reviewMonths / 12} năm chưa soát xét`} value={<span className={chem.summary.reviewDue ? 'text-warning' : undefined}>{chem.summary.reviewDue}</span>} />
            <Stat label="Hoá chất trong kho chưa có phiếu" value={<span className={chem.summary.unlisted ? 'text-destructive' : 'text-success'}>{chem.summary.unlisted}</span>} />
            <Stat label="Đồ bảo hộ cần cấp hoặc thay" value={<span className={chem.summary.ppeMissing ? 'text-warning' : 'text-success'}>{chem.summary.ppeMissing}</span>} />
          </div>
          {chem.unlisted.length > 0 && (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
              <p className="font-medium">Hoá chất đang tồn kho nhưng chưa có phiếu an toàn:</p>
              <ul className="mt-1 list-disc pl-5">{chem.unlisted.map((u) => <li key={u.id}>{u.code}: {u.name} <span className="text-xs text-muted-foreground">(tồn {u.qty})</span></li>)}</ul>
            </div>
          )}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-base font-semibold">Phiếu an toàn hoá chất (SDS)</h2>
              <Link className={ui.link} href={href({ all: searchParams.all ? undefined : '1' })}>{searchParams.all ? 'Chỉ xem phiếu đang dùng' : 'Xem cả phiếu đã ngừng'}</Link>
            </div>
            {chem.sheets.length ? (
              <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Hoá chất</th><th>Nguy hại</th><th>Khu dùng</th><th>Đồ bảo hộ</th><th>Soát xét</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
                <tbody>{chem.sheets.map((s) => (
                  <tr key={s.id} className={cn('border-t border-border align-top', s.withdrawnAt && 'opacity-60')}>
                    <td className="py-1.5">
                      <div className="font-medium">{s.name}{s.stockItem && <span className="ml-1 text-xs text-muted-foreground">({s.stockItem.code})</span>}</div>
                      <div className="text-xs text-muted-foreground">{[s.supplier, s.casNumbers && `CAS ${s.casNumbers}`].filter(Boolean).join(', ')}</div>
                      <div className="text-xs">Phiếu: {s.sdsRef}</div>
                      {s.firstAid && <div className="max-w-[22rem] whitespace-normal text-xs">Sơ cứu: {s.firstAid}</div>}
                      {s.withdrawnAt && <div className="text-xs text-muted-foreground">Ngừng dùng {fmtDate(s.withdrawnAt.slice(0, 10))}: {s.withdrawReason}</div>}
                    </td>
                    <td><div className="flex max-w-[12rem] flex-wrap gap-1">{s.hazards.map((h) => <Badge key={h} variant={h === 'CORROSIVE' || h === 'TOXIC' || h === 'FLAMMABLE' ? 'destructive' : 'warning'}>{L(GHS_LABEL, h)}</Badge>)}{!s.hazards.length && <span className="text-xs text-muted-foreground">Không ghi</span>}</div></td>
                    <td className="text-xs">{s.areas.map((a) => L(CHEM_AREA_LABEL, a)).join(', ')}</td>
                    <td className="max-w-[12rem] whitespace-normal text-xs">{s.ppe.map((p) => L(PPE_LABEL, p)).join(', ') || '—'}</td>
                    <td className="whitespace-nowrap">{fmtDate(s.revisionDate)}{s.review.due && !s.withdrawnAt && <div className="text-xs text-warning">Cần bản mới (từ {fmtDate(s.review.dueOn)})</div>}</td>
                    <td className="text-right">{!s.withdrawnAt && perm('HSE.CHEM', pid) && <WithdrawSds id={s.id} name={s.name} />}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            ) : <p className={ui.empty}>Chưa có phiếu an toàn hoá chất nào.</p>}
            {perm('HSE.CHEM', pid) && <div className="rounded-md border border-border p-3"><h3 className="mb-2 text-sm font-semibold">Thêm phiếu</h3><SdsForm pid={pid} today={today} unlisted={chem.unlisted} /></div>}
          </div>
          <div className="space-y-2">
            <h2 className="text-base font-semibold">Đồ bảo hộ theo người</h2>
            <p className="text-xs text-muted-foreground">Đồ bảo hộ bắt buộc của mỗi người lấy từ các phiếu an toàn của khu bộ phận họ dùng hoá chất (buồng phòng, giặt là, kỹ thuật và hồ bơi, xưởng nước, bếp, spa). Hạn thay theo loại đồ: găng tay hoá chất 1 tháng, mặt nạ phòng độc 6 tháng, kính và ủng 12 tháng.</p>
            {chem.ppe.some((r) => r.items.length) ? (
              <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Nhân viên</th><th>Bộ phận</th><th>Đồ bảo hộ</th></tr></thead>
                <tbody>{chem.ppe.filter((r) => r.items.length).map((r) => (
                  <tr key={r.id} className={cn('border-t border-border align-top', r.missing > 0 && 'bg-warning/5')}>
                    <td className="py-1.5 whitespace-nowrap">{r.code}: {r.fullName}</td><td className="whitespace-nowrap">{dept(r.department)}</td>
                    <td><div className="flex flex-wrap gap-1">{r.items.map((i) => <Badge key={i.type} variant={STATE_VARIANT[i.state]} title={i.dueOn ? `Hạn thay ${fmtDate(i.dueOn)}` : undefined}>{i.label}: {PPE_STATE_LABEL[i.state]}</Badge>)}</div></td>
                  </tr>
                ))}</tbody>
              </table></div>
            ) : <p className={ui.empty}>Chưa có nhân viên nào cần đồ bảo hộ theo phiếu an toàn đang dùng.</p>}
            {perm('HSE.CHEM', pid) && chem.ppe.length > 0 && <div className="rounded-md border border-border p-3"><h3 className="mb-2 text-sm font-semibold">Ghi cấp phát</h3><PpeIssueForm pid={pid} today={today} rows={chem.ppe} /></div>}
          </div>
        </section>
      ))}
    </div>
  );
}

function IncidentDetail({ inc, today, people, manage, back }: { inc: IncidentView; today: string; people: Person[]; manage: boolean; back: string }) {
  const closed = inc.status === 'CLOSED';
  return (
    <section className="space-y-3 rounded-md border border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold">{inc.code}: {L(INCIDENT_KIND_LABEL, inc.kind)}</h2>
        {inc.severity && <Badge variant={inc.severity === 'MINOR' ? 'outline' : 'destructive'}>{L(INJURY_SEVERITY_LABEL, inc.severity)}</Badge>}
        <Badge variant={INC_VARIANT[inc.status] ?? 'outline'}>{L(INCIDENT_STATUS_LABEL, inc.status)}</Badge>
        <Link href={back} className={`${ui.link} ml-auto`}>Đóng</Link>
      </div>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div><dt className="inline text-muted-foreground">Lúc: </dt><dd className="inline">{fmtDateTime(inc.occurredAt)}</dd></div>
        <div><dt className="inline text-muted-foreground">Nơi: </dt><dd className="inline">{inc.location}{inc.department && `, ${dept(inc.department)}`}</dd></div>
        <div><dt className="inline text-muted-foreground">Người báo: </dt><dd className="inline">{inc.anonymous ? 'Ẩn danh' : inc.reportedBy ?? '—'}, {fmtDateTime(inc.reportedAt)}</dd></div>
        {inc.injured && <div><dt className="inline text-muted-foreground">Người bị nạn: </dt><dd className="inline">{inc.injuredCount ?? 0}{inc.injured.length ? ` (${inc.injured.join(', ')})` : ''}, nghỉ {inc.daysLost ?? 0} ngày</dd></div>}
      </dl>
      <p className="whitespace-pre-line text-sm">{inc.description}</p>
      {inc.immediateAction && <p className="text-sm"><span className="text-muted-foreground">Đã xử lý ngay: </span>{inc.immediateAction}</p>}
      {!inc.duties && <p className="text-xs text-muted-foreground">Nhân sự, quản lý đang xử lý báo cáo này.</p>}

      {inc.duties && (
        <>
          <div className="space-y-2 border-t border-border pt-3">
            <h3 className="text-sm font-semibold">Điều tra nguyên nhân</h3>
            {inc.rootCause && <p className="text-sm"><Badge variant="secondary" className="mr-1">{L(ROOT_CAUSE_LABEL, inc.rootCauseCategory)}</Badge>{inc.rootCause}<span className="ml-1 text-xs text-muted-foreground">({inc.investigatedBy}{inc.investigatedAt && `, ${fmtDateTime(inc.investigatedAt)}`})</span></p>}
            {manage && !closed && <InvestigateForm inc={inc} people={people} />}
          </div>
          <div className="space-y-2 border-t border-border pt-3">
            <h3 className="text-sm font-semibold">Hành động khắc phục, phòng ngừa</h3>
            {(inc.actions ?? []).length ? (
              <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Việc</th><th>Người làm</th><th>Hạn</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
                <tbody>{(inc.actions ?? []).map((a) => (
                  <tr key={a.id} className="border-t border-border align-top">
                    <td className="py-1.5 max-w-[22rem] whitespace-normal"><Badge variant="outline" className="mr-1">{a.kind === 'PREVENTIVE' ? 'Phòng ngừa' : 'Khắc phục'}</Badge>{a.description}{a.doneNote && <div className="text-xs text-muted-foreground">Đã làm: {a.doneNote} ({a.doneBy})</div>}{a.verifiedBy && <div className="text-xs text-muted-foreground">Xác nhận: {a.verifiedBy}{a.verifiedAt && `, ${fmtDateTime(a.verifiedAt)}`}</div>}</td>
                    <td>{a.owner}</td>
                    <td className={cn('whitespace-nowrap', a.status === 'OPEN' && a.dueDate < today && 'text-destructive')}>{fmtDate(a.dueDate)}</td>
                    <td><Badge variant={a.status === 'VERIFIED' ? 'success' : a.status === 'DONE' ? 'warning' : 'outline'}>{ACTION_LABEL[a.status]}</Badge></td>
                    <td className="text-right">{manage && !closed && (a.status === 'OPEN' ? <ActionDone id={a.id} /> : a.status === 'DONE' ? <ActionVerify id={a.id} label={a.description} doneBy={a.doneBy} /> : null)}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            ) : <p className={ui.empty}>Chưa có hành động.</p>}
            {manage && !closed && <ActionForm id={inc.id} today={today} />}
          </div>
          {inc.duties.length > 0 && (
            <div className="space-y-2 border-t border-border pt-3">
              <h3 className="text-sm font-semibold">Việc phải làm theo quy định</h3>
              <ul className="space-y-1 text-sm">
                {inc.duties.map((d) => (
                  <li key={d.item} className="flex flex-wrap items-center gap-2">
                    <Badge variant={d.doneAt ? 'success' : 'outline'}>{d.doneAt ? 'Đã làm' : 'Chưa làm'}</Badge>
                    <span>{d.label}</span>
                    {d.doneAt && <span className="text-xs text-muted-foreground">{d.by}, {fmtDateTime(d.doneAt)}{d.note && `: ${d.note}`}</span>}
                    {!d.doneAt && manage && !closed && <span className="ml-auto"><DutyTick id={inc.id} item={d.item} label={d.label} /></span>}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">Danh mục theo Luật An toàn, vệ sinh lao động 2015 và Nghị định 39/2016: sơ cứu, chi phí y tế, trả lương trong thời gian điều trị, biên bản điều tra, khai báo cơ quan chức năng khi tai nạn nặng hoặc chết người, hồ sơ bảo hiểm xã hội và bồi thường. Đối chiếu quy định hiện hành trước khi nộp hồ sơ.</p>
            </div>
          )}
          {closed ? (
            <p className="border-t border-border pt-3 text-sm">Đã đóng sổ: {inc.closeNote} <span className="text-xs text-muted-foreground">({inc.closedBy}{inc.closedAt && `, ${fmtDateTime(inc.closedAt)}`})</span></p>
          ) : manage && (
            <div className="space-y-2 border-t border-border pt-3">
              {(inc.blockers ?? []).length > 0 && <ul className="list-disc pl-5 text-sm text-warning">{(inc.blockers ?? []).map((b) => <li key={b}>{b}</li>)}</ul>}
              <CloseIncident inc={inc} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

function PeriodReport({ report, year, half, href }: { report: IncidentReport; year: number; half: 'H1' | 'FY'; href: (q: Record<string, string | undefined>) => string }) {
  const p = statutoryPeriod(year, half);
  const opts: { y: number; h: 'H1' | 'FY' }[] = [{ y: year - 1, h: 'FY' }, { y: year, h: 'H1' }, { y: year, h: 'FY' }];
  return (
    <section className="space-y-2 border-t border-border pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-base font-semibold">Báo cáo tai nạn lao động định kỳ</h2>
        {opts.map((o) => <Link key={`${o.y}${o.h}`} href={href({ year: String(o.y), half: o.h })} className={cn('rounded-full border px-3 py-0.5 text-sm', o.y === year && o.h === half ? 'border-primary bg-primary/10' : 'border-border')}>{o.h === 'H1' ? `6 tháng đầu ${o.y}` : `Cả năm ${o.y}`}</Link>)}
      </div>
      <p className="text-sm text-muted-foreground">Kỳ {fmtDate(p.from)} đến {fmtDate(p.to)}, hạn gửi Sở Nội vụ (lao động) {fmtDate(p.dueOn)}. Đối chiếu mẫu báo cáo hiện hành trước khi gửi.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label="Giờ công (chấm công)" value={report.hoursWorked.toLocaleString('vi-VN')} />
        <Stat label="Tai nạn mất ngày công" value={report.lti} />
        <Stat label="Tần suất trên 1 triệu giờ" value={report.ltifr === null ? '—' : report.ltifr.toLocaleString('vi-VN')} />
        <Stat label="Người bị nạn" value={report.injured} />
        <Stat label="Ngày nghỉ" value={report.daysLost} />
      </div>
      <p className="text-xs text-muted-foreground">Theo loại: {Object.entries(report.byKind).map(([k, n]) => `${L(INCIDENT_KIND_LABEL, k)} ${n}`).join(', ') || 'không có'}.</p>
      {report.rows.length > 0 && (
        <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Mã</th><th>Lúc</th><th>Loại</th><th>Mức độ</th><th className="text-right">Người</th><th className="text-right">Ngày nghỉ</th><th>Nguyên nhân</th><th>Trạng thái</th></tr></thead>
          <tbody>{report.rows.map((r) => (
            <tr key={r.code} className="border-t border-border"><td className="py-1">{r.code}</td><td className="whitespace-nowrap">{fmtDateTime(r.occurredAt)}</td><td>{r.kind}</td><td>{L(INJURY_SEVERITY_LABEL, r.severity)}</td><td className="text-right tabular-nums">{r.injuredCount}</td><td className="text-right tabular-nums">{r.daysLost}</td><td>{L(ROOT_CAUSE_LABEL, r.rootCauseCategory)}</td><td>{L(INCIDENT_STATUS_LABEL, r.status)}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}
