import { Controller, Get, HttpCode, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional, Param, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import { DEFAULT_LABOR_WEIGHTS, LABOR_DEVIATION_PCT, addDays, fmtDate, fromDbDate, laborDeviationPct, recommendHeadcount, type IsoDate, type LaborDept, type LaborWeights } from '@lc/shared';
import { Allow, Perm } from '../auth/decorators';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

const envNum = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) && v >= 0 ? v : d;
};
export const laborWeights = (): LaborWeights => ({
  hkCheckoutMin: envNum('LABOR_HK_CHECKOUT_MIN', DEFAULT_LABOR_WEIGHTS.hkCheckoutMin),
  hkStayoverMin: envNum('LABOR_HK_STAYOVER_MIN', DEFAULT_LABOR_WEIGHTS.hkStayoverMin),
  shiftMin: envNum('LABOR_SHIFT_MIN', DEFAULT_LABOR_WEIGHTS.shiftMin) || DEFAULT_LABOR_WEIGHTS.shiftMin,
  foMovesPerStaff: envNum('LABOR_FO_MOVES_PER_STAFF', DEFAULT_LABOR_WEIGHTS.foMovesPerStaff) || DEFAULT_LABOR_WEIGHTS.foMovesPerStaff,
  foMinStaff: envNum('LABOR_FO_MIN_STAFF', DEFAULT_LABOR_WEIGHTS.foMinStaff),
  spaTreatmentMin: envNum('LABOR_SPA_TREATMENT_MIN', DEFAULT_LABOR_WEIGHTS.spaTreatmentMin),
  fnbCoversPerStaff: envNum('LABOR_FNB_COVERS_PER_STAFF', DEFAULT_LABOR_WEIGHTS.fnbCoversPerStaff) || DEFAULT_LABOR_WEIGHTS.fnbCoversPerStaff,
});
const deviationPct = () => envNum('LABOR_DEVIATION_PCT', LABOR_DEVIATION_PCT);
/** bộ phận trên hồ sơ nhân viên → nhóm dự báo */
const DEPT_OF: Record<string, LaborDept> = { HK: 'HK', FO: 'FO', SPA: 'SPA', FB: 'FB', KITCHEN: 'FB' };
const DEPTS: LaborDept[] = ['FO', 'HK', 'SPA', 'FB'];
const LIVE = ['TENTATIVE', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'];

/**
 * Phase 101: số người cần theo bộ phận 14 ngày tới từ khối lượng việc trên sổ đặt phòng
 * (phòng khách trả và phòng ở tiếp cho buồng phòng, lượt nhận / trả cho lễ tân, liệu trình spa, khách lưu trú + khách sự kiện cho ăn uống),
 * so với số người đã xếp ca trên lịch phân ca. Lệch quá LABOR_DEVIATION_PCT (15%) thì tạo cảnh báo nhân sự (mỗi ngày mỗi bộ phận một lần)
 * cho quản lý cơ sở. Ngày chưa xếp lịch cho bộ phận đó thì chỉ hiện, không báo.
 */
@Injectable()
export class LaborForecastService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('LaborForecast');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = envNum('LABOR_FORECAST_INTERVAL_MS', 6 * 3_600_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.scan().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async forecast(propertyId: string, days = 14, fromIn?: string) {
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: propertyId }, select: { businessDate: true } });
    const from = (fromIn ?? fromDbDate(prop.businessDate)) as IsoDate;
    const to = addDays(from, days - 1);
    const [rooms, spa, events, roster] = await Promise.all([
      this.prisma.$queryRaw<{ d: Date; arrivals: bigint; departures: bigint; stayovers: bigint; guests: bigint }[]>`
        select g.d::date as d,
          count(*) filter (where r.check_in = g.d) as arrivals,
          count(*) filter (where r.check_out = g.d) as departures,
          count(*) filter (where r.check_in < g.d and r.check_out > g.d) as stayovers,
          coalesce(sum(r.adults + r.children) filter (where r.check_in <= g.d and r.check_out > g.d), 0)::bigint as guests
        from generate_series(${from}::date, ${to}::date, interval '1 day') g(d)
        join reservations r on r.property_id = ${propertyId} and r.check_in <= g.d and r.check_out >= g.d and r.status::text = any(${LIVE}) and r.house_use = false
        join reservation_rooms rr on rr.reservation_id = r.id
        group by g.d`,
      this.prisma.$queryRaw<{ d: Date; n: bigint }[]>`
        select (starts_at at time zone 'Asia/Ho_Chi_Minh')::date as d, count(*) as n from spa_appointments
        where property_id = ${propertyId} and status not in ('CANCELLED', 'NO_SHOW')
          and (starts_at at time zone 'Asia/Ho_Chi_Minh')::date between ${from}::date and ${to}::date
        group by 1`,
      this.prisma.$queryRaw<{ d: Date; pax: bigint }[]>`
        select (s.starts_at at time zone 'Asia/Ho_Chi_Minh')::date as d, sum(s.pax)::bigint as pax from event_sessions s join events e on e.id = s.event_id
        where e.property_id = ${propertyId} and e.status in ('TENTATIVE', 'DEFINITE')
          and (s.starts_at at time zone 'Asia/Ho_Chi_Minh')::date between ${from}::date and ${to}::date
        group by 1`,
      this.prisma.$queryRaw<{ d: Date; department: string; n: bigint }[]>`
        select re.date as d, e.department, count(*) as n from roster_entries re join employees e on e.id = re.employee_id
        where e.property_id = ${propertyId} and re.kind = 'SHIFT' and re.date between ${from}::date and ${to}::date
        group by 1, 2`,
    ]);
    const w = laborWeights();
    const threshold = deviationPct();
    const out = [];
    for (let i = 0; i < days; i++) {
      const d = addDays(from, i);
      const r = rooms.find((x) => fromDbDate(x.d) === d);
      const load = {
        arrivals: Number(r?.arrivals ?? 0), departures: Number(r?.departures ?? 0), stayovers: Number(r?.stayovers ?? 0), inHouseGuests: Number(r?.guests ?? 0),
        spaTreatments: Number(spa.find((x) => fromDbDate(x.d) === d)?.n ?? 0), eventGuests: Number(events.find((x) => fromDbDate(x.d) === d)?.pax ?? 0),
      };
      const rec = recommendHeadcount(load, w);
      const sched: Record<LaborDept, number> = { FO: 0, HK: 0, SPA: 0, FB: 0 };
      const hasRoster: Record<LaborDept, boolean> = { FO: false, HK: false, SPA: false, FB: false };
      for (const x of roster.filter((x) => fromDbDate(x.d) === d)) {
        const k = DEPT_OF[x.department];
        if (k) {
          sched[k] += Number(x.n);
          hasRoster[k] = true;
        }
      }
      out.push({
        date: d,
        load,
        departments: DEPTS.map((k) => {
          const dev = laborDeviationPct(sched[k], rec[k]);
          return { department: k, recommended: rec[k], scheduled: sched[k], deviationPct: dev, rostered: hasRoster[k], flagged: hasRoster[k] && dev !== null && Math.abs(dev) > threshold };
        }),
      });
    }
    return { propertyId, from, to, thresholdPct: threshold, weights: w, days: out };
  }

  /** Tạo cảnh báo nhân sự cho ngày / bộ phận lệch quá ngưỡng (mỗi ngày mỗi bộ phận một lần) */
  async scan(propertyId?: string) {
    const unlock = this.redis ? await this.redis.tryLock('labor-forecast-scan', 120_000) : async () => undefined;
    if (!unlock) return { created: 0, busy: true };
    try {
      const props = propertyId ? [{ id: propertyId }] : await this.prisma.property.findMany({ where: { status: 'ACTIVE' }, select: { id: true } });
      let created = 0;
      for (const p of props) {
        const f = await this.forecast(p.id);
        for (const day of f.days) {
          for (const x of day.departments.filter((x) => x.flagged)) {
            const over = (x.deviationPct ?? 0) > 0;
            const title = `${fmtDate(day.date)} bộ phận ${x.department}: xếp ${x.scheduled} người, khối lượng việc cần ${x.recommended} (${over ? 'thừa' : 'thiếu'} ${Math.abs(x.deviationPct ?? 0)}%)`;
            const r = await this.prisma.hrAlert.createManyAndReturn({ data: [{ propertyId: p.id, kind: 'LABOR_DEVIATION', refKey: `LABOR:${p.id}:${day.date}:${x.department}`, department: x.department, title, detail: { date: day.date, ...x, load: day.load } }], skipDuplicates: true });
            if (!r.length) continue;
            created++;
            const url = process.env.HR_ALERT_WEBHOOK_URL;
            if (url) await this.hooks?.enqueue('hr.labor_deviation', url, { propertyId: p.id, title, date: day.date, ...x }).catch((e) => this.log.warn((e as Error).message));
          }
        }
      }
      return { created };
    } finally {
      await unlock();
    }
  }
}

@Controller()
export class LaborForecastController {
  constructor(private readonly svc: LaborForecastService) {}

  @Allow([Role.HR, Role.MANAGER], 'param:propertyId')
  @Perm('HR.LABOR.FORECAST')
  @Get('properties/:propertyId/labor-forecast')
  forecast(@Param('propertyId') pid: string, @Query('days') days?: string, @Query('from') from?: string) {
    const n = Math.min(31, Math.max(1, Number(days) || 14));
    return this.svc.forecast(pid, n, from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : undefined);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('HR.LABOR.FORECAST')
  @Post('properties/:propertyId/labor-forecast/scan')
  @HttpCode(200)
  scan(@Param('propertyId') pid: string) {
    return this.svc.scan(pid);
  }
}
