import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PropertyStatus, ReservationStatus, Role } from '@lc/db';
import { fromDbDate, META_CHANNEL_LABEL, metaChannelOf, nightsBetween, normUtm, roi, toDbDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { CampaignDto, CampaignPatchDto, SpendDto } from './dto';

const ROLES: Role[] = [Role.MANAGER, Role.SALES, Role.ACCOUNTANT];
const SOLD = [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT];

/**
 * Phase 71: chiến dịch tiếp thị (mã = utm_campaign), chi phí quảng cáo theo ngày, và báo cáo lợi nhuận ròng
 * theo kênh / chiến dịch: doanh thu phòng − hoa hồng đại lý / OTA đã ghi nhận − chi phí quảng cáo; giảm giá khuyến mãi
 * (lấy từ nhật ký áp mã) tính vào chi phí có được khách.
 */
@Injectable()
export class MarketingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private visible(u: AuthUser, ids: string[]) {
    return ids.filter((id) => can(u, ROLES, id));
  }
  private chainWide(u: AuthUser) {
    return u.roles.some((r) => r.propertyId === null && (r.role === Role.ADMIN || ROLES.includes(r.role)));
  }
  private assertCampaignScope(u: AuthUser, propertyId: string | null) {
    if (propertyId === null ? !this.chainWide(u) : !can(u, [Role.MANAGER, Role.SALES], propertyId)) throw new ForbiddenException('Bạn không quản lý chiến dịch của phạm vi này');
  }

  async campaigns(u: AuthUser) {
    const props = (await this.prisma.property.findMany({ select: { id: true } })).map((p) => p.id);
    const vis = this.visible(u, props);
    const rows = await this.prisma.marketingCampaign.findMany({
      where: { OR: [{ propertyId: { in: vis } }, ...(this.chainWide(u) || vis.length ? [{ propertyId: null }] : [])] },
      include: { spends: { select: { amount: true } } },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(({ spends, ...c }) => ({ ...c, startDate: c.startDate ? fromDbDate(c.startDate) : null, endDate: c.endDate ? fromDbDate(c.endDate) : null, totalSpend: spends.reduce((s, x) => s + x.amount, 0n) }));
  }

  async create(u: AuthUser, dto: CampaignDto) {
    const code = normUtm(dto.code);
    if (!code) throw new BadRequestException('Mã chiến dịch không hợp lệ');
    const propertyId = dto.propertyId?.trim() || null;
    this.assertCampaignScope(u, propertyId);
    if (dto.startDate && dto.endDate && dto.endDate.slice(0, 10) < dto.startDate.slice(0, 10)) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const c = await tx.marketingCampaign.create({ data: { code, name: dto.name.trim(), propertyId, channel: dto.channel?.trim() || null, startDate: dto.startDate ? toDbDate(dto.startDate.slice(0, 10)) : null, endDate: dto.endDate ? toDbDate(dto.endDate.slice(0, 10)) : null, createdBy: u.username } });
        await this.audit.log(tx, { actor: u.username, propertyId: propertyId ?? undefined, action: 'marketing.campaign.create', entity: 'marketing_campaign', entityId: c.id, after: { code, name: c.name, channel: c.channel } });
        return c;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException(`Đã có chiến dịch mã ${code}`);
      throw e;
    }
  }

  private async load(u: AuthUser, id: string) {
    const c = await this.prisma.marketingCampaign.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không có chiến dịch');
    this.assertCampaignScope(u, c.propertyId);
    return c;
  }

  async patch(u: AuthUser, id: string, dto: CampaignPatchDto) {
    const c = await this.load(u, id);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.marketingCampaign.update({ where: { id }, data: { name: dto.name?.trim(), channel: dto.channel === undefined ? undefined : dto.channel.trim() || null, endDate: dto.endDate ? toDbDate(dto.endDate.slice(0, 10)) : undefined, isActive: dto.isActive } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId ?? undefined, action: 'marketing.campaign.update', entity: 'marketing_campaign', entityId: id, before: { name: c.name, isActive: c.isActive }, after: { name: r.name, isActive: r.isActive } });
      return r;
    });
  }

  async spends(u: AuthUser, id: string) {
    await this.load(u, id);
    const rows = await this.prisma.campaignSpend.findMany({ where: { campaignId: id }, orderBy: { spendDate: 'desc' }, take: 500 });
    return rows.map((s) => ({ ...s, spendDate: fromDbDate(s.spendDate) }));
  }

  async addSpend(u: AuthUser, id: string, dto: SpendDto) {
    const c = await this.load(u, id);
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.campaignSpend.create({ data: { campaignId: id, spendDate: toDbDate(dto.spendDate.slice(0, 10)), amount: BigInt(dto.amount), note: dto.note?.trim() || null, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId ?? undefined, action: 'marketing.spend', entity: 'campaign_spend', entityId: s.id, after: { campaign: c.code, spendDate: dto.spendDate.slice(0, 10), amount: dto.amount } });
      return { ...s, spendDate: fromDbDate(s.spendDate) };
    });
  }

  /**
   * Lợi nhuận ròng theo kênh và theo chiến dịch, cho các đặt phòng có ngày đến trong kỳ (đã xác nhận / đang ở / đã đi).
   * Doanh thu = giá phòng từng đêm khách trả (đã gồm phí, VAT) + giường phụ. Hoa hồng = bảng hoa hồng đã ghi nhận.
   * Chi phí quảng cáo: chi phí chiến dịch trong kỳ; chiến dịch chung chuỗi chỉ tính khi xem toàn chuỗi.
   */
  async roiReport(u: AuthUser, q: { from: string; to: string; propertyId?: string }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(q.from) || !/^\d{4}-\d{2}-\d{2}$/.test(q.to) || q.from > q.to) throw new BadRequestException('Chọn kỳ báo cáo hợp lệ');
    const all = (await this.prisma.property.findMany({ where: { status: { not: PropertyStatus.CLOSED } }, select: { id: true } })).map((p) => p.id);
    let ids = this.visible(u, all);
    if (q.propertyId) {
      if (!ids.includes(q.propertyId)) throw new ForbiddenException('Bạn không xem được cơ sở này');
      ids = [q.propertyId];
    }
    const chain = !q.propertyId && this.chainWide(u);
    const res = await this.prisma.reservation.findMany({
      where: { propertyId: { in: ids }, status: { in: SOLD }, houseUse: false, checkIn: { gte: toDbDate(q.from), lte: toDbDate(q.to) } },
      select: {
        id: true, channel: true, utmSource: true, utmMedium: true, utmCampaign: true, referralCode: true, checkIn: true, checkOut: true,
        agent: { select: { code: true, name: true } },
        commission: { select: { amount: true } },
        rooms: { select: { ratePerNight: true, extraBeds: true, extraBedRate: true, nightRates: { select: { rate: true } } } },
      },
    });
    const promoLogs = res.length ? await this.prisma.auditLog.findMany({ where: { action: 'reservation.promo', entityId: { in: res.map((r) => r.id) } }, select: { entityId: true, after: true } }) : [];
    const promo = new Map<string, bigint>();
    for (const l of promoLogs) {
      const rooms = ((l.after as { rooms?: { base: string; rate: string }[] } | null)?.rooms ?? []);
      const d = rooms.reduce((s, r) => s + (BigInt(r.base) - BigInt(r.rate)), 0n);
      if (l.entityId) promo.set(l.entityId, (promo.get(l.entityId) ?? 0n) + (d > 0n ? d : 0n));
    }
    type Acc = { key: string; label: string; bookings: number; roomNights: number; gross: bigint; commission: bigint; promoDiscount: bigint; adSpend: bigint };
    const byChannel = new Map<string, Acc>();
    const byCampaign = new Map<string, Acc>();
    const bump = (m: Map<string, Acc>, key: string, label: string, add: Partial<Acc>) => {
      const a = m.get(key) ?? { key, label, bookings: 0, roomNights: 0, gross: 0n, commission: 0n, promoDiscount: 0n, adSpend: 0n };
      a.bookings += add.bookings ?? 0;
      a.roomNights += add.roomNights ?? 0;
      a.gross += add.gross ?? 0n;
      a.commission += add.commission ?? 0n;
      a.promoDiscount += add.promoDiscount ?? 0n;
      a.adSpend += add.adSpend ?? 0n;
      m.set(key, a);
    };
    for (const r of res) {
      const nights = nightsBetween(fromDbDate(r.checkIn), fromDbDate(r.checkOut)).length;
      let gross = 0n;
      for (const rm of r.rooms) {
        gross += rm.nightRates.length ? rm.nightRates.reduce((s, n) => s + n.rate, 0n) : rm.ratePerNight * BigInt(nights);
        gross += rm.extraBedRate * BigInt(rm.extraBeds * nights);
      }
      const add = { bookings: 1, roomNights: nights * r.rooms.length, gross, commission: r.commission?.amount ?? 0n, promoDiscount: promo.get(r.id) ?? 0n };
      // Phase 110: đặt trên web nhưng đến từ meta-search (Google Hotel Ads, Tripadvisor) thì tách kênh riêng
      const meta = r.agent ? null : metaChannelOf(r);
      const ch = r.agent ? `agent:${r.agent.code}` : meta ? `meta:${meta}` : `channel:${r.channel ?? 'DIRECT'}`;
      bump(byChannel, ch, r.agent ? r.agent.name : meta ? `Meta-search: ${META_CHANNEL_LABEL[meta]}` : r.channel ?? 'Trực tiếp', add);
      const camp = r.utmCampaign ?? (r.utmSource ? `(${r.utmSource})` : r.referralCode ? `(giới thiệu)` : '(không gắn nguồn)');
      bump(byCampaign, camp, camp, add);
    }
    const camps = await this.prisma.marketingCampaign.findMany({
      where: { OR: [{ propertyId: { in: ids } }, ...(chain ? [{ propertyId: null }] : [])] },
      include: { spends: { where: { spendDate: { gte: toDbDate(q.from), lte: toDbDate(q.to) } }, select: { amount: true } } },
    });
    for (const c of camps) {
      const spend = c.spends.reduce((s, x) => s + x.amount, 0n);
      if (!spend && !byCampaign.has(c.code)) continue;
      bump(byCampaign, c.code, `${c.name} (${c.code})`, { adSpend: spend });
      const cur = byCampaign.get(c.code)!;
      cur.label = `${c.name} (${c.code})`;
      if (spend) bump(byChannel, `ads:${c.channel ?? 'khác'}`, `Quảng cáo: ${c.channel ?? 'khác'}`, { adSpend: spend });
    }
    const out = (m: Map<string, Acc>) => [...m.values()].map((a) => ({ ...a, ...roi(a) })).sort((x, y) => (y.net > x.net ? 1 : y.net < x.net ? -1 : 0));
    const channels = out(byChannel);
    const total = roi(channels.reduce((s, a) => ({ gross: s.gross + a.gross, commission: s.commission + a.commission, promoDiscount: s.promoDiscount + a.promoDiscount, adSpend: s.adSpend + a.adSpend }), { gross: 0n, commission: 0n, promoDiscount: 0n, adSpend: 0n }));
    return { from: q.from, to: q.to, propertyIds: ids, chainSpendIncluded: chain, channels, campaigns: out(byCampaign), total };
  }
}
