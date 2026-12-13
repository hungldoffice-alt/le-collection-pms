import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { OpeningReadinessService } from './opening-readiness';
import { Prisma, PropertyKind, PropertyStatus, Role } from '@lc/db';
import { hasOutlets, hasRooms, PROPERTY_TRANSITIONS, type PropertyStatusCode } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { CreatePropertyDto, PropertyStatusDto } from './dto';

type Tx = Prisma.TransactionClient;
const SKIP = new Set(['id', 'propertyId', 'createdAt', 'updatedAt', 'updatedBy']);

/** Bản sao một dòng danh mục: bỏ khoá, cơ sở, thời điểm tạo và các quan hệ (chỉ giữ giá trị đơn) */
function plain<T extends object>(row: T, parentKey?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (SKIP.has(k) || k === parentKey) continue;
    if (v === null || typeof v !== 'object' || v instanceof Date || Prisma.Decimal.isDecimal(v)) out[k] = v;
    else if (Array.isArray(v) && v.every((x) => x === null || typeof x !== 'object')) out[k] = v;
  }
  return out;
}

/** "101-110, 201-203, V1" -> 101..110, 201..203, V1 (giữ số 0 ở đầu và tiền tố chữ: G01-G04) */
export function expandRooms(spec: string): string[] {
  const out: string[] = [];
  for (const part of spec.split(/[,;\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean)) {
    const m = part.match(/^([A-Z]*)(\d+)-([A-Z]*)(\d+)$/);
    if (!m) {
      if (!/^[A-Z0-9-]{1,12}$/.test(part)) throw new BadRequestException(`Số phòng không hợp lệ: ${part}`);
      out.push(part);
      continue;
    }
    const [, p1, a, p2, b] = m;
    if (p2 && p2 !== p1) throw new BadRequestException(`Khoảng phòng ${part}: hai đầu phải cùng tiền tố`);
    const from = +a, to = +b;
    if (to < from || to - from > 300) throw new BadRequestException(`Khoảng phòng ${part} không hợp lệ (tối đa 300 phòng)`);
    for (let n = from; n <= to; n++) out.push(`${p1}${String(n).padStart(a.length, '0')}`);
  }
  if (new Set(out).size !== out.length) throw new BadRequestException('Danh sách phòng có số trùng');
  return out;
}

/**
 * Thêm cơ sở mới cho chuỗi (thuê thêm khách sạn, nhà hàng, spa): tạo cơ sở ở trạng thái Đang thiết lập,
 * sao chép danh mục từ cơ sở có sẵn, tạo hạng phòng và phòng hàng loạt. Kích hoạt, tạm ngưng, đóng có lý do và ghi nhật ký.
 * Chỉ quản trị toàn chuỗi được làm. Không xoá cơ sở: cơ sở đã đóng giữ dữ liệu để báo cáo, đối chiếu.
 */
@Injectable()
export class PropertySetupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly readiness: OpeningReadinessService,
  ) {}

  private chainAdmin(u: AuthUser) {
    if (!u.roles.some((r) => r.role === Role.ADMIN && r.propertyId === null)) throw new ForbiddenException('Chỉ quản trị toàn chuỗi được thêm hoặc đổi trạng thái cơ sở');
  }

  async create(d: CreatePropertyDto, u: AuthUser) {
    this.chainAdmin(u);
    if (await this.prisma.property.findUnique({ where: { id: d.id }, select: { id: true } })) throw new ConflictException(`Mã cơ sở ${d.id} đã có`);
    const kind = d.kind as PropertyKind;
    if (d.roomTypes?.length && !hasRooms(kind)) throw new BadRequestException('Nhà hàng, spa không có phòng lưu trú');
    const from = d.copyFrom ? await this.prisma.property.findUnique({ where: { id: d.copyFrom } }) : null;
    if (d.copyFrom && !from) throw new NotFoundException(`Không có cơ sở mẫu ${d.copyFrom}`);
    const copy = new Set(from ? d.copy ?? [] : []);
    const rooms = (d.roomTypes ?? []).map((t) => ({ ...t, numbers: t.rooms ? expandRooms(t.rooms) : [] }));
    const all = rooms.flatMap((t) => t.numbers);
    if (new Set(all).size !== all.length) throw new BadRequestException('Số phòng trùng giữa các hạng phòng');
    if (new Set(rooms.map((t) => t.code)).size !== rooms.length) throw new BadRequestException('Mã hạng phòng trùng');
    const businessDate = d.businessDate ? new Date(`${d.businessDate}T00:00:00Z`) : from?.businessDate ?? new Date(new Date().toISOString().slice(0, 10));

    return this.prisma.$transaction(async (tx) => {
      await tx.property.create({
        data: {
          id: d.id,
          name: d.name.trim(),
          shortName: d.shortName?.trim() || null,
          kind,
          address: d.address?.trim() || null,
          businessDate,
          serviceChargeBp: d.serviceChargeBp ?? from?.serviceChargeBp ?? 500,
          defaultVatBp: d.defaultVatBp ?? from?.defaultVatBp ?? 800,
          timezone: from?.timezone ?? 'Asia/Ho_Chi_Minh',
          status: PropertyStatus.SETUP,
        },
      });
      const copied: Record<string, number> = {};
      if (from && copy.has('SALES') && hasRooms(kind)) Object.assign(copied, await this.copySales(tx, from.id, d.id));
      if (from && copy.has('FNB') && hasOutlets(kind)) Object.assign(copied, await this.copyFnb(tx, from.id, d.id));
      if (from && copy.has('SPA')) Object.assign(copied, await this.copySpa(tx, from.id, d.id));
      if (from && copy.has('HR')) copied.shifts = await this.copyRows(tx, 'shift', from.id, d.id);
      // Danh mục mặc định cho cơ sở lưu trú khi không sao chép (giống dữ liệu nền)
      if (hasRooms(kind) && !copy.has('SALES')) Object.assign(copied, await this.defaultSales(tx, d.id));

      let roomCount = 0;
      for (const t of rooms) {
        const rt = await tx.roomType.create({ data: { propertyId: d.id, code: t.code, name: t.name.trim(), maxAdults: t.maxAdults, baseRate: BigInt(t.baseRate) } });
        if (t.numbers.length) await tx.room.createMany({ data: t.numbers.map((number) => ({ propertyId: d.id, roomTypeId: rt.id, number })) });
        roomCount += t.numbers.length;
      }
      // Kho chính để mua hàng, xuất dùng
      const short = d.id.replace(/^LE_/, '');
      await tx.warehouse.create({ data: { propertyId: d.id, code: `${short}-MAIN`, name: 'Kho chính', usaliDept: kind === 'SPA' ? 'SPA' : 'FB' } });
      if (d.einvoiceSuffix) await tx.eInvoiceSeries.create({ data: { propertyId: d.id, suffix: d.einvoiceSuffix, updatedBy: u.username } });

      const summary = { kind, copyFrom: from?.id ?? null, copied, roomTypes: rooms.length, rooms: roomCount, einvoiceSuffix: d.einvoiceSuffix ?? null };
      await this.audit.log(tx, { actor: u.username, propertyId: d.id, action: 'property.create', entity: 'property', entityId: d.id, after: { name: d.name, status: 'SETUP', ...summary } });
      return { id: d.id, status: 'SETUP' as const, ...summary };
    });
  }

  async setStatus(id: string, d: PropertyStatusDto, u: AuthUser) {
    this.chainAdmin(u);
    const p = await this.prisma.property.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    if (!PROPERTY_TRANSITIONS[p.status as PropertyStatusCode].includes(d.status)) throw new BadRequestException(`Không chuyển được từ trạng thái ${p.status} sang ${d.status}`);
    if (d.status === 'CLOSED') {
      const inHouse = await this.prisma.reservation.count({ where: { propertyId: id, status: 'CHECKED_IN' } });
      if (inHouse) throw new BadRequestException(`Còn ${inHouse} đặt phòng đang ở, trả phòng hết trước khi đóng cơ sở`);
      const future = await this.prisma.reservation.count({ where: { propertyId: id, status: { in: ['CONFIRMED', 'TENTATIVE', 'WAITLIST'] }, checkOut: { gt: p.businessDate } } });
      if (future) throw new BadRequestException(`Còn ${future} đặt phòng sắp tới, huỷ hoặc chuyển cơ sở trước khi đóng`);
    }
    if (d.status === 'ACTIVE' && hasRooms(p.kind) && !(await this.prisma.room.count({ where: { propertyId: id, isActive: true } })))
      throw new BadRequestException('Cơ sở lưu trú chưa có phòng nào: thêm hạng phòng và phòng trước khi kích hoạt');
    // Phase 162: khai trương lần đầu cần mọi hạng mục sẵn sàng bắt buộc đã được quản trị toàn chuỗi ký
    if (d.status === 'ACTIVE' && p.status === 'SETUP') {
      const block = await this.readiness.blockers(id);
      if (block.length) throw new ConflictException({ statusCode: 409, code: 'READINESS_GATE_BLOCKED', message: `Chưa đủ điều kiện khai trương: ${block.join('; ')}` });
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.property.update({
        where: { id },
        data: { status: d.status, openedOn: d.status === 'ACTIVE' && !p.openedOn ? p.businessDate : undefined, closedOn: d.status === 'CLOSED' ? p.businessDate : undefined },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: id, action: `property.status.${d.status.toLowerCase()}`, entity: 'property', entityId: id, before: { status: p.status }, after: { status: d.status, reason: d.reason } });
      return { id, status: d.status };
    });
  }

  private async copyRows(tx: Tx, model: 'marketSegment' | 'bookingSource' | 'specialService' | 'shift' | 'spaService' | 'spaResource', from: string, to: string) {
    const delegate = tx[model] as unknown as { findMany(a: object): Promise<object[]>; createMany(a: object): Promise<{ count: number }> };
    const rows = await delegate.findMany({ where: { propertyId: from } });
    if (!rows.length) return 0;
    return (await delegate.createMany({ data: rows.map((r) => ({ ...plain(r), propertyId: to })) })).count;
  }

  private async copySales(tx: Tx, from: string, to: string) {
    const segments = await this.copyRows(tx, 'marketSegment', from, to);
    const sources = await this.copyRows(tx, 'bookingSource', from, to);
    const services = await this.copyRows(tx, 'specialService', from, to);
    // Mã giá: chép tên, điều kiện, gói kèm; giá theo hạng phòng nhập lại vì hạng phòng khác nhau
    const plans = await tx.ratePlan.findMany({ where: { propertyId: from }, include: { packages: true } });
    for (const p of plans) await tx.ratePlan.create({ data: { ...(plain(p) as Prisma.RatePlanUncheckedCreateInput), propertyId: to, packages: { create: p.packages.map((k) => plain(k, 'ratePlanId') as Prisma.RatePlanPackageCreateWithoutRatePlanInput) } } });
    return { segments, sources, services, ratePlans: plans.length };
  }

  private async copyFnb(tx: Tx, from: string, to: string) {
    const outlets = await tx.fnbOutlet.findMany({ where: { propertyId: from, isActive: true }, include: { items: { where: { isActive: true } }, tables: true } });
    let items = 0;
    for (const o of outlets) {
      await tx.fnbOutlet.create({
        data: {
          ...(plain(o) as Prisma.FnbOutletUncheckedCreateInput),
          propertyId: to,
          items: { create: o.items.map((i) => plain(i, 'outletId') as Prisma.FnbMenuItemCreateWithoutOutletInput) },
          tables: { create: o.tables.map((t) => plain(t, 'outletId') as Prisma.FnbTableCreateWithoutOutletInput) },
        },
      });
      items += o.items.length;
    }
    return { outlets: outlets.length, menuItems: items };
  }

  private async copySpa(tx: Tx, from: string, to: string) {
    return { spaServices: await this.copyRows(tx, 'spaService', from, to), spaResources: await this.copyRows(tx, 'spaResource', from, to) };
  }

  /** Phân khúc và nguồn khách mặc định (như dữ liệu nền) */
  private async defaultSales(tx: Tx, to: string) {
    const segs = ['Retail', 'Corporate', 'Corporate group', 'Contract', 'Tour group', 'Wholesale', 'MICE', 'Complimentary', 'House use'];
    await tx.marketSegment.createMany({ data: segs.map((name, i) => ({ propertyId: to, name, sortOrder: i + 1 })) });
    const src: [string, 'DIRECT' | 'WALK_IN' | 'OTA' | 'AGENT' | 'OTHER', string][] = [
      ['DIRECT', 'DIRECT', 'Retail'], ['Walk-in', 'WALK_IN', 'Retail'], ['Website', 'DIRECT', 'Retail'], ['Booking.com', 'OTA', 'Retail'], ['Agoda', 'OTA', 'Retail'],
      ['Expedia', 'OTA', 'Retail'], ['Traveloka', 'OTA', 'Retail'], ['Trip.com', 'OTA', 'Retail'], ['GROUP', 'OTHER', 'Tour group'], ['TA', 'AGENT', 'Wholesale'], ['CORPORATE', 'AGENT', 'Corporate'],
    ];
    await tx.bookingSource.createMany({ data: src.map(([name, kind, defaultSegment], i) => ({ propertyId: to, name, kind, defaultSegment, sortOrder: i + 1 })) });
    return { segments: segs.length, sources: src.length };
  }
}
