import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { LinenManifestStatus, LinenMoveKind, LinenState, Prisma, Role } from '@lc/db';
import { linenReceiveSplit } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can, hasPerm } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { DispatchDto, LinenItemDto, ReceiveDto } from './dto';
import { chainLinenOrderTx } from './laundry-orders';

/**
 * Phase 25: giao nhận đồ vải hai chiều giữa cơ sở và xưởng giặt.
 * Gửi (DISPATCHED): ghi số lượng từng loại. Nhận về (RECEIVED_VERIFIED): đếm đồ sạch và đồ hỏng từng loại;
 * thiếu = gửi − sạch − hỏng. Có thiếu (hoặc nhận dư) thì phải ghi chú, phiếu được gắn cờ và báo quản lý.
 * Phiếu đã nhận không sửa được.
 */
@Injectable()
export class LaundryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  items() {
    return this.prisma.linenItem.findMany({ orderBy: { code: 'asc' } });
  }

  async saveItem(dto: LinenItemDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      // Phase 130: định mức theo phòng, đơn giá, số lần giặt dự kiến
      const par = { perRoomQty: dto.perRoomQty, parPct: dto.parPct, unitCost: dto.unitCost === undefined ? undefined : dto.unitCost === null || dto.unitCost === '' ? null : BigInt(dto.unitCost), expectedLifeCycles: dto.expectedLifeCycles };
      const i = await tx.linenItem.upsert({ where: { code: dto.code }, create: { code: dto.code, name: dto.name, isActive: dto.isActive ?? true, ...par }, update: { name: dto.name, isActive: dto.isActive, ...par } });
      await this.audit.log(tx, { actor: u.username, action: 'linen.item', entity: 'linen_item', entityId: i.id, after: i });
      return i;
    });
  }

  async list(propertyId: string, status?: string) {
    const where: Prisma.LinenManifestWhereInput = { propertyId };
    if (status === 'open') where.status = LinenManifestStatus.DISPATCHED;
    else if (status === 'shortage') where.hasShortage = true;
    const rows = await this.prisma.linenManifest.findMany({ where, orderBy: { dispatchedAt: 'desc' }, take: 200, include: { lines: { include: { item: { select: { code: true, name: true } } } } } });
    return rows.map((m) => ({ ...m, totals: totals(m.lines) }));
  }

  async dispatch(propertyId: string, dto: DispatchDto, u: AuthUser) {
    const ids = dto.lines.map((l) => l.itemId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Mỗi loại đồ vải chỉ ghi một dòng');
    const found = await this.prisma.linenItem.count({ where: { id: { in: ids }, isActive: true } });
    if (found !== ids.length) throw new BadRequestException('Có loại đồ vải không tồn tại hoặc đã ngừng dùng');
    let counterpart = dto.counterpart.trim();
    if (dto.counterpartPropertyId) {
      if (dto.counterpartPropertyId === propertyId) throw new BadRequestException('Cơ sở giặt phải khác cơ sở gửi');
      const cp = await this.prisma.property.findUnique({ where: { id: dto.counterpartPropertyId }, select: { name: true, status: true } });
      if (!cp || cp.status === 'CLOSED') throw new BadRequestException('Không có cơ sở giặt này');
      counterpart ||= cp.name;
    }
    return this.prisma.serializable(async (tx) => {
      const day = new Date().toISOString().slice(2, 10).replace(/-/g, '');
      const n = await tx.linenManifest.count({ where: { propertyId, manifestNo: { startsWith: `GD${day}-${propertyId.slice(0, 6)}` } } });
      const m = await tx.linenManifest.create({
        data: {
          manifestNo: `GD${day}-${propertyId.slice(0, 6)}-${String(n + 1).padStart(3, '0')}`,
          propertyId, counterpart, counterpartPropertyId: dto.counterpartPropertyId ?? null, dispatchedBy: u.username, note: dto.note?.trim() || null,
          lines: { create: dto.lines.map((l) => ({ itemId: l.itemId, sentQty: l.sentQty })) },
        },
        include: { lines: true },
      });
      // Phase 130: sổ luân chuyển: tại cơ sở → đang chuyển đi giặt
      await tx.linenMovement.createMany({ data: dto.lines.map((l) => ({ propertyId, itemId: l.itemId, kind: LinenMoveKind.DISPATCH, fromState: LinenState.ON_PROPERTY_CLEAN, toState: LinenState.IN_TRANSIT, qty: l.sentQty, manifestId: m.id, createdBy: u.username })) });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'linen.dispatch', entity: 'linen_manifest', entityId: m.id, after: { no: m.manifestNo, counterpart: m.counterpart, counterpartPropertyId: m.counterpartPropertyId, lines: dto.lines } });
      return m;
    });
  }

  async receive(id: string, dto: ReceiveDto, u: AuthUser) {
    return this.prisma.serializable(async (tx) => {
      await tx.$executeRaw`SELECT id FROM linen_manifests WHERE id = ${id}::uuid FOR UPDATE`;
      const m = await tx.linenManifest.findUnique({ where: { id }, include: { lines: true } });
      if (!m) throw new NotFoundException('Không có phiếu giao nhận');
      if (m.status !== LinenManifestStatus.DISPATCHED) throw new ConflictException('Phiếu đã nhận hoặc đã huỷ, không sửa được');
      const got = new Map(dto.lines.map((l) => [l.itemId, l]));
      if (got.size !== dto.lines.length) throw new BadRequestException('Mỗi loại đồ vải chỉ ghi một dòng');
      for (const k of got.keys()) if (!m.lines.some((l) => l.itemId === k)) throw new BadRequestException('Có loại đồ vải không nằm trong phiếu gửi');
      const result = m.lines.map((l) => {
        const r = got.get(l.itemId);
        if (!r) throw new BadRequestException('Phải đếm đủ mọi loại đồ vải đã gửi (ghi 0 nếu không nhận được)');
        const rewash = r.rewashQty ?? 0;
        return { line: l, clean: r.receivedCleanQty, damaged: r.damagedQty, rewash, shortage: linenReceiveSplit(l.sentQty, r.receivedCleanQty, r.damagedQty, rewash).shortage };
      });
      const flagged = result.some((x) => x.shortage !== 0);
      if (flagged && (dto.note ?? '').trim().length < 10) throw new BadRequestException('Số đếm lệch với số gửi: ghi rõ lý do (ít nhất 10 ký tự), ví dụ xưởng giữ lại, giao bù chuyến sau');
      for (const x of result) await tx.linenManifestLine.update({ where: { id: x.line.id }, data: { receivedCleanQty: x.clean, damagedQty: x.damaged, rewashQty: x.rewash, shortageQty: x.shortage } });
      // Phase 130: chưa có xác nhận của xưởng thì ghi xưởng nhận cùng lúc; nhận về sạch rời xưởng, hỏng bị loại (tính cho cơ sở gửi);
      // đồ giặt lại và đồ thiếu vẫn nằm ở xưởng chờ chuyến sau
      const items = await tx.linenItem.findMany({ where: { id: { in: m.lines.map((l) => l.itemId) } }, select: { id: true, unitCost: true } });
      const moves: Prisma.LinenMovementCreateManyInput[] = [];
      for (const x of result) {
        const base = { propertyId: m.propertyId, itemId: x.line.itemId, manifestId: id, createdBy: u.username };
        if (!m.plantReceivedAt) moves.push({ ...base, kind: LinenMoveKind.PLANT_INTAKE, fromState: LinenState.IN_TRANSIT, toState: LinenState.AT_LAUNDRY_PLANT, qty: x.line.sentQty, reason: 'Ghi xưởng nhận khi cơ sở nhận về' });
        if (x.clean > 0) moves.push({ ...base, kind: LinenMoveKind.RETURN_CLEAN, fromState: LinenState.AT_LAUNDRY_PLANT, toState: LinenState.ON_PROPERTY_CLEAN, qty: x.clean });
        if (x.damaged > 0) moves.push({ ...base, kind: LinenMoveKind.DISCARD, fromState: LinenState.AT_LAUNDRY_PLANT, toState: null, qty: x.damaged, unitCost: items.find((i) => i.id === x.line.itemId)?.unitCost ?? null, reason: 'Hỏng khi giặt (đếm lúc nhận về)' });
      }
      if (moves.length) await tx.linenMovement.createMany({ data: moves });
      const done = await tx.linenManifest.update({
        where: { id },
        data: { status: LinenManifestStatus.RECEIVED_VERIFIED, receivedAt: new Date(), receivedBy: u.username, hasShortage: flagged, receiveNote: dto.note?.trim() || null },
        include: { lines: true },
      });
      // Phase 154: phiếu luồng đồ vải nội bộ ở xưởng cơ sở chị em giao xong theo số đếm khi nhận về
      await chainLinenOrderTx(tx, done, u.username, true);
      await this.audit.log(tx, {
        actor: u.username, propertyId: m.propertyId, action: flagged ? 'linen.receive_shortage' : 'linen.receive', entity: 'linen_manifest', entityId: id,
        after: { no: m.manifestNo, lines: result.map((x) => ({ itemId: x.line.itemId, sent: x.line.sentQty, clean: x.clean, damaged: x.damaged, rewash: x.rewash, shortage: x.shortage })), note: dto.note },
      });
      return { ...done, totals: totals(done.lines) };
    });
  }

  /** Phase 130: xưởng giặt xác nhận đã nhận chuyến hàng (đang chuyển → tại xưởng) */
  async plantIntake(id: string, u: AuthUser) {
    return this.prisma.serializable(async (tx) => {
      await tx.$executeRaw`SELECT id FROM linen_manifests WHERE id = ${id}::uuid FOR UPDATE`;
      const m = await tx.linenManifest.findUnique({ where: { id }, include: { lines: true } });
      if (!m) throw new NotFoundException('Không có phiếu giao nhận');
      if (!canHandleLinen(u, [m.propertyId, m.counterpartPropertyId])) throw new ForbiddenException('Cần quyền HK.LINEN ở cơ sở gửi hoặc cơ sở giặt');
      if (m.status !== LinenManifestStatus.DISPATCHED) throw new ConflictException('Phiếu đã nhận về hoặc đã huỷ');
      if (m.plantReceivedAt) throw new ConflictException('Xưởng đã xác nhận nhận chuyến này');
      await tx.linenMovement.createMany({ data: m.lines.map((l) => ({ propertyId: m.propertyId, itemId: l.itemId, kind: LinenMoveKind.PLANT_INTAKE, fromState: LinenState.IN_TRANSIT, toState: LinenState.AT_LAUNDRY_PLANT, qty: l.sentQty, manifestId: id, createdBy: u.username })) });
      const done = await tx.linenManifest.update({ where: { id }, data: { plantReceivedAt: new Date(), plantReceivedBy: u.username } });
      // Phase 154: xưởng nhận chuyến đồ vải nội bộ thành phiếu luồng CHAIN_INTERNAL_LINEN
      await chainLinenOrderTx(tx, m, u.username, false);
      await this.audit.log(tx, { actor: u.username, propertyId: m.propertyId, action: 'linen.plant_intake', entity: 'linen_manifest', entityId: id, after: { no: m.manifestNo } });
      return done;
    });
  }
}

/** Phase 130: quyền ghi giao nhận ở cơ sở gửi hoặc ở xưởng của cơ sở chị em */
export function canHandleLinen(u: AuthUser, propertyIds: (string | null)[]) {
  return propertyIds.some((p) => p && can(u, [Role.HOUSEKEEPING, Role.MANAGER], p) && hasPerm(u, 'HK.LINEN', p));
}

function totals(lines: { sentQty: number; receivedCleanQty: number | null; damagedQty: number | null; shortageQty: number | null }[]) {
  const s = (f: (l: (typeof lines)[number]) => number | null) => lines.reduce((a, l) => a + (f(l) ?? 0), 0);
  return { sent: s((l) => l.sentQty), clean: s((l) => l.receivedCleanQty), damaged: s((l) => l.damagedQty), shortage: s((l) => l.shortageQty) };
}
