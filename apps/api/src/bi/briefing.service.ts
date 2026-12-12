import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Prisma, PropertyStatus, Role } from '@lc/db';
import { BRIEFING_DEFAULT_AT, NON_REVENUE_DEPARTMENTS, addDays, briefingDue, dailyTarget, einvoiceSla, fmtDate, formatVnd, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { EmailProvider } from '../messaging/providers';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { METHOD, streamOf } from './bi.service';

const STREAMS = ['Phòng', 'Ăn uống', 'Spa', 'Đưa đón', 'Giặt là', 'Khác'];
const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
const pct = (a: bigint, b: bigint) => (b > 0n ? Number((a * 1000n) / b) / 10 : null);

type Flag = { propertyId: string; kind: 'OOO_OVERDUE' | 'INCIDENT' | 'STOCK_LOW' | 'AUDIT_EXCEPTION' | 'EINVOICE_LATE'; severity: 'HIGH' | 'MEDIUM'; text: string };

/**
 * Phase 99: bản tin điều hành buổi sáng (mặc định 07:30 giờ Việt Nam, MORNING_BRIEFING_AT).
 * Hôm qua: doanh thu thuần theo dòng (phòng, ăn uống, spa…) so chỉ tiêu ngày (chỉ tiêu tháng / số ngày), tiền thu theo hình thức.
 * Hôm nay: khách đến, khách đi, khách VIP, đoàn (đặt phòng thuộc sự kiện hoặc từ 3 phòng).
 * Cờ đỏ: phòng hỏng / tạm ngừng quá ngày dự kiến xong, sự cố lưu trú chưa đóng, hàng dưới mức đặt hàng, ngoại lệ sau Night Audit, hoá đơn điện tử trễ.
 * Gửi tự động một lần mỗi ngày tới MORNING_BRIEFING_TO (email, cách nhau dấu phẩy) và webhook MORNING_BRIEFING_WEBHOOK_URL.
 */
@Injectable()
export class BriefingService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('MorningBriefing');
  private readonly mailer = new EmailProvider();
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    // kiểm tra mỗi 5 phút: đến giờ và hôm nay chưa gửi thì gửi
    this.timer = setInterval(() => void this.sendIfDue().catch((e) => this.log.error(e)), 5 * 60_000);
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private at() {
    const v = process.env.MORNING_BRIEFING_AT ?? '';
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : BRIEFING_DEFAULT_AT;
  }

  /** Bản tin cho người xem (chỉ các cơ sở người đó là quản lý / kế toán) */
  forUser(u: AuthUser, date?: string) {
    return this.build(date, (pid) => can(u, [Role.MANAGER, Role.ACCOUNTANT], pid));
  }

  async build(dateIn: string | undefined, allow: (pid: string) => boolean = () => true) {
    const date = (dateIn ?? todayVN()) as IsoDate;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Ngày không hợp lệ');
    const y = addDays(date, -1);
    const props = (await this.prisma.property.findMany({ where: { status: PropertyStatus.ACTIVE }, select: { id: true, name: true, shortName: true }, orderBy: { id: 'asc' } })).filter((p) => allow(p.id));
    const ids = props.map((p) => p.id);
    if (!ids.length) return { date, yesterday: y, properties: [], revenue: [], collections: [], today: [], flags: [] as Flag[] };

    // ---------------------------------------------------------------- hôm qua: doanh thu theo dòng, chỉ tiêu, tiền thu
    const [rev, targets, pays] = await Promise.all([
      this.prisma.$queryRaw<{ property_id: string; usali_dept: string; department: string; net: bigint }[]>`
        select property_id, usali_dept, department, sum(net)::bigint as net from folio_lines
        where property_id = any(${ids}) and business_date = ${y}::date and not (department = any(${[...NON_REVENUE_DEPARTMENTS]}))
        group by property_id, usali_dept, department`,
      this.prisma.revenueTarget.findMany({ where: { propertyId: { in: ids }, month: y.slice(0, 7) } }),
      this.prisma.$queryRaw<{ property_id: string; method: string; amount: bigint }[]>`
        select property_id, method::text as method, sum(amount)::bigint as amount from payments
        where property_id = any(${ids}) and business_date = ${y}::date group by property_id, method`,
    ]);
    const revenue = props.map((p) => {
      const by: Record<string, bigint> = Object.fromEntries(STREAMS.map((s) => [s, 0n]));
      for (const r of rev.filter((x) => x.property_id === p.id)) by[streamOf(r.usali_dept, r.department)] += r.net;
      const total = Object.values(by).reduce((a, b) => a + b, 0n);
      const t = targets.find((x) => x.propertyId === p.id);
      const target = t ? dailyTarget(t.amount, t.month) : null;
      return { propertyId: p.id, total: total.toString(), target: target?.toString() ?? null, achievedPct: target ? pct(total, target) : null, byStream: STREAMS.map((s) => ({ stream: s, amount: by[s].toString() })) };
    });
    const collections = props.map((p) => {
      const xs = pays.filter((x) => x.property_id === p.id);
      return { propertyId: p.id, total: xs.reduce((a, x) => a + x.amount, 0n).toString(), byMethod: xs.filter((x) => x.amount !== 0n).map((x) => ({ method: x.method, label: METHOD[x.method] ?? x.method, amount: x.amount.toString() })) };
    });

    // ---------------------------------------------------------------- hôm nay: khách đến / đi, VIP, đoàn
    const d = new Date(date + 'T00:00:00Z');
    const [arr, dep, inHouseVip] = await Promise.all([
      this.prisma.reservation.findMany({
        where: { propertyId: { in: ids }, checkIn: d, status: { in: ['TENTATIVE', 'CONFIRMED', 'CHECKED_IN'] }, houseUse: false },
        select: { id: true, code: true, propertyId: true, eventId: true, guest: { select: { fullName: true, vip: true } }, _count: { select: { rooms: true } } },
      }),
      this.prisma.reservation.groupBy({ by: ['propertyId'], where: { propertyId: { in: ids }, checkOut: d, status: { in: ['CHECKED_IN', 'CHECKED_OUT'] } }, _count: { _all: true } }),
      this.prisma.reservation.findMany({ where: { propertyId: { in: ids }, status: 'CHECKED_IN', checkIn: { lt: d }, guest: { vip: { not: null } } }, select: { code: true, propertyId: true, guest: { select: { fullName: true, vip: true } } } }),
    ]);
    const today = props.map((p) => {
      const a = arr.filter((r) => r.propertyId === p.id);
      return {
        propertyId: p.id,
        arrivals: a.length,
        arrivalRooms: a.reduce((s, r) => s + r._count.rooms, 0),
        departures: dep.find((x) => x.propertyId === p.id)?._count._all ?? 0,
        vips: [...a.filter((r) => r.guest.vip).map((r) => ({ code: r.code, name: r.guest.fullName, vip: r.guest.vip, arriving: true })), ...inHouseVip.filter((r) => r.propertyId === p.id).map((r) => ({ code: r.code, name: r.guest.fullName, vip: r.guest.vip, arriving: false }))],
        groups: a.filter((r) => r.eventId || r._count.rooms >= 3).map((r) => ({ code: r.code, name: r.guest.fullName, rooms: r._count.rooms })),
      };
    });

    // ---------------------------------------------------------------- cờ đỏ
    const flags: Flag[] = [];
    const name = (pid: string) => props.find((p) => p.id === pid)?.shortName ?? pid;
    const ooo = await this.prisma.room.findMany({ where: { propertyId: { in: ids }, isActive: true, hkStatus: { in: ['OUT_OF_ORDER', 'OUT_OF_SERVICE'] }, oosUntil: { lt: d } }, select: { propertyId: true, number: true, oosUntil: true, oosReason: true } });
    for (const r of ooo) flags.push({ propertyId: r.propertyId, kind: 'OOO_OVERDUE', severity: 'HIGH', text: `${name(r.propertyId)}: phòng ${r.number} hỏng / tạm ngừng quá ngày dự kiến ${fmtDate(r.oosUntil)}${r.oosReason ? ` (${r.oosReason})` : ''}` });
    const inc = await this.prisma.stayIncident.groupBy({ by: ['propertyId', 'severity'], where: { propertyId: { in: ids }, status: { in: ['OPEN', 'IN_PROGRESS'] } }, _count: { _all: true } });
    for (const g of inc) flags.push({ propertyId: g.propertyId, kind: 'INCIDENT', severity: g.severity === 'HIGH' ? 'HIGH' : 'MEDIUM', text: `${name(g.propertyId)}: ${g._count._all} sự cố lưu trú mức ${g.severity} chưa đóng` });
    const low = await this.prisma.$queryRaw<{ property_id: string; code: string; name: string; qty: Prisma.Decimal; reorder: Prisma.Decimal }[]>`
      select w.property_id, i.code, i.name, sum(b.qty) as qty, i.reorder_level as reorder
      from stock_items i join stock_balances b on b.item_id = i.id join warehouses w on w.id = b.warehouse_id
      where i.is_active and i.reorder_level is not null and w.is_active and w.property_id = any(${ids})
      group by w.property_id, i.id having sum(b.qty) < i.reorder_level`;
    for (const r of low) flags.push({ propertyId: r.property_id, kind: 'STOCK_LOW', severity: 'MEDIUM', text: `${name(r.property_id)}: ${r.code} ${r.name} còn ${Number(r.qty)} (mức đặt hàng ${Number(r.reorder)})` });
    const ex = await this.prisma.auditException.groupBy({ by: ['propertyId'], where: { propertyId: { in: ids }, status: 'OPEN' }, _count: { _all: true } });
    for (const g of ex) flags.push({ propertyId: g.propertyId, kind: 'AUDIT_EXCEPTION', severity: 'HIGH', text: `${name(g.propertyId)}: ${g._count._all} ngoại lệ sau Night Audit chưa xử lý` });
    const now = new Date();
    const inv = await this.prisma.eInvoice.findMany({ where: { propertyId: { in: ids }, status: { in: ['PENDING', 'FAILED'] }, createdAt: { gte: new Date(now.getTime() - 31 * 864e5) } }, select: { propertyId: true, status: true, createdAt: true } });
    const afterMin = Number(process.env.EINVOICE_ALERT_AFTER_MIN) || 60;
    const late = new Map<string, number>();
    for (const i of inv) if (einvoiceSla(i, now, afterMin) !== 'OK') late.set(i.propertyId, (late.get(i.propertyId) ?? 0) + 1);
    for (const [pid, n] of late) flags.push({ propertyId: pid, kind: 'EINVOICE_LATE', severity: 'HIGH', text: `${name(pid)}: ${n} hoá đơn điện tử chưa có mã CQT đúng hạn` });
    flags.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'HIGH' ? -1 : 1));

    return { date, yesterday: y, properties: props, revenue, collections, today, flags };
  }

  /** Bản tin dạng chữ để gửi email */
  toText(b: Awaited<ReturnType<BriefingService['build']>>) {
    const name = (pid: string) => b.properties.find((p) => p.id === pid)?.name ?? pid;
    const L: string[] = [`BẢN TIN ĐIỀU HÀNH ${fmtDate(b.date)}`, ''];
    L.push(`1. Doanh thu thuần ngày ${fmtDate(b.yesterday)} (trước phí phục vụ, VAT)`);
    for (const r of b.revenue) {
      const streams = r.byStream.filter((s) => s.amount !== '0').map((s) => `${s.stream} ${formatVnd(BigInt(s.amount))}`).join(', ');
      L.push(`- ${name(r.propertyId)}: ${formatVnd(BigInt(r.total))}${r.target ? ` / chỉ tiêu ${formatVnd(BigInt(r.target))} (${r.achievedPct}%)` : ' (chưa đặt chỉ tiêu)'}${streams ? `. ${streams}` : ''}`);
    }
    L.push('', `2. Tiền thu ngày ${fmtDate(b.yesterday)}`);
    for (const c of b.collections) L.push(`- ${name(c.propertyId)}: ${formatVnd(BigInt(c.total))}${c.byMethod.length ? ` (${c.byMethod.map((m) => `${m.label} ${formatVnd(BigInt(m.amount))}`).join(', ')})` : ''}`);
    L.push('', `3. Hôm nay ${fmtDate(b.date)}`);
    for (const t of b.today) {
      L.push(`- ${name(t.propertyId)}: ${t.arrivals} đặt phòng đến (${t.arrivalRooms} phòng), ${t.departures} đi`);
      for (const v of t.vips) L.push(`  VIP ${v.vip}: ${v.name} (${v.code})${v.arriving ? ', đến hôm nay' : ', đang ở'}`);
      for (const g of t.groups) L.push(`  Đoàn: ${g.name} (${g.code}), ${g.rooms} phòng`);
    }
    L.push('', `4. Cờ đỏ (${b.flags.length})`);
    if (!b.flags.length) L.push('- Không có');
    for (const f of b.flags) L.push(`- ${f.severity === 'HIGH' ? '[CAO] ' : ''}${f.text}`);
    return L.join('\n');
  }

  /** Đến giờ hẹn và hôm nay chưa gửi thì gửi (một lần mỗi ngày, kể cả khi chạy nhiều bản API) */
  async sendIfDue(now = new Date()) {
    const { day, due } = briefingDue(now, this.at());
    if (!due) return { sent: false, reason: 'not_due' as const };
    const to = (process.env.MORNING_BRIEFING_TO ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const hook = process.env.MORNING_BRIEFING_WEBHOOK_URL;
    if (!to.length && !hook) return { sent: false, reason: 'not_configured' as const };
    const unlock = await this.redis.tryLock('morning-briefing', 120_000);
    if (!unlock) return { sent: false, reason: 'busy' as const };
    try {
      if (await this.prisma.auditLog.findFirst({ where: { action: 'bi.briefing_sent', entityId: day }, select: { id: true } })) return { sent: false, reason: 'already_sent' as const };
      const b = await this.build(day);
      const text = this.toText(b);
      const results: { to: string; ok: boolean; error?: string }[] = [];
      for (const r of to) {
        const res = await this.mailer.send(r, `Bản tin điều hành ${fmtDate(day)}`, text);
        results.push({ to: r, ok: res.ok, ...(res.ok ? {} : { error: res.error }) });
      }
      if (hook) await this.hooks?.enqueue('bi.morning_briefing', hook, { ...b, title: `Bản tin điều hành ${fmtDate(day)}`, text }).catch((e) => this.log.warn(`Không gửi được webhook bản tin: ${(e as Error).message}`));
      await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: 'system:morning-briefing', action: 'bi.briefing_sent', entity: 'briefing', entityId: day, after: { recipients: results.length, ok: results.filter((r) => r.ok).length, flags: b.flags.length, webhook: !!hook } }));
      return { sent: true, day, results };
    } finally {
      await unlock();
    }
  }

  // ---------------------------------------------------------------- chỉ tiêu doanh thu tháng

  targets(u: AuthUser, year: string) {
    return this.prisma.revenueTarget.findMany({ where: { month: { startsWith: `${year}-` } }, orderBy: [{ propertyId: 'asc' }, { month: 'asc' }] }).then((xs) => xs.filter((x) => can(u, [Role.MANAGER, Role.ACCOUNTANT], x.propertyId)).map((x) => ({ ...x, amount: x.amount.toString() })));
  }

  async setTarget(u: AuthUser, propertyId: string, month: string, amount: bigint) {
    if (!can(u, [Role.MANAGER], propertyId)) throw new BadRequestException('Chỉ quản lý cơ sở đặt chỉ tiêu');
    if (amount < 0n) throw new BadRequestException('Chỉ tiêu không âm');
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.revenueTarget.findUnique({ where: { propertyId_month: { propertyId, month } } });
      const out = await tx.revenueTarget.upsert({ where: { propertyId_month: { propertyId, month } }, create: { propertyId, month, amount, updatedBy: u.username }, update: { amount, updatedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'bi.revenue_target', entity: 'revenue_target', entityId: out.id, before: before ? { amount: before.amount.toString() } : null, after: { month, amount: amount.toString() } });
      return { ...out, amount: out.amount.toString() };
    });
  }
}
