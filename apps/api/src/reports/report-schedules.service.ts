import { JobQueueService } from '../jobs/job-queue.service';
import { runsBackground } from '../common/runtime-role';
import { fmtDate } from '@lc/shared';
import { BadRequestException, Injectable, Optional, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ReportFrequency, ReportPeriod, type ReportSchedule } from '@lc/db';
import { addDays, type IsoDate } from '@lc/shared';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { toAuthUser } from '../auth/auth.guard';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { ExportService } from '../common/export.service';
import { exportFilename } from '../common/xlsx';
import { EmailProvider } from '../messaging/providers';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { ReportsService, type ReportQuery } from './reports.service';

const EMAIL = /^[^@\s,]+@[^@\s,]+\.[^@\s,]+$/;

export class ReportScheduleDto {
  @IsString() @MaxLength(40) reportKey!: string;
  @IsOptional() @IsString() @MaxLength(40) propertyId?: string | null;
  @IsOptional() @IsIn(Object.values(ReportFrequency)) frequency?: ReportFrequency;
  @IsOptional() @IsInt() @Min(1) @Max(7) weekday?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(31) monthDay?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(23) hour?: number;
  @IsOptional() @IsIn(Object.values(ReportPeriod)) period?: ReportPeriod;
  @IsString() @MaxLength(300) @Matches(/@/, { message: 'Nhập email nhận báo cáo' }) email!: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateReportScheduleDto {
  @IsOptional() @IsIn(Object.values(ReportFrequency)) frequency?: ReportFrequency;
  @IsOptional() @IsInt() @Min(1) @Max(7) weekday?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(31) monthDay?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(23) hour?: number;
  @IsOptional() @IsIn(Object.values(ReportPeriod)) period?: ReportPeriod;
  @IsOptional() @IsString() @MaxLength(300) email?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export const PERIOD_VI: Record<ReportPeriod, string> = {
  PREV_DAY: 'Hôm qua',
  LAST_7_DAYS: '7 ngày đến hôm qua',
  MONTH_TO_DATE: 'Đầu tháng đến hôm qua',
  PREV_MONTH: 'Cả tháng trước',
  NEXT_30_DAYS: 'Hôm nay đến 30 ngày tới',
};

const vnDate = (now: Date) => new Date(now.getTime() + 7 * 3600_000);
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

/** Kỳ số liệu theo ngày gửi (giờ VN) */
export function periodRange(period: ReportPeriod, today: IsoDate): { from: IsoDate; to: IsoDate; date: IsoDate } {
  const y = addDays(today, -1);
  switch (period) {
    case 'PREV_DAY':
      return { from: y, to: y, date: y };
    case 'LAST_7_DAYS':
      return { from: addDays(today, -7), to: y, date: y };
    case 'MONTH_TO_DATE':
      return { from: `${y.slice(0, 8)}01` as IsoDate, to: y, date: y };
    case 'PREV_MONTH': {
      const first = `${today.slice(0, 8)}01` as IsoDate;
      const end = addDays(first, -1);
      return { from: `${end.slice(0, 8)}01` as IsoDate, to: end, date: end };
    }
    case 'NEXT_30_DAYS':
      return { from: today, to: addDays(today, 30), date: today };
  }
}

/** Đến lịch gửi chưa (chưa gửi hôm nay, đúng thứ / ngày, đã đến giờ) */
export function isDue(s: Pick<ReportSchedule, 'frequency' | 'weekday' | 'monthDay' | 'hour' | 'lastSentOn' | 'isActive'>, now: Date) {
  if (!s.isActive) return false;
  const vn = vnDate(now);
  const today = vn.toISOString().slice(0, 10);
  if (s.lastSentOn && s.lastSentOn.toISOString().slice(0, 10) >= today) return false;
  if (vn.getUTCHours() < s.hour) return false;
  if (s.frequency === 'WEEKLY') return (vn.getUTCDay() || 7) === (s.weekday ?? 1);
  if (s.frequency === 'MONTHLY') return vn.getUTCDate() === Math.min(s.monthDay ?? 1, lastDay(vn.getUTCFullYear(), vn.getUTCMonth()));
  return true;
}

const fmt = (v: unknown, t?: string) => (v === null || v === undefined || v === '' ? '' : t === 'money' || t === 'int' ? Number(v).toLocaleString('vi-VN') : t === 'percent' ? `${Number(v).toLocaleString('vi-VN')}%` : t === 'date' ? fmtDate(String(v)) : String(v));

/**
 * Báo cáo gửi định kỳ do người dùng tự đặt (ASTA: "báo cáo đã lên lịch").
 * Chạy với quyền hiện tại của người đặt: bị khoá hoặc mất quyền thì không gửi, ghi lỗi vào lịch.
 */
@Injectable()
export class ReportSchedulesService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ReportSchedules');
  private timer?: NodeJS.Timeout;
  readonly email = new EmailProvider();

  constructor(
    private readonly prisma: PrismaService,
    private readonly reports: ReportsService,
    private readonly audit: AuditService,
    private readonly ex: ExportService,
    @Optional() private readonly jobs?: JobQueueService,
  ) {}

  onModuleInit() {
    this.jobs?.register('report-schedules.tick', () => this.tick());
    if (!runsBackground()) return; // Phase 52: bản sao chỉ phục vụ HTTP không chạy tác vụ nền
    const every = +(process.env.REPORT_EMAIL_INTERVAL_MS ?? 300_000);
    // Phase 52: lập và gửi báo cáo định kỳ (Excel lớn) qua hàng đợi khi có Redis queue
    const tick = () => (this.jobs?.mode() === 'redis' ? this.jobs.enqueue('report-schedules.tick', { actor: 'system:report-schedules' }) : this.tick());
    if (every > 0 && this.email.configured()) this.timer = setInterval(() => void tick().catch((e) => this.log.error(e)), every);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private emails(s: string) {
    const list = s.split(',').map((x) => x.trim()).filter(Boolean);
    const bad = list.filter((x) => !EMAIL.test(x));
    if (!list.length || bad.length) throw new BadRequestException(`Email không hợp lệ: ${bad.join(', ') || '(trống)'}`);
    if (list.length > 5) throw new BadRequestException('Tối đa 5 email nhận');
    return list.join(', ');
  }

  private check(u: AuthUser, d: { reportKey: string; propertyId?: string | null; frequency?: ReportFrequency; weekday?: number | null; monthDay?: number | null }) {
    const def = this.reports.catalog(u).find((x) => x.key === d.reportKey);
    if (!def) throw new BadRequestException('Bạn không có báo cáo này');
    if (def.needsProperty && !d.propertyId) throw new BadRequestException('Chọn cơ sở cho báo cáo');
    if (d.frequency === 'WEEKLY' && !d.weekday) throw new BadRequestException('Chọn thứ trong tuần');
    if (d.frequency === 'MONTHLY' && !d.monthDay) throw new BadRequestException('Chọn ngày trong tháng');
    return def;
  }

  async list(u: AuthUser) {
    const rows = await this.prisma.reportSchedule.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'asc' } });
    const titles = new Map(this.reports.catalog(u).map((d) => [d.key, d.title]));
    return rows.map((s) => ({ ...s, title: titles.get(s.reportKey) ?? s.reportKey, periodLabel: PERIOD_VI[s.period] }));
  }

  async create(u: AuthUser, d: ReportScheduleDto) {
    this.check(u, d);
    if ((await this.prisma.reportSchedule.count({ where: { userId: u.id } })) >= 20) throw new BadRequestException('Mỗi người tối đa 20 lịch gửi');
    const email = this.emails(d.email);
    // thử chạy một lần để báo lỗi quyền / cơ sở ngay khi đặt lịch
    await this.reports.run(d.reportKey, { propertyId: d.propertyId ?? undefined }, u);
    const s = await this.prisma.reportSchedule.create({
      data: {
        userId: u.id, reportKey: d.reportKey, propertyId: d.propertyId || null, frequency: d.frequency ?? 'DAILY',
        weekday: d.frequency === 'WEEKLY' ? d.weekday : null, monthDay: d.frequency === 'MONTHLY' ? d.monthDay : null,
        hour: d.hour ?? 7, period: d.period ?? 'PREV_DAY', email, isActive: d.isActive ?? true,
      },
    });
    await this.audit.log(this.prisma as unknown as Tx, { actor: u.username, propertyId: s.propertyId ?? undefined, action: 'report.schedule.create', entity: 'report_schedule', entityId: s.id, after: { ...s, email: undefined } });
    return s;
  }

  private async own(u: AuthUser, id: string) {
    const s = await this.prisma.reportSchedule.findUnique({ where: { id } });
    if (!s || s.userId !== u.id) throw new NotFoundException('Không có lịch gửi này');
    return s;
  }

  async update(u: AuthUser, id: string, d: UpdateReportScheduleDto) {
    const s = await this.own(u, id);
    const frequency = d.frequency ?? s.frequency;
    const weekday = d.weekday !== undefined ? d.weekday : s.weekday;
    const monthDay = d.monthDay !== undefined ? d.monthDay : s.monthDay;
    this.check(u, { reportKey: s.reportKey, propertyId: s.propertyId, frequency, weekday, monthDay });
    return this.prisma.reportSchedule.update({
      where: { id },
      data: {
        frequency, weekday: frequency === 'WEEKLY' ? weekday : null, monthDay: frequency === 'MONTHLY' ? monthDay : null,
        hour: d.hour ?? undefined, period: d.period ?? undefined, email: d.email !== undefined ? this.emails(d.email) : undefined,
        isActive: d.isActive ?? undefined, ...(d.isActive ? { lastError: null } : {}),
      },
    });
  }

  async remove(u: AuthUser, id: string) {
    await this.own(u, id);
    await this.prisma.reportSchedule.delete({ where: { id } });
    return { ok: true };
  }

  /** Gửi ngay (nút "Gửi thử") */
  async sendNow(u: AuthUser, id: string) {
    const s = await this.own(u, id);
    return this.deliver(s, u, new Date(), false);
  }

  /** Chạy theo đồng hồ: gửi các lịch đến hạn */
  async tick(now = new Date()) {
    const all = await this.prisma.reportSchedule.findMany({ where: { isActive: true } });
    const due = all.filter((s) => isDue(s, now));
    let sent = 0;
    for (const s of due) {
      const user = await this.prisma.user.findUnique({ where: { id: s.userId }, include: { roles: true, positions: { include: { position: true } } } });
      if (!user || !user.isActive) {
        await this.prisma.reportSchedule.update({ where: { id: s.id }, data: { isActive: false, lastError: 'Tài khoản đã khoá: tạm dừng lịch gửi' } });
        continue;
      }
      const r = await this.deliver(s, toAuthUser(user), now, true);
      if (r.ok) sent++;
    }
    return { due: due.length, sent };
  }

  private async deliver(s: ReportSchedule, u: AuthUser, now: Date, mark: boolean) {
    const today = vnDate(now).toISOString().slice(0, 10) as IsoDate;
    const range = periodRange(s.period, today);
    const q: ReportQuery = { propertyId: s.propertyId ?? undefined, date: range.date, asOf: range.date, from: range.from, to: range.to };
    try {
      const r = await this.reports.run(s.reportKey, q, u);
      const lines = [r.title, r.subtitle ?? '', ''];
      const first = r.rows.slice(0, 15);
      const cols = r.columns.slice(0, 6);
      for (const row of first) lines.push('■ ' + cols.map((c) => `${c.label}: ${fmt(row[c.key], c.type)}`).filter((x) => !x.endsWith(': ')).join(' | '));
      if (r.rows.length > first.length) lines.push(`… và ${r.rows.length - first.length} dòng nữa trong file Excel.`);
      if (!r.rows.length) lines.push('Không có số liệu trong kỳ.');
      lines.push('', `Lịch gửi do ${u.fullName} (${u.username}) đặt trong Le Collection PMS. Tắt hoặc sửa lịch tại Báo cáo → Gửi định kỳ.`);
      const res = await this.email.send(s.email, `${r.title} · ${PERIOD_VI[s.period]}`, lines.join('\n'), [{ filename: exportFilename(r.title.slice(0, 40), s.propertyId, range.to), content: await this.ex.xlsxBuffer({ module: s.reportKey, propertyId: s.propertyId, title: r.title, table: r, date: range.to }, u.username) }]);
      if (!res.ok) throw new Error(res.error ?? 'Không gửi được email');
      if (mark) await this.prisma.reportSchedule.update({ where: { id: s.id }, data: { lastSentOn: new Date(`${today}T00:00:00Z`), lastError: null } });
      await this.audit.log(this.prisma as unknown as Tx, { actor: mark ? 'system' : u.username, propertyId: s.propertyId ?? undefined, action: 'report.schedule.send', entity: 'report_schedule', entityId: s.id, after: { report: s.reportKey, from: range.from, to: range.to, rows: r.rows.length, owner: u.username } });
      return { ok: true, rows: r.rows.length };
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      // lỗi quyền / dữ liệu: ghi lại và không thử lại trong ngày; lỗi gửi mail: thử lại lần chạy sau
      const permanent = !(e instanceof Error && /mail|SMTP|ECONN|ETIMEDOUT/i.test(error));
      await this.prisma.reportSchedule.update({ where: { id: s.id }, data: { lastError: error.slice(0, 300), ...(mark && permanent ? { lastSentOn: new Date(`${today}T00:00:00Z`) } : {}) } });
      this.log.warn(`Lịch gửi ${s.id} (${s.reportKey}): ${error}`);
      return { ok: false, error };
    }
  }
}
