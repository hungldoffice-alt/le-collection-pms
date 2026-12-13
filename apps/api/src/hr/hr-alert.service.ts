import { Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ContractStatus, EmploymentStatus, Prisma } from '@lc/db';
import { addDays, COVERAGE_FLAG_LABEL, fmtDate, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { contractAlertDays, expiringSoon, overBudget, siGraceDays } from './hr-alert';
import { keyRoleMatrixTx } from './key-roles';
import { hiringAlertDays, hiringFlag } from './preopening-hiring';
import { hseAlertsTx, HSE_ALERT_KINDS } from '../hse/hse-alerts';

const todayVN = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
/** Nhân viên còn trong biên chế (tính định biên): đang làm, nghỉ phép, tạm đình chỉ */
const ON_ROLL = [EmploymentStatus.ACTIVE, EmploymentStatus.ON_LEAVE, EmploymentStatus.SUSPENDED];

/**
 * Phase 66: định biên theo bộ phận và cảnh báo nhân sự. Quét vài lần mỗi ngày (HR_ALERT_INTERVAL_MS, mặc định 6 giờ):
 * hợp đồng hết hạn trong 30 ngày, bộ phận vượt định biên (báo một lần mỗi tháng), nhân viên chưa tham gia BHXH.
 * Mỗi cảnh báo chỉ tạo một lần (ref_key) và gửi qua hàng đợi webhook HR_ALERT_WEBHOOK_URL nếu có.
 */
@Injectable()
export class HrAlertService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('HrAlert');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground()) return;
    const every = +(process.env.HR_ALERT_INTERVAL_MS ?? 6 * 3600_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.scan().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async headcount(propertyId: string) {
    const [budgets, groups] = await Promise.all([
      this.prisma.headcountBudget.findMany({ where: { propertyId } }),
      this.prisma.employee.groupBy({ by: ['department'], where: { propertyId, status: { in: ON_ROLL } }, _count: { _all: true } }),
    ]);
    const depts = [...new Set([...budgets.map((b) => b.department), ...groups.map((g) => g.department)])].sort();
    return depts.map((d) => {
      const b = budgets.find((x) => x.department === d);
      const active = groups.find((g) => g.department === d)?._count._all ?? 0;
      return { department: d, approved: b?.approved ?? null, active, over: b ? Math.max(active - b.approved, 0) : 0, updatedBy: b?.updatedBy ?? null, updatedAt: b?.updatedAt ?? null };
    });
  }

  async setHeadcount(propertyId: string, dto: { department: string; approved: number }, u: AuthUser) {
    const department = dto.department.trim().toUpperCase();
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.headcountBudget.findUnique({ where: { propertyId_department: { propertyId, department } } });
      const row = await tx.headcountBudget.upsert({ where: { propertyId_department: { propertyId, department } }, create: { propertyId, department, approved: dto.approved, updatedBy: u.username }, update: { approved: dto.approved, updatedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'hr.headcount.set', entity: 'headcount_budget', entityId: row.id, before: before ? { approved: before.approved } : undefined, after: { department, approved: dto.approved } });
      return row;
    });
  }

  async alerts(propertyId: string, all = false) {
    return this.prisma.hrAlert.findMany({ where: { propertyId, ...(all ? {} : { ackAt: null }) }, orderBy: { createdAt: 'desc' }, take: 200 });
  }

  async ack(id: string, u: AuthUser) {
    const a = await this.prisma.hrAlert.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không có cảnh báo');
    if (a.ackAt) return a;
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.hrAlert.update({ where: { id }, data: { ackBy: u.username, ackAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId, action: 'hr.alert.ack', entity: 'hr_alert', entityId: id, after: { kind: a.kind } });
      return r;
    });
  }

  /** Quét toàn chuỗi (hoặc một cơ sở). Trả về số cảnh báo mới. */
  async scan(now = new Date(), propertyId?: string) {
    const unlock = this.redis ? await this.redis.tryLock('hr-alert-scan', 120_000).catch(() => null) : null;
    if (this.redis && !unlock) return { created: 0, busy: true };
    try {
      const today = todayVN(now);
      const created: Prisma.HrAlertCreateManyInput[] = [];
      const pf = propertyId ? { propertyId } : {};
      // 1. Hợp đồng sắp hết hạn
      const contracts = await this.prisma.employmentContract.findMany({
        where: { status: ContractStatus.ACTIVE, endDate: { gte: toDbDate(today), lte: toDbDate(addDays(today, contractAlertDays())) }, employee: { status: { in: ON_ROLL }, ...pf } },
        include: { employee: { select: { id: true, code: true, fullName: true, propertyId: true, department: true } } },
      });
      for (const c of expiringSoon(contracts.map((c) => ({ ...c, endDate: c.endDate ? fromDbDate(c.endDate) : null })), today)) {
        const left = Math.round((Date.parse(c.endDate!) - Date.parse(today)) / 864e5);
        created.push({ propertyId: c.employee.propertyId, kind: 'CONTRACT_EXPIRY', refKey: `CONTRACT_EXPIRY:${c.id}:${c.endDate}`, employeeId: c.employee.id, department: c.employee.department, title: `Hợp đồng ${c.contractNo} của ${c.employee.code} hết hạn ${fmtDate(c.endDate!)} (còn ${left} ngày)`, detail: { contractNo: c.contractNo, endDate: c.endDate, daysLeft: left } });
      }
      // 2. Vượt định biên (mỗi bộ phận báo một lần mỗi tháng)
      const props = propertyId ? [propertyId] : (await this.prisma.headcountBudget.findMany({ distinct: ['propertyId'], select: { propertyId: true } })).map((p) => p.propertyId);
      for (const pid of props) {
        for (const r of overBudget(await this.headcount(pid))) {
          created.push({ propertyId: pid, kind: 'HEADCOUNT_OVER', refKey: `HEADCOUNT_OVER:${pid}:${r.department}:${today.slice(0, 7)}:${r.active}`, department: r.department, title: `Bộ phận ${r.department} có ${r.active} người, vượt định biên ${r.approved}`, detail: { approved: r.approved, active: r.active } });
        }
      }
      // 3. Đi làm quá hạn mà chưa tham gia BHXH (có hợp đồng đang hiệu lực)
      const noSi = await this.prisma.employee.findMany({
        where: { ...pf, status: { in: [EmploymentStatus.ACTIVE, EmploymentStatus.ON_LEAVE] }, siEnrolled: false, startDate: { lte: toDbDate(addDays(today, -siGraceDays())) }, contracts: { some: { status: ContractStatus.ACTIVE } } },
        select: { id: true, code: true, propertyId: true, department: true, startDate: true },
      });
      for (const e of noSi) created.push({ propertyId: e.propertyId, kind: 'SI_MISSING', refKey: `SI_MISSING:${e.id}`, employeeId: e.id, department: e.department, title: `${e.code} đi làm từ ${fmtDate(fromDbDate(e.startDate))} chưa đăng ký BHXH`, detail: { startDate: fromDbDate(e.startDate) } });
      // 4. Phase 159: vị trí then chốt không có người dự phòng còn hiệu lực (báo lại mỗi tháng đến khi đủ)
      const kpids = propertyId ? [propertyId] : (await this.prisma.property.findMany({ select: { id: true } })).map((p) => p.id);
      for (const p of await keyRoleMatrixTx(this.prisma, kpids, today, now)) {
        for (const r of p.roles.filter((x) => x.flag !== 'OK')) {
          created.push({ propertyId: p.propertyId, kind: 'KEY_ROLE_COVERAGE', refKey: `KEY_ROLE_COVERAGE:${p.propertyId}:${r.roleCode}:${r.flag}:${today.slice(0, 7)}`, title: `${r.label}: ${COVERAGE_FLAG_LABEL[r.flag]}`, detail: { roleCode: r.roleCode, flag: r.flag, primaries: r.primaries, backups: r.backups } });
        }
      }

      // 5. Phase 164: kế hoạch tuyển trước khai trương còn thiếu người khi sắp tới mốc hoặc đã quá mốc (báo một lần mỗi mốc, mỗi mức)
      const plans = await this.prisma.preopeningHiringPlan.findMany({ where: { ...pf, needBy: { lte: toDbDate(addDays(today, hiringAlertDays())) } } });
      if (plans.length) {
        const emps = await this.prisma.employee.findMany({ where: { propertyId: { in: [...new Set(plans.map((p) => p.propertyId))] }, status: { in: [EmploymentStatus.ACTIVE, EmploymentStatus.ON_LEAVE] } }, select: { propertyId: true, department: true, startDate: true } });
        for (const p of plans) {
          const needBy = fromDbDate(p.needBy);
          if (needBy < addDays(today, -30)) continue;
          const hired = emps.filter((e) => e.propertyId === p.propertyId && e.department.toUpperCase() === p.department && fromDbDate(e.startDate) <= needBy).length;
          const flag = hiringFlag(needBy, today, p.targetHeadcount - hired, hiringAlertDays());
          if (flag !== 'AT_RISK' && flag !== 'LATE') continue;
          created.push({ propertyId: p.propertyId, kind: 'PREOPENING_HIRING_GAP', refKey: `PREOPENING_HIRING_GAP:${p.id}:${flag}`, department: p.department, title: `Bộ phận ${p.department} cần ${p.targetHeadcount} người trước ${fmtDate(needBy)}, mới có ${hired}${flag === 'LATE' ? ' (đã quá mốc)' : ''}`, detail: { needBy, target: p.targetHeadcount, hired, flag } });
        }
      }

      // 6. Phase 169–172: an toàn lao động (giấy sức khoẻ, ca thiếu người trực, diễn tập, phiếu SDS, đồ bảo hộ, hành động khắc phục quá hạn)
      created.push(...(await hseAlertsTx(this.prisma, kpids, today)));

      if (!created.length) return { created: 0 };
      const existing = new Set((await this.prisma.hrAlert.findMany({ where: { refKey: { in: created.map((c) => c.refKey) } }, select: { refKey: true } })).map((x) => x.refKey));
      const fresh = created.filter((c) => !existing.has(c.refKey));
      if (fresh.length) await this.prisma.hrAlert.createMany({ data: fresh, skipDuplicates: true });
      const url = process.env.HR_ALERT_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
      // không gửi tên / dữ liệu cá nhân ra ngoài: chỉ mã nhân viên trong tiêu đề
      for (const a of fresh) await this.hooks?.enqueue('hr.alert', url, { kind: a.kind, propertyId: a.propertyId, department: a.department ?? null, title: a.title, severity: a.kind === 'SAFETY_COVERAGE_GAP' || a.kind === 'HSE_ACTION_OVERDUE' ? 'HIGH' : a.kind === 'HEADCOUNT_OVER' || a.kind === 'KEY_ROLE_COVERAGE' || a.kind === 'PREOPENING_HIRING_GAP' || (HSE_ALERT_KINDS as readonly string[]).includes(a.kind) ? 'MEDIUM' : 'LOW' }).catch(() => undefined);
      return { created: fresh.length };
    } finally {
      await unlock?.();
    }
  }
}
