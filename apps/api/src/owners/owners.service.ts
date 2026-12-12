import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ReservationStatus } from '@lc/db';
import { fmtDate, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { stayNights } from '../rates/pricing';
import type { AuthUser } from '../auth/auth.types';
import { hasPerm } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import type { OwnerContractDto } from './dto';

const DEAD: ReservationStatus[] = [ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW];
const pct = (v: bigint, bp: number) => (v * BigInt(bp) + 5000n) / 10000n; // làm tròn đồng
type Range = { from: string; to: string };

/**
 * Phase 41: hợp đồng chủ sở hữu (căn hộ / phòng / cả cơ sở), hạn mức tự ở, ngày cấm tự ở, quyết toán chia doanh thu.
 * Quyết toán chỉ có số tổng hợp theo phòng và đêm: không tên khách, không giấy tờ, không liên hệ (dữ liệu cá nhân khách).
 */
@Injectable()
export class OwnersService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async list(propertyId: string) {
    const cs = await this.prisma.ownerContract.findMany({ where: { propertyId }, orderBy: [{ isActive: 'desc' }, { ownerName: 'asc' }] });
    const ids = [...new Set(cs.flatMap((c) => c.roomIds))];
    const rooms = ids.length ? await this.prisma.room.findMany({ where: { id: { in: ids } }, select: { id: true, number: true } }) : [];
    const num = new Map(rooms.map((r) => [r.id, r.number]));
    return cs.map((c) => ({ ...this.view(c), roomNumbers: c.roomIds.map((i) => num.get(i) ?? '?').sort() }));
  }

  private view(c: Prisma.OwnerContractGetPayload<object>) {
    return { ...c, startDate: fromDbDate(c.startDate), endDate: c.endDate ? fromDbDate(c.endDate) : null, turnoverFee: c.turnoverFee.toString() };
  }

  private check(dto: OwnerContractDto) {
    if (dto.endDate && dto.endDate < dto.startDate) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu');
    if (dto.mgmtFeeBp + dto.ffeReserveBp > 10000) throw new BadRequestException('Phí quản lý + quỹ FF&E vượt 100% doanh thu');
    for (const b of dto.blackoutDates ?? []) if (b.to < b.from) throw new BadRequestException(`Khoảng cấm tự ở ${fmtDate(b.from)} – ${fmtDate(b.to)} không hợp lệ`);
  }

  /** Gộp roomIds + roomNumbers thành danh sách mã phòng của cơ sở (ghi đè dto.roomIds) */
  private async assertRooms(propertyId: string, dto: OwnerContractDto) {
    const nums = [...new Set((dto.roomNumbers ?? []).map((n) => n.trim().toUpperCase()).filter(Boolean))];
    if (nums.length) {
      const rs = await this.prisma.room.findMany({ where: { propertyId, number: { in: nums } }, select: { id: true, number: true } });
      const miss = nums.filter((n) => !rs.some((r) => r.number.toUpperCase() === n));
      if (miss.length) throw new BadRequestException(`Không có phòng ${miss.join(', ')} ở cơ sở này`);
      dto.roomIds = [...new Set([...(dto.roomIds ?? []), ...rs.map((r) => r.id)])];
    }
    const roomIds = dto.roomIds ?? [];
    if (!roomIds.length) return;
    const n = await this.prisma.room.count({ where: { id: { in: roomIds }, propertyId } });
    if (n !== new Set(roomIds).size) throw new BadRequestException('Có phòng không thuộc cơ sở này');
  }

  private data(dto: OwnerContractDto) {
    return {
      ownerName: dto.ownerName.trim(), contractNo: dto.contractNo?.trim() || null,
      startDate: toDbDate(dto.startDate as IsoDate), endDate: dto.endDate ? toDbDate(dto.endDate as IsoDate) : null,
      roomIds: [...new Set(dto.roomIds ?? [])], mgmtFeeBp: dto.mgmtFeeBp, ffeReserveBp: dto.ffeReserveBp,
      deductCommission: dto.deductCommission ?? true, deductConsumables: dto.deductConsumables ?? true,
      annualFreeNights: dto.annualFreeNights, blackoutDates: (dto.blackoutDates ?? []) as unknown as Prisma.InputJsonValue,
      turnoverFee: BigInt(dto.turnoverFee ?? '0'), isActive: dto.isActive ?? true, note: dto.note?.trim() || null,
    };
  }

  async create(propertyId: string, dto: OwnerContractDto, u: AuthUser) {
    this.check(dto);
    await this.assertRooms(propertyId, dto);
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.ownerContract.create({ data: { propertyId, ...this.data(dto), createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'owner.contract.create', entity: 'owner_contract', entityId: c.id, after: { ...this.view(c) } });
      return this.view(c);
    });
  }

  async update(id: string, dto: OwnerContractDto, u: AuthUser) {
    const before = await this.prisma.ownerContract.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Không có hợp đồng');
    if (!hasPerm(u, 'GL.OWNER', before.propertyId)) throw new ForbiddenException('Cần quyền GL.OWNER tại cơ sở này');
    this.check(dto);
    await this.assertRooms(before.propertyId, dto);
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.ownerContract.update({ where: { id }, data: this.data(dto) });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'owner.contract.update', entity: 'owner_contract', entityId: id, before: this.view(before), after: this.view(c) });
      return this.view(c);
    });
  }

  /** Số đêm tự ở đã dùng theo năm dương lịch (không tính đặt phòng huỷ / không đến). */
  async usedNights(tx: Tx | PrismaService, contractId: string, year: number, excludeReservationId?: string) {
    const rows = await tx.reservation.findMany({
      where: { ownerContractId: contractId, status: { notIn: DEAD }, id: excludeReservationId ? { not: excludeReservationId } : undefined, checkIn: { lt: toDbDate(`${year + 1}-01-01` as IsoDate) }, checkOut: { gt: toDbDate(`${year}-01-01` as IsoDate) } },
      select: { checkIn: true, checkOut: true, _count: { select: { rooms: true } } },
    });
    let n = 0;
    for (const r of rows) n += stayNights(fromDbDate(r.checkIn), fromDbDate(r.checkOut)).filter((d) => d.startsWith(String(year))).length * Math.max(1, r._count.rooms);
    return n;
  }

  /**
   * Kiểm tra một lần chủ tự ở: hợp đồng còn hiệu lực, đúng phòng của chủ, không rơi vào ngày cấm, không vượt hạn mức đêm miễn phí trong năm.
   * Gọi trong transaction tạo / đổi ngày đặt phòng.
   */
  async assertOwnerStayTx(tx: Tx, a: { contractId: string; propertyId: string; roomIds: string[]; checkIn: IsoDate; checkOut: IsoDate; excludeReservationId?: string }) {
    const c = await tx.ownerContract.findUnique({ where: { id: a.contractId } });
    if (!c || c.propertyId !== a.propertyId) throw new BadRequestException('Hợp đồng chủ sở hữu không thuộc cơ sở này');
    if (!c.isActive) throw new ConflictException('Hợp đồng chủ sở hữu đã ngừng');
    const start = fromDbDate(c.startDate);
    const end = c.endDate ? fromDbDate(c.endDate) : null;
    if (a.checkIn < start || (end && a.checkOut > end)) throw new ConflictException(`Ngày ở nằm ngoài thời hạn hợp đồng (${fmtDate(start)}${end ? ` – ${fmtDate(end)}` : ''})`);
    if (c.roomIds.length) {
      const outside = a.roomIds.filter((r) => !c.roomIds.includes(r));
      if (outside.length) throw new ConflictException('Chủ sở hữu chỉ tự ở phòng thuộc hợp đồng của mình');
    }
    const nights = stayNights(a.checkIn, a.checkOut);
    for (const b of (c.blackoutDates as Range[] | null) ?? []) {
      const hit = nights.find((d) => d >= b.from && d <= b.to);
      if (hit) throw new ConflictException(`Đêm ${fmtDate(hit)} nằm trong thời gian cấm tự ở ${fmtDate(b.from)} – ${fmtDate(b.to)} (mùa cao điểm)`);
    }
    const rooms = Math.max(1, a.roomIds.length);
    for (const year of [...new Set(nights.map((d) => Number(d.slice(0, 4))))]) {
      const want = nights.filter((d) => d.startsWith(String(year))).length * rooms;
      const used = await this.usedNights(tx, c.id, year, a.excludeReservationId);
      if (used + want > c.annualFreeNights) throw new ConflictException(`Vượt hạn mức tự ở năm ${year}: đã dùng ${used}/${c.annualFreeNights} đêm, lần này ${want} đêm`);
    }
    return c;
  }

  /**
   * Quyết toán tháng cho chủ sở hữu: doanh thu phòng thuần (trước phí phục vụ, VAT) của phòng thuộc hợp đồng
   * − hoa hồng đại lý/OTA − vật tư buồng phòng phân bổ − phí quản lý − quỹ FF&E − phí dọn phòng khi chủ tự ở.
   */
  async settlement(id: string, month: string, u: AuthUser) {
    const c = await this.prisma.ownerContract.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không có hợp đồng');
    if (!hasPerm(u, 'GL.OWNER', c.propertyId)) throw new ForbiddenException('Cần quyền GL.OWNER tại cơ sở này');
    const out = await this.compute(id, month);
    await this.audit.log(this.prisma as unknown as Tx, { actor: u.username, propertyId: c.propertyId, action: 'owner.settlement.view', entity: 'owner_contract', entityId: c.id, after: { month } });
    return out;
  }

  /** Tính quyết toán (không kiểm quyền, không ghi nhật ký): dùng cho API có kiểm quyền và báo cáo tổng hợp */
  async compute(id: string, month: string) {
    const c = await this.prisma.ownerContract.findUniqueOrThrow({ where: { id } });
    const from = `${month}-01` as IsoDate;
    const [y, m] = month.split('-').map(Number);
    const to = (m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`) as IsoDate;
    const roomFilter = c.roomIds.length ? Prisma.sql`and rr.room_id = any(${c.roomIds}::uuid[])` : Prisma.empty;
    const roomFilterN = c.roomIds.length ? Prisma.sql`and rn.room_id = any(${c.roomIds}::uuid[])` : Prisma.empty;

    // Doanh thu phòng (dòng ROOM do Night Audit ghi, khoá ROOM:<reservation_room_id>:<ngày>; dòng đảo theo dòng gốc)
    const rev = await this.prisma.$queryRaw<{ reservation_id: string; net: bigint }[]>`
      select rr.reservation_id, sum(fl.net)::bigint as net
      from folio_lines fl
      left join folio_lines o on o.id = fl.reversal_of_id
      join reservation_rooms rr on rr.id::text = split_part(coalesce(fl.source_key, o.source_key), ':', 2)
      where fl.property_id = ${c.propertyId} and fl.department = 'ROOM'
        and coalesce(fl.source_key, o.source_key) like 'ROOM:%'
        and fl.business_date >= ${toDbDate(from)} and fl.business_date < ${toDbDate(to)} ${roomFilter}
      group by rr.reservation_id`;
    const gross = rev.reduce((a, r) => a + BigInt(r.net), 0n);

    let commission = 0n;
    if (c.deductCommission && rev.length) {
      const cs = await this.prisma.commission.findMany({ where: { reservationId: { in: rev.map((r) => r.reservation_id) }, status: { not: 'VOID' } }, select: { reservationId: true, bp: true } });
      const bp = new Map(cs.map((x) => [x.reservationId, x.bp]));
      for (const r of rev) commission += pct(BigInt(r.net), bp.get(r.reservation_id) ?? 0);
    }

    // Đêm phòng có khách (bán) của phòng thuộc hợp đồng và của cả cơ sở, đêm chủ tự ở
    const nights = await this.prisma.$queryRaw<{ scope: string; n: bigint }[]>`
      select 'contract' as scope, count(*)::bigint as n from room_nights rn
        join reservation_rooms rr on rr.id = rn.reservation_room_id join reservations r on r.id = rr.reservation_id
        where rn.night >= ${toDbDate(from)} and rn.night < ${toDbDate(to)} and r.property_id = ${c.propertyId} and r.house_use = false ${roomFilterN}
      union all
      select 'property', count(*)::bigint from room_nights rn
        join reservation_rooms rr on rr.id = rn.reservation_room_id join reservations r on r.id = rr.reservation_id
        where rn.night >= ${toDbDate(from)} and rn.night < ${toDbDate(to)} and r.property_id = ${c.propertyId} and r.house_use = false
      union all
      select 'owner', count(*)::bigint from room_nights rn
        join reservation_rooms rr on rr.id = rn.reservation_room_id join reservations r on r.id = rr.reservation_id
        where rn.night >= ${toDbDate(from)} and rn.night < ${toDbDate(to)} and r.owner_contract_id = ${c.id}::uuid`;
    const N = (s: string) => Number(nights.find((x) => x.scope === s)?.n ?? 0);
    const soldNights = N('contract');
    const propertyNights = N('property');

    let consumables = 0n;
    let consumablesPool = 0n;
    if (c.deductConsumables) {
      const [row] = await this.prisma.$queryRaw<{ amt: bigint | null }[]>`
        select sum(l.amount)::bigint as amt from stock_doc_lines l join stock_docs d on d.id = l.doc_id
        where d.property_id = ${c.propertyId} and d.type = 'ISSUE' and d.status = 'POSTED' and d.usali_dept = 'ROOMS'
          and d.doc_date >= ${toDbDate(from)} and d.doc_date < ${toDbDate(to)}`;
      consumablesPool = BigInt(row?.amt ?? 0);
      consumables = propertyNights ? (consumablesPool * BigInt(soldNights) + BigInt(propertyNights) / 2n) / BigInt(propertyNights) : 0n;
    }

    const ownerStays = await this.prisma.reservation.count({ where: { ownerContractId: c.id, status: { notIn: DEAD }, checkOut: { gte: toDbDate(from), lt: toDbDate(to) } } });
    const turnover = c.turnoverFee * BigInt(ownerStays);
    const mgmtFee = pct(gross, c.mgmtFeeBp);
    const ffe = pct(gross, c.ffeReserveBp);
    const net = gross - commission - consumables - mgmtFee - ffe - turnover;
    const used = await this.usedNights(this.prisma, c.id, y);

    return {
      contract: { id: c.id, ownerName: c.ownerName, contractNo: c.contractNo, propertyId: c.propertyId, rooms: c.roomIds.length || 'ALL', mgmtFeeBp: c.mgmtFeeBp, ffeReserveBp: c.ffeReserveBp },
      month, from, to,
      stats: { soldNights, propertyNights, ownerNights: N('owner'), ownerStays, freeNightsUsedThisYear: used, annualFreeNights: c.annualFreeNights },
      lines: [
        { key: 'gross', label: 'Doanh thu phòng thuần (trước phí phục vụ, VAT)', amount: gross.toString() },
        { key: 'commission', label: 'Hoa hồng đại lý / OTA', amount: (-commission).toString() },
        { key: 'consumables', label: `Vật tư buồng phòng phân bổ (${soldNights}/${propertyNights} đêm phòng)`, amount: (-consumables).toString() },
        { key: 'mgmtFee', label: `Phí quản lý ${c.mgmtFeeBp / 100}%`, amount: (-mgmtFee).toString() },
        { key: 'ffe', label: `Quỹ thay thế FF&E ${c.ffeReserveBp / 100}%`, amount: (-ffe).toString() },
        { key: 'turnover', label: `Phí dọn phòng khi chủ tự ở (${ownerStays} lần)`, amount: (-turnover).toString() },
      ],
      ownerNet: net.toString(),
      consumablesPool: consumablesPool.toString(),
      note: 'Bảng quyết toán cho chủ sở hữu: chỉ số tổng hợp theo đêm phòng, không có thông tin cá nhân của khách lưu trú.',
    };
  }
}
