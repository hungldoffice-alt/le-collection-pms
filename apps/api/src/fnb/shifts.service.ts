import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@lc/db';
import { fromDbDate, toDbDate } from '@lc/shared';
import { AuthUser, can } from '../auth/auth.types';
import { R } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { ackHandover } from '../shift-log/handover';
import type { CloseShiftDto, OpenShiftDto } from './dto';

type ShiftRow = { id: string; propertyId: string; outletId: string | null; username: string; fullName: string | null; businessDate: Date; openedAt: Date; openingFloat: bigint; closedAt: Date | null; countedCash: bigint | null; expectedCash: bigint | null; summary: Prisma.JsonValue; note: string | null };

/**
 * Ca thu ngân (theo Smile POS): mở ca với tiền lẻ đầu ca; trong ca mọi thanh toán người đó ghi tại cơ sở được cộng vào ca;
 * đóng ca đếm tiền mặt, so với tiền đầu ca + tiền mặt thu trong ca để ra chênh lệch (báo cáo Z).
 */
@Injectable()
export class ShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Tổng thu trong ca theo hình thức thanh toán (số âm là hoàn tiền / huỷ thanh toán) */
  private async totals(s: ShiftRow, until = new Date()) {
    const rows = await this.prisma.payment.groupBy({
      by: ['method'],
      where: { propertyId: s.propertyId, createdBy: s.username, createdAt: { gte: s.openedAt, lt: s.closedAt ?? until } },
      _sum: { amount: true },
      _count: true,
    });
    const byMethod = Object.fromEntries(rows.map((r) => [r.method, { amount: String(r._sum.amount ?? 0n), count: r._count }]));
    const cash = BigInt(byMethod.CASH?.amount ?? '0');
    const all = rows.reduce((a, r) => a + (r._sum.amount ?? 0n), 0n);
    return { byMethod, cashIn: String(cash), total: String(all), expectedCash: String(s.openingFloat + cash) };
  }

  private view(s: ShiftRow, t: Awaited<ReturnType<ShiftsService['totals']>>) {
    return {
      ...s,
      businessDate: fromDbDate(s.businessDate),
      openingFloat: String(s.openingFloat),
      countedCash: s.countedCash === null ? null : String(s.countedCash),
      expectedCash: s.expectedCash === null ? t.expectedCash : String(s.expectedCash),
      variance: s.countedCash === null ? null : String(s.countedCash - (s.expectedCash ?? 0n)),
      totals: t,
    };
  }

  async current(propertyId: string, u: AuthUser) {
    const s = await this.prisma.cashierShift.findFirst({ where: { propertyId, username: u.username, closedAt: null } });
    return s ? this.view(s, await this.totals(s)) : null;
  }

  async open(propertyId: string, dto: OpenShiftDto, u: AuthUser) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    if (dto.outletId && !(await this.prisma.fnbOutlet.findFirst({ where: { id: dto.outletId, propertyId } }))) throw new NotFoundException('Điểm bán không thuộc cơ sở');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const s = await tx.cashierShift.create({ data: { propertyId, outletId: dto.outletId, username: u.username, fullName: u.fullName, businessDate: prop.businessDate, openingFloat: BigInt(dto.openingFloat) } });
        // Phase 87: ca lễ tân (không gắn điểm bán) phải xác nhận việc bàn giao quan trọng
        const acked = dto.outletId ? [] : await ackHandover(tx, propertyId, s.id, u.username, dto.ackLogEntryIds);
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'shift.open', entity: 'cashier_shift', entityId: s.id, after: { openingFloat: dto.openingFloat, outletId: dto.outletId ?? null, ackedHandover: acked } });
        return this.view(s, { byMethod: {}, cashIn: '0', total: '0', expectedCash: dto.openingFloat });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Bạn đang có ca mở tại cơ sở này, đóng ca trước khi mở ca mới');
      throw e;
    }
  }

  /** Đóng ca: chỉ người mở ca, hoặc quản lý cơ sở. Lưu tổng theo hình thức và chênh lệch tiền mặt. */
  async close(id: string, dto: CloseShiftDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM cashier_shifts WHERE id = ${id}::uuid FOR UPDATE`;
      const s = await tx.cashierShift.findUnique({ where: { id } });
      if (!s) throw new NotFoundException('Không có ca');
      if (s.username !== u.username && !can(u, [Role.MANAGER], s.propertyId)) throw new ForbiddenException('Chỉ người mở ca hoặc quản lý được đóng ca');
      if (s.closedAt) throw new ConflictException('Ca đã đóng');
      const now = new Date();
      const t = await this.totals(s, now);
      const counted = BigInt(dto.countedCash);
      const expected = BigInt(t.expectedCash);
      if (counted !== expected && (dto.note ?? '').trim().length < 10) throw new BadRequestException('Tiền mặt đếm được lệch so với sổ: ghi rõ lý do chênh lệch (tối thiểu 10 ký tự)');
      const done = await tx.cashierShift.update({ where: { id }, data: { closedAt: now, countedCash: counted, expectedCash: expected, summary: t as unknown as Prisma.InputJsonValue, note: dto.note } });
      await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId, action: 'shift.close', entity: 'cashier_shift', entityId: id, after: { expected: String(expected), counted: dto.countedCash, variance: String(counted - expected), closedBy: u.username } });
      return this.view(done, t);
    });
  }

  async get(id: string, u: AuthUser) {
    const s = await this.prisma.cashierShift.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không có ca');
    if (s.username !== u.username && !can(u, [...R.FINANCE], s.propertyId)) throw new ForbiddenException('Không có quyền xem ca này');
    return this.view(s, s.summary && s.closedAt ? (s.summary as unknown as Awaited<ReturnType<ShiftsService['totals']>>) : await this.totals(s));
  }

  /** Danh sách ca của cơ sở theo ngày kinh doanh (kế toán, quản lý) */
  async list(propertyId: string, date?: string) {
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    const bd = date ? toDbDate(date) : prop.businessDate;
    const rows = await this.prisma.cashierShift.findMany({ where: { propertyId, OR: [{ businessDate: bd }, { closedAt: null }] }, orderBy: { openedAt: 'asc' } });
    const out = [];
    for (const s of rows) out.push(this.view(s, s.summary && s.closedAt ? (s.summary as unknown as Awaited<ReturnType<ShiftsService['totals']>>) : await this.totals(s)));
    return { businessDate: fromDbDate(bd), shifts: out };
  }
}
