import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { AUDITOR_LOG_ENTITIES, can, isAuditor } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { defaultVatBpOn } from '../common/vat-default';
import { isUniqueViolation, PrismaService } from '../prisma/prisma.service';
import type { AuditQuery, CreateRoomDto, CreateRoomTypeDto, UpdatePropertyDto, UpdateRoomDto, UpdateRoomTypeDto } from './dto';

const PAGE = 50;

/**
 * Cấu hình phòng (Opera Configuration > Rooms): hạng phòng, phòng; mọi thay đổi ghi nhật ký.
 * Không xoá: ngừng dùng phòng (isActive) để giữ lịch sử đặt phòng và chứng từ.
 */
@Injectable()
export class ConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async rooms(propertyId: string) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { id: true, name: true, businessDate: true } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    const types = await this.prisma.roomType.findMany({
      where: { propertyId },
      orderBy: { code: 'asc' },
      include: { rooms: { orderBy: { number: 'asc' }, select: { id: true, number: true, kind: true, isActive: true, hkStatus: true } } },
    });
    return {
      property: { id: prop.id, name: prop.name },
      roomTypes: types.map((t) => ({ id: t.id, code: t.code, name: t.name, maxAdults: t.maxAdults, maxChildren: t.maxChildren, isSellable: t.isSellable, isActive: t.isActive, archivedAt: t.archivedAt, baseRate: String(t.baseRate), extraBedRate: String(t.extraBedRate), minRate: t.minRate?.toString() ?? null, rooms: t.rooms })),
    };
  }

  async createRoomType(propertyId: string, d: CreateRoomTypeDto, u: AuthUser) {
    if (!(await this.prisma.property.findUnique({ where: { id: propertyId }, select: { id: true } }))) throw new NotFoundException('Không có cơ sở');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const t = await tx.roomType.create({ data: { propertyId, code: d.code, name: d.name.trim(), maxAdults: d.maxAdults, maxChildren: d.maxChildren ?? null, baseRate: BigInt(d.baseRate), extraBedRate: BigInt(d.extraBedRate ?? '0'), isSellable: d.isSellable ?? true } });
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'config.room_type.create', entity: 'room_type', entityId: t.id, after: { code: t.code, name: t.name, maxAdults: t.maxAdults, maxChildren: t.maxChildren, baseRate: d.baseRate, extraBedRate: d.extraBedRate ?? '0', isSellable: t.isSellable } });
        return { id: t.id, code: t.code };
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException(`Mã hạng phòng ${d.code} đã có ở cơ sở này`);
      throw e;
    }
  }

  /** Danh mục cơ sở (Opera Property / Smile Hotel Information) */
  async properties() {
    const rows = await this.prisma.property.findMany({ orderBy: { id: 'asc' }, select: { id: true, name: true, shortName: true, kind: true, status: true, openedOn: true, closedOn: true, address: true, timezone: true, businessDate: true, serviceChargeBp: true, defaultVatBp: true } });
    // Thuế suất thật sự áp cho ngày kinh doanh hiện tại: cơ sở để 8% tự về 10% khi hết hạn giảm thuế
    return rows.map((p) => ({ ...p, effectiveVatBp: defaultVatBpOn(p.defaultVatBp, p.businessDate) }));
  }

  async updateProperty(id: string, d: UpdatePropertyDto, u: AuthUser) {
    const p = await this.prisma.property.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    const data: Prisma.PropertyUpdateInput = {};
    if (d.name !== undefined) data.name = d.name.trim();
    if (d.address !== undefined) data.address = d.address.trim() || null;
    if (d.serviceChargeBp !== undefined) data.serviceChargeBp = d.serviceChargeBp;
    if (d.defaultVatBp !== undefined) data.defaultVatBp = d.defaultVatBp;
    if (!Object.keys(data).length) throw new BadRequestException('Không có gì để sửa');
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.property.update({ where: { id }, data });
      await this.audit.log(tx, {
        actor: u.username,
        propertyId: id,
        action: 'config.property.update',
        entity: 'property',
        entityId: id,
        before: { name: p.name, address: p.address, serviceChargeBp: p.serviceChargeBp, defaultVatBp: p.defaultVatBp },
        after: { name: n.name, address: n.address, serviceChargeBp: n.serviceChargeBp, defaultVatBp: n.defaultVatBp },
      });
      return { id, name: n.name };
    });
  }

  async updateRoomType(id: string, d: UpdateRoomTypeDto, u: AuthUser) {
    const t = await this.prisma.roomType.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không có hạng phòng');
    const data: Prisma.RoomTypeUpdateInput = {};
    if (d.name !== undefined) data.name = d.name.trim();
    if (d.maxAdults !== undefined) data.maxAdults = d.maxAdults;
    if (d.maxChildren !== undefined) data.maxChildren = d.maxChildren;
    if (d.baseRate !== undefined) data.baseRate = BigInt(d.baseRate);
    if (d.extraBedRate !== undefined) data.extraBedRate = BigInt(d.extraBedRate);
    if (d.minRate !== undefined) data.minRate = d.minRate === '' ? null : BigInt(d.minRate);
    if (d.isSellable !== undefined && d.isSellable !== t.isSellable) data.isSellable = d.isSellable;
    // Phase 35: lưu trữ thay vì xoá; mở lại thì bỏ dấu lưu trữ
    if (d.isActive !== undefined && d.isActive !== t.isActive) {
      data.isActive = d.isActive;
      data.archivedAt = d.isActive ? null : new Date();
    }
    if (!Object.keys(data).length) throw new BadRequestException('Không có gì để sửa');
    return this.prisma.$transaction(async (tx) => {
      if (data.isActive === false) {
        // Lưu trữ hạng phòng: không còn phòng đang dùng, không còn đặt phòng chờ xếp / bán vượt theo hạng, hợp đồng, khối sự kiện
        const p = await tx.property.findUniqueOrThrow({ where: { id: t.propertyId }, select: { businessDate: true } });
        const rooms = await tx.room.count({ where: { roomTypeId: id, isActive: true } });
        if (rooms) throw new ConflictException(`Còn ${rooms} phòng đang dùng thuộc hạng ${t.code}: chuyển hạng hoặc ngừng dùng các phòng đó trước`);
        const waiting = await tx.reservation.findMany({ where: { waitlistRoomTypeId: id, status: { notIn: ['CANCELLED', 'NO_SHOW', 'CHECKED_OUT'] } }, select: { code: true }, take: 5 });
        if (waiting.length) throw new ConflictException(`Còn đặt phòng chờ xếp theo hạng ${t.code} (${waiting.map((r) => r.code).join(', ')}): xếp phòng hoặc huỷ trước`);
        if (await tx.contractRate.count({ where: { roomTypeId: id, contract: { isActive: true } } })) throw new ConflictException('Hạng phòng đang có giá trong hợp đồng đại lý. Bỏ giá hợp đồng trước.');
        if (await tx.eventRoomBlock.count({ where: { roomTypeId: id, night: { gte: p.businessDate }, rooms: { gt: 0 } } })) throw new ConflictException('Hạng phòng đang giữ khối cho sự kiện. Bỏ khối phòng trước.');
      }
      if (data.isSellable === false) {
        // Chuyển sang Nội bộ: không còn đêm phòng bán (khác Nội bộ / Khách mời) từ ngày kinh doanh, không còn trong hợp đồng / khối sự kiện
        const p = await tx.property.findUniqueOrThrow({ where: { id: t.propertyId }, select: { businessDate: true } });
        const sold = await tx.reservation.findMany({
          where: { houseUse: false, status: { notIn: ['CANCELLED', 'NO_SHOW', 'CHECKED_OUT'] }, rooms: { some: { room: { roomTypeId: id }, nights: { some: { night: { gte: p.businessDate } } } } } },
          select: { code: true }, take: 5,
        });
        if (sold.length) throw new ConflictException(`Còn đặt phòng bán ở loại này (${sold.map((r) => r.code).join(', ')}). Chuyển phòng hoặc đổi sang Nội bộ / Khách mời trước.`);
        if (await tx.contractRate.count({ where: { roomTypeId: id, contract: { isActive: true } } })) throw new ConflictException('Loại phòng đang có giá trong hợp đồng đại lý. Bỏ giá hợp đồng trước.');
        if (await tx.eventRoomBlock.count({ where: { roomTypeId: id, night: { gte: p.businessDate }, rooms: { gt: 0 } } })) throw new ConflictException('Loại phòng đang giữ khối cho sự kiện. Bỏ khối phòng trước.');
      }
      const n = await tx.roomType.update({ where: { id }, data });
      await this.audit.log(tx, {
        actor: u.username,
        propertyId: t.propertyId,
        action: 'config.room_type.update',
        entity: 'room_type',
        entityId: id,
        before: { name: t.name, maxAdults: t.maxAdults, maxChildren: t.maxChildren, baseRate: String(t.baseRate), extraBedRate: String(t.extraBedRate), minRate: t.minRate?.toString() ?? null, isSellable: t.isSellable, isActive: t.isActive },
        after: { name: n.name, maxAdults: n.maxAdults, maxChildren: n.maxChildren, baseRate: String(n.baseRate), extraBedRate: String(n.extraBedRate), minRate: n.minRate?.toString() ?? null, isSellable: n.isSellable, isActive: n.isActive },
      });
      return { id, code: n.code };
    });
  }

  async createRoom(propertyId: string, d: CreateRoomDto, u: AuthUser) {
    const t = await this.prisma.roomType.findUnique({ where: { id: d.roomTypeId }, select: { propertyId: true, code: true, isActive: true } });
    if (!t || t.propertyId !== propertyId) throw new BadRequestException('Hạng phòng không thuộc cơ sở này');
    if (!t.isActive) throw new BadRequestException(`Hạng ${t.code} đã lưu trữ: mở lại hạng trước khi thêm phòng`);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const r = await tx.room.create({ data: { propertyId, number: d.number.toUpperCase(), roomTypeId: d.roomTypeId } });
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'config.room.create', entity: 'room', entityId: r.id, after: { number: r.number, roomType: t.code } });
        return { id: r.id, number: r.number };
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException(`Phòng ${d.number} đã có ở cơ sở này`);
      throw e;
    }
  }

  /**
   * Đổi hạng hoặc ngừng dùng phòng. Phòng còn đêm đặt / khoá từ ngày kinh doanh trở đi thì phải chuyển khách trước,
   * vì tồn phòng theo hạng và giá của các đặt phòng đó sẽ sai.
   */
  async updateRoom(id: string, d: UpdateRoomDto, u: AuthUser) {
    const r = await this.prisma.room.findUnique({ where: { id }, include: { roomType: { select: { code: true } }, property: { select: { businessDate: true } } } });
    if (!r) throw new NotFoundException('Không có phòng');
    const changeType = d.roomTypeId !== undefined && d.roomTypeId !== r.roomTypeId;
    const deactivate = d.isActive === false && r.isActive;
    if (!changeType && d.isActive === undefined) throw new BadRequestException('Không có gì để sửa');
    let newType: { code: string } | null = null;
    if (changeType) {
      const t = await this.prisma.roomType.findUnique({ where: { id: d.roomTypeId! }, select: { propertyId: true, code: true, isActive: true } });
      if (!t || t.propertyId !== r.propertyId) throw new BadRequestException('Hạng phòng không thuộc cơ sở này');
      if (!t.isActive) throw new BadRequestException(`Hạng ${t.code} đã lưu trữ: mở lại hạng trước khi chuyển phòng sang`);
      newType = t;
    }
    if (changeType || deactivate) {
      const busy = await this.prisma.roomNight.findFirst({ where: { roomId: id, night: { gte: r.property.businessDate } }, orderBy: { night: 'asc' }, select: { night: true } });
      if (busy) throw new ConflictException(`Phòng ${r.number} còn đặt phòng hoặc khoá từ đêm ${busy.night.toISOString().slice(0, 10)}: chuyển khách hoặc trả phòng hỏng trước`);
    }
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.room.update({ where: { id }, data: { ...(changeType ? { roomTypeId: d.roomTypeId } : {}), ...(d.isActive !== undefined ? { isActive: d.isActive } : {}) } });
      await this.audit.log(tx, {
        actor: u.username,
        propertyId: r.propertyId,
        action: 'config.room.update',
        entity: 'room',
        entityId: id,
        before: { roomType: r.roomType.code, isActive: r.isActive },
        after: { roomType: newType?.code ?? r.roomType.code, isActive: n.isActive },
      });
      return { id, number: n.number, isActive: n.isActive };
    });
  }

  /**
   * Nhật ký hệ thống (Opera Changes Log): ai làm gì, khi nào, trên đối tượng nào.
   * Quản lý một cơ sở chỉ xem nhật ký cơ sở của mình; dòng nhạy cảm (lương, giấy tờ) chỉ quản trị xem được nội dung.
   */
  async auditLogs(q: AuditQuery, u: AuthUser) {
    const admin = can(u, [], null) && u.roles.some((r) => r.role === Role.ADMIN);
    // Kiểm toán độc lập: toàn chuỗi nhưng chỉ nhật ký nghiệp vụ tài chính (không hồ sơ khách, nhân sự, lương)
    const auditorOnly = !admin && isAuditor(u) && !u.roles.some((r) => r.role === Role.MANAGER);
    const chain = admin || auditorOnly || u.roles.some((r) => r.propertyId === null && r.role === Role.MANAGER);
    const own = [...new Set(u.roles.filter((r) => r.role === Role.MANAGER && r.propertyId).map((r) => r.propertyId as string))];
    if (q.propertyId && !chain && !own.includes(q.propertyId)) throw new ForbiddenException('Không xem được nhật ký cơ sở này');
    const where: Prisma.AuditLogWhereInput = {
      ...(auditorOnly ? { entity: { in: q.entity ? AUDITOR_LOG_ENTITIES.filter((e) => e === q.entity) : AUDITOR_LOG_ENTITIES } } : {}),
      ...(q.propertyId ? { propertyId: q.propertyId } : chain ? {} : { propertyId: { in: own } }),
      ...(q.actor ? { actor: { contains: q.actor, mode: 'insensitive' } } : {}),
      ...(q.entity && !auditorOnly ? { entity: q.entity } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(q.action ? { action: { contains: q.action, mode: 'insensitive' } } : {}),
      ...(q.sensitiveOnly ? { sensitive: true } : {}),
      ...(q.from || q.to
        ? { at: { ...(q.from ? { gte: new Date(`${q.from}T00:00:00+07:00`) } : {}), ...(q.to ? { lt: new Date(new Date(`${q.to}T00:00:00+07:00`).getTime() + 864e5) } : {}) } }
        : {}),
    };
    const page = q.page ?? 1;
    const size = q.size ?? PAGE;
    const [total, rows, entities] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({ where, orderBy: { at: 'desc' }, take: size, skip: (page - 1) * size }),
      this.prisma.auditLog.groupBy({ by: ['entity'], where: auditorOnly ? { entity: { in: AUDITOR_LOG_ENTITIES } } : chain ? {} : { propertyId: { in: own } }, orderBy: { entity: 'asc' } }),
    ]);
    return {
      total,
      page,
      size,
      entities: entities.map((e) => e.entity),
      rows: rows.map((r) => ({
        id: String(r.id),
        at: r.at.toISOString(),
        actor: r.actor,
        propertyId: r.propertyId,
        action: r.action,
        entity: r.entity,
        entityId: r.entityId,
        sensitive: r.sensitive,
        before: r.sensitive && !admin ? null : r.before,
        after: r.sensitive && !admin ? null : r.after,
      })),
    };
  }
}
