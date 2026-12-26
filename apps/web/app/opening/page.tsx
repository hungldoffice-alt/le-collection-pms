import { fmtDate, fmtDateTime, hasRooms, READINESS_ITEMS } from '@lc/shared';
import Link from 'next/link';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { HiringForm, HiringRemove, RampEditor, ReadinessAdd, ReadinessDone, ReadinessNa, ReadinessSign } from './client';
import type { HiringView, RampView, ReadinessRow, ReadinessView } from './types';
import { ui } from '@/lib/ui';

const STATUS_LABEL: Record<ReadinessRow['status'], string> = { OPEN: 'Chưa xong', DONE: 'Chờ quản trị ký', SIGNED_OFF: 'Đã ký', NOT_APPLICABLE: 'Không áp dụng' };
const STATUS_VARIANT = { OPEN: 'outline', DONE: 'warning', SIGNED_OFF: 'success', NOT_APPLICABLE: 'secondary' } as const;
const PROP_STATUS: Record<string, string> = { SETUP: 'Đang chuẩn bị', ACTIVE: 'Đang hoạt động', SUSPENDED: 'Tạm ngừng', CLOSED: 'Đã đóng' };
const FLAG_LABEL = { OK: 'Đủ người', AT_RISK: 'Sắp tới hạn còn thiếu', LATE: 'Quá hạn còn thiếu', UPCOMING: 'Còn thời gian' } as const;
const FLAG_VARIANT = { OK: 'success', AT_RISK: 'warning', LATE: 'destructive', UPCOMING: 'secondary' } as const;
/** Hạng mục bắt buộc theo thứ tự chuẩn, hạng mục thêm xếp sau */
const order = (code: string) => { const i = (READINESS_ITEMS as readonly string[]).indexOf(code); return i < 0 ? 100 + Number(code.replace(/\D/g, '') || 0) : i; };
const DEPT_LABEL: Record<string, string> = { FO: 'Lễ tân', HK: 'Buồng phòng', FB: 'Nhà hàng', KITCHEN: 'Bếp', SPA: 'Spa', ENG: 'Kỹ thuật', SEC: 'An ninh', LAUNDRY: 'Xưởng giặt', PLANT: 'Xưởng nước', ADMIN: 'Hành chính, kế toán' };
const TABS = [['readiness', 'Sẵn sàng khai trương'], ['ramp', 'Mở bán dần'], ['hiring', 'Tuyển dụng']] as const;
type Tab = (typeof TABS)[number][0];

/** Phase 162 + 164: cổng sẵn sàng khai trương, mở bán dần theo giai đoạn, tuyển dụng theo mốc */
export default async function OpeningPage(props0: { searchParams: Promise<{ p?: string; tab?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const roleAt = (roles: string[], pid: string) => isAdmin || me.roles.some((r) => roles.includes(r.role) && (r.propertyId === null || r.propertyId === pid));
  const permAt = (code: string, pid: string) => isAdmin || !!me.perms?.some((x) => (x.propertyId === null || x.propertyId === pid) && x.codes.includes(code));
  const open = props.filter((p) => p.status !== 'CLOSED');
  const can = {
    readiness: (pid: string) => roleAt(['MANAGER', 'ACCOUNTANT', 'HR'], pid) && permAt('PROP.READINESS', pid),
    ramp: (pid: string) => roleAt(['MANAGER', 'SALES', 'FRONT_OFFICE', 'HR'], pid),
    hiring: (pid: string) => roleAt(['MANAGER', 'HR'], pid),
  };
  const mine = open.filter((p) => can.readiness(p.id) || can.ramp(p.id) || can.hiring(p.id));
  if (!mine.length) return <EmptyState title="Chỉ quản lý, nhân sự và kinh doanh của cơ sở mới xem được trang khai trương" />;
  // mặc định: cơ sở đang chuẩn bị trước
  const pick = mine.find((p) => p.id === searchParams.p) ?? mine.find((p) => p.status === 'SETUP') ?? mine[0];
  const pid = pick.id;
  const tabs = TABS.filter(([k]) => can[k](pid));
  const tab: Tab = (tabs.find(([k]) => k === searchParams.tab)?.[0] ?? tabs[0]?.[0] ?? 'readiness') as Tab;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const rooms = hasRooms(pick.kind);
  const [ready, ramp, hiring] = await Promise.all([
    tab === 'readiness' ? api<ReadinessView>(`/properties/${pid}/readiness`).catch(() => null) : Promise.resolve(null),
    tab === 'ramp' && rooms ? api<RampView>(`/properties/${pid}/ramp-up`).catch(() => null) : Promise.resolve(null),
    tab === 'hiring' ? api<HiringView>(`/properties/${pid}/preopening-hiring`).catch(() => null) : Promise.resolve(null),
  ]);
  const href = (t: string, p = pid) => `/opening?p=${p}&tab=${t}`;
  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader title="Khai trương cơ sở" description="Cơ sở mới chỉ chuyển sang hoạt động khi mọi hạng mục bắt buộc (giấy phép kinh doanh, PCCC, ANTT, VSATTP, chạy thử PMS, OTA và VietQR) có bằng chứng và được quản trị toàn chuỗi ký. Sau khai trương, mở bán dần theo giai đoạn để đội ngũ mới kịp quen việc." actions={isAdmin ? <Link href="/admin/company" className="rounded-md border border-border px-3 py-1.5 text-sm">Trạng thái cơ sở</Link> : undefined} />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {mine.map((p) => (
          <Link key={p.id} href={href(tab, p.id)} className={cn('rounded-full border px-3 py-1', p.id === pid ? 'border-primary bg-primary/10' : 'border-border')}>
            {p.name}{p.status !== 'ACTIVE' && <span className="ml-1 text-xs text-muted-foreground">({PROP_STATUS[p.status ?? ''] ?? p.status})</span>}
          </Link>
        ))}
      </div>
      <nav aria-label="Trang con" className="flex gap-1 border-b border-border text-sm">
        {tabs.map(([k, label]) => <Link key={k} href={href(k)} className={cn('-mb-px inline-flex min-h-11 items-center border-b-2 px-3', k === tab ? 'border-primary font-medium' : 'border-transparent text-muted-foreground')}>{label}</Link>)}
      </nav>

      {tab === 'readiness' && (!ready ? <EmptyState title="Không đọc được danh mục sẵn sàng" /> : (
        <section className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Trạng thái cơ sở" value={PROP_STATUS[ready.property.status] ?? ready.property.status} />
            <Stat label="Hạng mục bắt buộc còn chặn" value={<span className={ready.items.some((i) => i.blocking) ? 'text-warning' : 'text-success'}>{ready.items.filter((i) => i.blocking).length}</span>} />
            <Stat label="Đã ký" value={`${ready.items.filter((i) => i.status === 'SIGNED_OFF').length}/${ready.items.filter((i) => i.applicable && i.status !== 'NOT_APPLICABLE').length}`} />
            <Stat label="Cổng khai trương" value={ready.gateOn ? 'Đang bật' : 'Đang tắt'} sub={ready.gateOn ? undefined : 'READINESS_GATE=off'} />
          </div>
          {ready.property.status === 'SETUP' && (ready.ready
            ? <p className="rounded-md border border-success/40 bg-success/10 p-3 text-sm">Đủ điều kiện khai trương. Quản trị toàn chuỗi chuyển cơ sở sang Đang hoạt động ở trang Công ty, cơ sở.</p>
            : <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">Chưa chuyển sang hoạt động được: còn {ready.items.filter((i) => i.blocking).length} hạng mục bắt buộc chưa ký hoặc bằng chứng không còn đạt.</p>)}
          {ready.property.status !== 'SETUP' && <p className="text-sm text-muted-foreground">Cơ sở đã khai trương: danh mục chỉ để xem lại, không sửa được.</p>}
          <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Hạng mục</th><th>Tự kiểm</th><th>Trạng thái</th><th>Ghi chú, người làm</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {[...ready.items].sort((a, b) => order(a.code) - order(b.code)).map((i) => (
                <tr key={i.id} className={cn('border-t border-border align-top', !i.applicable && 'opacity-60')}>
                  <td className="py-1.5">
                    <div>{i.label}{i.mandatory && <Badge variant="outline" className="ml-1">Bắt buộc</Badge>}</div>
                    {(i.dueDate || i.owner) && <div className="text-xs text-muted-foreground">{i.dueDate && `Hạn ${fmtDate(i.dueDate)}`}{i.dueDate && i.owner && ', '}{i.owner}</div>}
                  </td>
                  <td className="max-w-[16rem] whitespace-normal">{i.evidence ? (!i.applicable ? <span className="text-xs text-muted-foreground">Không áp dụng với cơ sở này</span> : <span className={cn('text-xs', i.evidence.ok ? 'text-success' : 'text-destructive')}>{i.evidence.ok ? 'Đạt' : 'Chưa đạt'}: {i.evidence.detail}</span>) : <span className="text-xs text-muted-foreground">Quản lý tự xác nhận</span>}</td>
                  <td><Badge variant={STATUS_VARIANT[i.status]}>{STATUS_LABEL[i.status]}</Badge>{i.blocking && <div className="mt-1 text-xs text-warning">Đang chặn khai trương</div>}</td>
                  <td className="max-w-[18rem] whitespace-normal text-xs">
                    {i.evidenceNote && <div>{i.evidenceNote}</div>}
                    {i.doneBy && <div className="text-muted-foreground">{i.status === 'NOT_APPLICABLE' ? 'Đánh dấu' : 'Xong'}: {i.doneBy}{i.doneAt && `, ${fmtDateTime(i.doneAt)}`}</div>}
                    {i.signedOffBy && <div className="text-muted-foreground">Ký: {i.signedOffBy}{i.signedOffAt && `, ${fmtDateTime(i.signedOffAt)}`}</div>}
                  </td>
                  <td className="text-right">
                    {ready.property.status === 'SETUP' && (
                      <div className="flex flex-wrap justify-end gap-1">
                        {ready.canEdit && (i.status === 'OPEN' || i.status === 'DONE') && i.applicable && <ReadinessDone pid={pid} id={i.id} label={i.label} />}
                        {ready.canSign && i.status === 'DONE' && <ReadinessSign pid={pid} id={i.id} label={i.label} evidence={i.evidence?.detail ?? null} />}
                        {ready.canSign && i.status === 'OPEN' && (i.code === 'FOOD_HYGIENE_VSATTP' || i.code === 'OTA_SMOKE' || !i.mandatory) && <ReadinessNa pid={pid} id={i.id} label={i.label} />}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {ready.property.status === 'SETUP' && ready.canEdit && <ReadinessAdd pid={pid} today={today} />}
          <p className="text-xs text-muted-foreground">Giấy phép lấy từ kho hồ sơ pháp lý của cơ sở (còn hạn). Thử VietQR cần tài khoản nhận tiền của pháp nhân; thử PMS cần hạng phòng bán được, phòng, gói giá và tài khoản nhân viên.</p>
        </section>
      ))}

      {tab === 'ramp' && (!rooms ? <EmptyState title="Cơ sở không có phòng lưu trú" /> : !ramp ? <EmptyState title="Không đọc được giai đoạn mở bán" /> : (
        <section className="space-y-3">
          <p className="text-sm text-muted-foreground">Từ ngày bắt đầu của mỗi giai đoạn, mỗi đêm chỉ bán tối đa phần trăm đó của {ramp.rooms} phòng đang dùng (làm tròn xuống). Đặt phòng vượt trần bị từ chối, kể cả qua kênh; không bán vượt trong thời gian mở bán dần. Giai đoạn cuối phải là 100%.{!ramp.guardOn && ' Hiện đang tắt (RAMP_GUARD=off): chỉ hiển thị, không chặn.'}</p>
          {roleAt(['MANAGER'], pid) && permAt('RM.RAMP', pid) ? <RampEditor pid={pid} stages={ramp.stages} businessDate={pick.businessDate} /> : (
            <ul className="text-sm">{ramp.stages.length ? ramp.stages.map((s) => <li key={s.id}>Từ {fmtDate(s.fromDate)}: {s.capPct}% số phòng{s.note && `, ${s.note}`}</li>) : <li className="text-muted-foreground">Chưa có giai đoạn: bán bình thường.</li>}</ul>
          )}
          {ramp.stages.length > 0 && <RampWeeks nights={ramp.nights} rooms={ramp.rooms} />}
        </section>
      ))}

      {tab === 'hiring' && (!hiring ? <EmptyState title="Không đọc được kế hoạch tuyển dụng" /> : (
        <section className="space-y-3">
          {permAt('HR.PREOPENING', pid) && <HiringForm pid={pid} today={today} departments={hiring.rows.map((r) => r.department)} />}
          {hiring.rows.length === 0 ? <p className={ui.empty}>Chưa có kế hoạch tuyển dụng.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Bộ phận</th><th>Cần trước</th><th className="text-right">Cần</th><th className="text-right">Đã nhận việc</th><th className="text-right">Còn thiếu</th><th>Tình trạng</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {hiring.rows.map((r) => (
                  <tr key={r.id} className="border-t border-border align-top">
                    <td className="py-1.5">{DEPT_LABEL[r.department] ? `${DEPT_LABEL[r.department]} (${r.department})` : r.department}{r.note && <div className="max-w-[14rem] whitespace-normal text-xs text-muted-foreground">{r.note}</div>}</td>
                    <td className="whitespace-nowrap">{fmtDate(r.needBy)}</td>
                    <td className="text-right tabular-nums">{r.targetHeadcount}</td>
                    <td className="text-right tabular-nums">{r.hired}</td>
                    <td className="text-right tabular-nums">{r.gap}</td>
                    <td><Badge variant={FLAG_VARIANT[r.flag]}>{FLAG_LABEL[r.flag]}</Badge></td>
                    <td className="text-right">{permAt('HR.PREOPENING', pid) && r.needBy >= hiring.today && <HiringRemove pid={pid} id={r.id} />}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
          <p className="text-xs text-muted-foreground">Bộ phận còn thiếu người khi còn {hiring.alertDays} ngày tới mốc được báo cho quản lý và nhân sự trong cảnh báo nhân sự hằng ngày.</p>
        </section>
      ))}
    </div>
  );
}

/** Tóm tắt 8 tuần tới: trần mỗi đêm và số phòng đã bán cao nhất trong tuần */
function RampWeeks({ nights, rooms }: { nights: RampView['nights']; rooms: number }) {
  const weeks: RampView['nights'][] = [];
  for (let i = 0; i < nights.length; i += 7) weeks.push(nights.slice(i, i + 7));
  return (
    <div className="overflow-x-auto max-w-2xl"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
      <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Tuần từ</th><th className="text-right">Trần mỗi đêm</th><th className="text-right">Bán cao nhất</th><th className="text-right">Đêm đã đủ trần</th></tr></thead>
      <tbody>
        {weeks.map((w) => {
          const caps = w.map((n) => n.cap ?? rooms);
          const lo = Math.min(...caps);
          const hi = Math.max(...caps);
          const full = w.filter((n) => n.cap !== null && n.sold >= n.cap).length;
          return (
            <tr key={w[0].date} className="border-t border-border">
              <td className="py-1">{fmtDate(w[0].date)}</td>
              <td className="text-right tabular-nums">{lo === hi ? lo : `${lo}–${hi}`}/{rooms}</td>
              <td className="text-right tabular-nums">{Math.max(...w.map((n) => n.sold))}</td>
              <td className={cn('text-right tabular-nums', full && 'text-warning')}>{full}</td>
            </tr>
          );
        })}
      </tbody>
    </table></div>
  );
}
