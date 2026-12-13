import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, PropertyStatus, Role } from '@lc/db';
import {
  BI_LEVEL_LABEL, biStatementTimeoutMs, channelLabel, findPii, INTERNAL_CHANNEL, NON_REVENUE_DEPARTMENTS, PROFIT_CENTER_LABEL, PROFIT_CENTERS, profitCenterOf, profitCenterOfIc, sharePct, stripPii,
  type BiLevel, type IsoDate, type ProfitCenter,
} from '@lc/shared';
import { can, hasPerm, type AuthUser } from '../auth/auth.types';
import { PrismaService, type Tx } from '../prisma/prisma.service';

const NEXT: Record<BiLevel, BiLevel | null> = { chain: 'entity', entity: 'property', property: 'center', center: 'channel', channel: null };
const DEFAULT_ENTITY = 'company';

type Fact = { propertyId: string; center: ProfitCenter; channel: string; net: bigint; internal: boolean; roomNights: number };

export interface ExplorerQuery {
  level: BiLevel;
  from: string;
  to: string;
  entityId?: string;
  propertyId?: string;
  center?: string;
}

/**
 * Phase 128: bảng điều hành nhiều chiều Chuỗi → Pháp nhân → Cơ sở → Trung tâm lợi nhuận (Phòng / Ăn uống / Spa / Giặt là / Nhà máy nước) → Kênh.
 * - Chạy trong giao dịch CHỈ ĐỌC (SET TRANSACTION READ ONLY), mỗi câu truy vấn bị giới hạn thời gian (BI_STATEMENT_TIMEOUT_MS, mặc định 15 giây):
 *   không ghi, không giữ khoá ghi, truy vấn nặng tự dừng thay vì làm chậm lễ tân.
 * - Chỉ các cơ sở người xem là quản lý / kế toán và có quyền BI.EXPLORE.
 * - Chỉ số tổng hợp (doanh thu thuần, đêm phòng, ADR, tỷ trọng); không tên, điện thoại, giấy tờ của khách; kết quả còn được lọc khoá cá nhân trước khi trả.
 * - Doanh thu nội bộ (nước bình, giặt đồ vải giữa các cơ sở) hiện riêng và bị loại khi cộng lên pháp nhân / toàn chuỗi.
 */
@Injectable()
export class BiExplorerService {
  constructor(private readonly prisma: PrismaService) {}

  /** Giao dịch chỉ đọc có giới hạn thời gian mỗi câu truy vấn */
  readOnly<T>(fn: (tx: Tx) => Promise<T>) {
    const ms = biStatementTimeoutMs(process.env.BI_STATEMENT_TIMEOUT_MS);
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
        await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${ms}`);
        await tx.$executeRawUnsafe(`SET LOCAL idle_in_transaction_session_timeout = ${ms + 5000}`);
        return fn(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: ms + 5000, maxWait: 5000 },
    );
  }

  async scope(u: AuthUser) {
    const props = await this.prisma.property.findMany({ where: { status: { not: PropertyStatus.CLOSED } }, select: { id: true, name: true, shortName: true, organizationId: true, organization: { select: { id: true, name: true, isActive: true } } }, orderBy: { id: 'asc' } });
    const company = await this.prisma.companyProfile.findUnique({ where: { id: 'company' }, select: { name: true } });
    const allowed = props.filter((p) => can(u, [Role.MANAGER, Role.ACCOUNTANT], p.id) && hasPerm(u, 'BI.EXPLORE', p.id));
    const entityOf = (p: (typeof props)[number]) => (p.organization?.isActive ? { id: p.organization.id, name: p.organization.name } : { id: DEFAULT_ENTITY, name: company?.name ?? 'Le Collection' });
    return allowed.map((p) => ({ id: p.id, name: p.name, shortName: p.shortName, entity: entityOf(p) }));
  }

  async drill(u: AuthUser, q: ExplorerQuery) {
    const t0 = Date.now();
    if (q.to < q.from) throw new BadRequestException('Đến ngày phải sau từ ngày');
    if ((Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 > 366) throw new BadRequestException('Tối đa 366 ngày mỗi lần xem');
    if (q.center && !(PROFIT_CENTERS as readonly string[]).includes(q.center)) throw new BadRequestException('Trung tâm lợi nhuận không hợp lệ');
    const scope = (await this.scope(u)).filter((p) => (!q.entityId || p.entity.id === q.entityId) && (!q.propertyId || p.id === q.propertyId));
    const ids = scope.map((p) => p.id);
    const facts = ids.length ? await this.readOnly((tx) => this.facts(tx, ids, q.from as IsoDate, q.to as IsoDate)) : [];
    const f = facts.filter((x) => !q.center || x.center === q.center);

    const keyOf = (x: Fact): { key: string; label: string } => {
      const p = scope.find((s) => s.id === x.propertyId)!;
      switch (q.level) {
        case 'chain': return { key: 'chain', label: 'Toàn chuỗi' };
        case 'entity': return { key: p.entity.id, label: p.entity.name };
        case 'property': return { key: p.id, label: p.name };
        case 'center': return { key: x.center, label: PROFIT_CENTER_LABEL[x.center] };
        case 'channel': return { key: x.channel, label: x.channel };
      }
    };
    // Cộng lên pháp nhân / toàn chuỗi: loại doanh thu nội bộ (đã là chi phí của cơ sở nhận)
    const eliminate = q.level === 'chain' || q.level === 'entity';
    const by = new Map<string, { key: string; label: string; revenue: bigint; internalRevenue: bigint; roomNights: number; roomsRevenue: bigint }>();
    for (const x of f) {
      const k = keyOf(x);
      const r = by.get(k.key) ?? by.set(k.key, { ...k, revenue: 0n, internalRevenue: 0n, roomNights: 0, roomsRevenue: 0n }).get(k.key)!;
      if (x.internal) r.internalRevenue += x.net;
      else r.revenue += x.net;
      r.roomNights += x.roomNights;
      if (x.center === 'ROOMS' && !x.internal) r.roomsRevenue += x.net;
    }
    const total = [...by.values()].reduce((a, r) => a + r.revenue + (eliminate ? 0n : r.internalRevenue), 0n);
    const next = NEXT[q.level];
    const rows = [...by.values()]
      .map((r) => {
        const value = r.revenue + (eliminate ? 0n : r.internalRevenue);
        return {
          key: r.key, label: r.label, revenue: r.revenue.toString(), internalRevenue: r.internalRevenue.toString(), eliminated: eliminate ? r.internalRevenue.toString() : '0', total: value.toString(),
          sharePct: sharePct(value, total), roomNights: r.roomNights, adr: r.roomNights ? ((r.roomsRevenue + BigInt(Math.floor(r.roomNights / 2))) / BigInt(r.roomNights)).toString() : null,
          drill: next ? { level: next, ...this.drillParams(q, r.key) } : null,
        };
      })
      .sort((a, b) => (BigInt(b.total) > BigInt(a.total) ? 1 : BigInt(b.total) < BigInt(a.total) ? -1 : a.label.localeCompare(b.label, 'vi')));
    const out = {
      level: q.level, levelLabel: BI_LEVEL_LABEL[q.level], from: q.from, to: q.to,
      filters: { entityId: q.entityId ?? null, propertyId: q.propertyId ?? null, center: q.center ?? null },
      breadcrumbs: this.breadcrumbs(q, scope),
      totals: { total: total.toString(), internalEliminated: eliminate ? [...by.values()].reduce((a, r) => a + r.internalRevenue, 0n).toString() : '0', roomNights: [...by.values()].reduce((a, r) => a + r.roomNights, 0) },
      rows,
      properties: scope.map((p) => ({ id: p.id, name: p.name, entityId: p.entity.id })),
      readOnly: true, statementTimeoutMs: biStatementTimeoutMs(process.env.BI_STATEMENT_TIMEOUT_MS), elapsedMs: Date.now() - t0,
      note: 'Doanh thu thuần trước phí phục vụ, VAT (folio), không gồm phiếu quà tặng, chênh lệch tỷ giá. Nhà máy nước, giặt đồ vải cho cơ sở khác: hoá đơn nội bộ đã phát hành, loại khi cộng lên pháp nhân / toàn chuỗi. Kênh = nguồn đặt phòng; dịch vụ không gắn đặt phòng tính là khách vãng lai.',
    };
    // chốt chặn cuối: không có khoá dữ liệu cá nhân nào trong kết quả
    const leaked = findPii(out);
    return leaked.length ? stripPii(out) : out;
  }

  private drillParams(q: ExplorerQuery, key: string) {
    const base = { from: q.from, to: q.to, entityId: q.entityId, propertyId: q.propertyId, center: q.center };
    switch (q.level) {
      case 'chain': return base;
      case 'entity': return { ...base, entityId: key };
      case 'property': return { ...base, propertyId: key };
      case 'center': return { ...base, center: key };
      default: return base;
    }
  }

  private breadcrumbs(q: ExplorerQuery, scope: { id: string; name: string; entity: { id: string; name: string } }[]) {
    const b: { level: BiLevel; label: string }[] = [{ level: 'chain', label: 'Toàn chuỗi' }];
    if (q.entityId) b.push({ level: 'entity', label: scope.find((p) => p.entity.id === q.entityId)?.entity.name ?? q.entityId });
    if (q.propertyId) b.push({ level: 'property', label: scope.find((p) => p.id === q.propertyId)?.name ?? q.propertyId });
    if (q.center) b.push({ level: 'center', label: PROFIT_CENTER_LABEL[q.center as ProfitCenter] ?? q.center });
    return b;
  }

  /** Dữ kiện tổng hợp: doanh thu folio theo cơ sở × bộ phận × kênh, đêm phòng theo kênh, hoá đơn nội bộ theo dịch vụ */
  private async facts(tx: Tx, ids: string[], from: IsoDate, to: IsoDate): Promise<Fact[]> {
    const [rev, nights, ic] = await Promise.all([
      tx.$queryRaw<{ property_id: string; usali_dept: string; department: string; channel: string | null; net: bigint }[]>`
        select fl.property_id, fl.usali_dept, fl.department, r.channel, sum(fl.net)::bigint as net
        from folio_lines fl join folios f on f.id = fl.folio_id left join reservations r on r.id = f.reservation_id
        where fl.property_id = any(${ids}) and fl.business_date >= ${from}::date and fl.business_date <= ${to}::date
          and not (fl.department = any(${[...NON_REVENUE_DEPARTMENTS]}))
        group by fl.property_id, fl.usali_dept, fl.department, r.channel`,
      tx.$queryRaw<{ property_id: string; channel: string | null; n: bigint }[]>`
        select rn.property_id, res.channel, count(*) as n
        from room_nights rn join reservation_rooms rr on rr.id = rn.reservation_room_id join reservations res on res.id = rr.reservation_id
        where rn.property_id = any(${ids}) and rn.kind = 'OCCUPIED' and rn.night >= ${from}::date and rn.night <= ${to}::date
          and res.house_use = false and res.status::text in ('CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT')
        group by rn.property_id, res.channel`,
      tx.$queryRaw<{ property_id: string; service: string; amount: bigint }[]>`
        select i.from_property_id as property_id, l.service::text as service, sum(l.amount)::bigint as amount
        from ic_invoice_lines l join ic_invoices i on i.id = l.invoice_id
        where i.from_property_id = any(${ids}) and i.status = 'ISSUED' and i.period_to >= ${from}::date and i.period_to <= ${to}::date
        group by i.from_property_id, l.service`,
    ]);
    const facts: Fact[] = rev.map((r) => ({ propertyId: r.property_id, center: profitCenterOf(r.usali_dept, r.department), channel: channelLabel(r.channel), net: r.net, internal: false, roomNights: 0 }));
    for (const n of nights) facts.push({ propertyId: n.property_id, center: 'ROOMS', channel: channelLabel(n.channel), net: 0n, internal: false, roomNights: Number(n.n) });
    for (const i of ic) facts.push({ propertyId: i.property_id, center: profitCenterOfIc(i.service), channel: INTERNAL_CHANNEL, net: i.amount, internal: true, roomNights: 0 });
    return facts;
  }
}
