import { runsBackground } from '../common/runtime-role';
import { fmtDate } from '@lc/shared';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Role } from '@lc/db';
import { addDays, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { ExportService } from '../common/export.service';
import { exportFilename } from '../common/xlsx';
import { EmailProvider } from '../messaging/providers';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { ReportsService } from './reports.service';

const SYSTEM: AuthUser = { id: '00000000-0000-0000-0000-000000000000', username: 'system', fullName: 'Hệ thống', roles: [{ role: Role.ADMIN, propertyId: null }] };
const vnNow = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000);
const fmt = (v: unknown, t?: string) => (v === null || v === undefined ? '' : t === 'money' || t === 'int' ? Number(v).toLocaleString('vi-VN') : t === 'percent' ? `${Number(v).toLocaleString('vi-VN')}%` : t === 'date' ? fmtDate(String(v)) : String(v));

/**
 * Email báo cáo nhanh mỗi sáng (REPORT_EMAIL_TO, cách nhau bởi dấu phẩy; giờ gửi REPORT_EMAIL_HOUR, mặc định 7 giờ VN).
 * Gửi số liệu ngày hôm trước cho mọi cơ sở, kèm file Excel. Mỗi ngày gửi một lần (ghi nhật ký report.email).
 */
@Injectable()
export class ReportMailerService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ReportMailer');
  private timer?: NodeJS.Timeout;
  readonly email = new EmailProvider();

  constructor(
    private readonly reports: ReportsService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ex: ExportService,
  ) {}

  onModuleInit() {
    if (!runsBackground()) return; // Phase 52: bản sao chỉ phục vụ HTTP không chạy tác vụ nền
    const every = +(process.env.REPORT_EMAIL_INTERVAL_MS ?? 300_000);
    if (every > 0 && process.env.REPORT_EMAIL_TO) this.timer = setInterval(() => void this.tick().catch((e) => this.log.error(e)), every);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  recipients() {
    return (process.env.REPORT_EMAIL_TO ?? '').split(',').map((s) => s.trim()).filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s));
  }

  /** Đến giờ thì gửi báo cáo ngày hôm qua, nếu chưa gửi */
  async tick(now = new Date()) {
    const vn = vnNow(now);
    if (vn.getUTCHours() < +(process.env.REPORT_EMAIL_HOUR ?? 7)) return null;
    const date = addDays(vn.toISOString().slice(0, 10) as IsoDate, -1);
    const sent = await this.prisma.auditLog.findFirst({ where: { action: 'report.email', entityId: date } });
    if (sent) return null;
    return this.send(date, 'system');
  }

  async send(date: IsoDate, actor: string) {
    const to = this.recipients();
    if (!to.length) return { ok: false, error: 'Chưa cấu hình người nhận (REPORT_EMAIL_TO)' };
    const r = await this.reports.run('flash', { date }, SYSTEM);
    const lines = [r.title, r.subtitle ?? '', ''];
    const show = ['property', 'sold', 'occ', 'adr', 'revpar', 'roomRevenue', 'totalRevenue', 'arrivals', 'departures', 'mtdOcc', 'mtdRoomRevenue'];
    const cols = r.columns.filter((c) => show.includes(c.key));
    for (const row of [...r.rows, ...(r.totals ? [{ ...r.totals, property: 'Tổng cộng' }] : [])]) {
      lines.push(`■ ${row.property}`);
      for (const c of cols.slice(1)) lines.push(`   ${c.label}: ${fmt(row[c.key], c.type)}`);
    }
    lines.push('', 'File Excel đính kèm. Email tự động từ Le Collection PMS.');
    const subject = `Báo cáo nhanh ngày ${date.split('-').reverse().join('/')}`;
    const res = await this.email.send(to.join(','), subject, lines.join('\n'), [{ filename: exportFilename('BAO_CAO_NHANH', null, date), content: await this.ex.xlsxBuffer({ module: 'BAO_CAO_NHANH', title: r.title, table: r, date }, 'Tự động') }]);
    if (res.ok) await this.audit.log(this.prisma as unknown as Tx, { actor, action: 'report.email', entity: 'report', entityId: date, after: { to: to.length, subject } });
    else this.log.warn(`Không gửi được báo cáo nhanh ${date}: ${res.error}`);
    return { ok: res.ok, error: res.error, recipients: to.length };
  }
}
