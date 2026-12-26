import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AllotmentKind, CommissionStatus, ContractRateType, FolioStatus, ReservationStatus, Role } from '@lc/db';
import { addDays, contractNightly, fmtDate, fromDbDate, isoWeekday, nightsBetween, toDbDate, hasRooms, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { FctService } from '../fct/fct.service';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryService } from '../reservations/inventory.service';
import { ReservationsService } from '../reservations/reservations.service';
import { allotmentCells, freeRooms, protectedRooms } from '../room-holds/allotment';
import { LedgerService } from '../accounting/ledger.service';
import { AgentBookingDto, CreateAgentDto, CreateContractDto, SetAllotmentDto, SetContractSeasonsDto, UpdateAgentDto, UpdateContractDto } from './dto';
import { econtractGuardOn, salesContractAwaitingEcontract, salesContractSigned } from '../common/econtract-guard';

const SHORT: Record<string, string> = { LE_BOUTIQUE: 'BTQ', LE_GARDEN: 'GDN', LE_LODGE: 'LDG', LE_JARDIN: 'JRD' };
const pct2bp = (p?: number) => Math.round((p ?? 0) * 100);

/**
 * LC-SALES B2B: đối tác (TA/TO/OTA/doanh nghiệp), hợp đồng giá theo cơ sở, allotment theo đêm có hạn nhả,
 * đặt phòng theo hợp đồng và hoa hồng trên các đặt phòng đã trả phòng, đã quyết toán.
 */
@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly inventory: InventoryService,
    private readonly reservations: ReservationsService,
    private readonly ledger: LedgerService,
    private readonly fct: FctService,
  ) {}

  // ------------------------------------------------------------ đối tác

  agents() {
    return this.prisma.salesAgent.findMany({ include: { _count: { select: { contracts: true, reservations: true } } }, orderBy: [{ isActive: 'desc' }, { code: 'asc' }] });
  }

  async createAgent(dto: CreateAgentDto, u: AuthUser) {
    if (await this.prisma.salesAgent.findUnique({ where: { code: dto.code } })) throw new ConflictException('Mã đối tác đã có');
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.salesAgent.create({ data: dto });
      await this.audit.log(tx, { actor: u.username, action: 'sales.agent.create', entity: 'sales_agent', entityId: a.id, after: { code: a.code, kind: a.kind } });
      return a;
    });
  }

  async updateAgent(id: string, dto: UpdateAgentDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.salesAgent.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Không có đối tác');
      const a = await tx.salesAgent.update({ where: { id }, data: dto });
      await this.audit.log(tx, { actor: u.username, action: 'sales.agent.update', entity: 'sales_agent', entityId: id, before: { isActive: before.isActive, paymentTermDays: before.paymentTermDays }, after: dto });
      return a;
    });
  }

  // ------------------------------------------------------------ hợp đồng

  contracts(propertyId: string) {
    return this.prisma.salesContract.findMany({
      where: { propertyId },
      include: { agent: { select: { id: true, code: true, name: true, kind: true } }, rates: { include: { roomType: { select: { code: true, name: true, baseRate: true } } } }, _count: { select: { reservations: true } } },
      orderBy: [{ isActive: 'desc' }, { validFrom: 'desc' }],
    });
  }

  async contract(id: string) {
    const c = await this.prisma.salesContract.findUnique({ where: { id }, include: { agent: true, rates: { include: { roomType: { select: { id: true, code: true, name: true, baseRate: true } } } } } });
    if (!c) throw new NotFoundException('Không có hợp đồng');
    return c;
  }

  async createContract(propertyId: string, dto: CreateContractDto, u: AuthUser) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    if (!hasRooms(prop.kind)) throw new BadRequestException('Cơ sở này không có phòng lưu trú');
    const agent = await this.prisma.salesAgent.findUnique({ where: { id: dto.agentId } });
    if (!agent?.isActive) throw new BadRequestException('Đối tác không tồn tại hoặc đã ngừng');
    if (dto.validFrom > dto.validTo) throw new BadRequestException('Ngày bắt đầu sau ngày kết thúc');
    const bp = pct2bp(dto.commissionPct);
    if (dto.rateType === ContractRateType.NET && bp > 0) throw new BadRequestException('Hợp đồng giá net không có hoa hồng');
    const kind = dto.allotmentKind ?? AllotmentKind.SOFT;
    if (kind === AllotmentKind.COMMIT && dto.commitPct === undefined) throw new BadRequestException('Hợp đồng cam kết: nhập tỷ lệ quỹ phòng đối tác bảo đảm dùng (%)');
    if (kind !== AllotmentKind.COMMIT && dto.commitPct !== undefined) throw new BadRequestException('Tỷ lệ cam kết chỉ dùng cho hợp đồng cam kết');
    await this.checkRates(propertyId, dto.rates);
    const code = dto.code ?? `${agent.code}-${SHORT[propertyId] ?? propertyId}-${dto.validFrom.slice(0, 4)}`;
    if (await this.prisma.salesContract.findUnique({ where: { code } })) throw new ConflictException(`Mã hợp đồng ${code} đã có`);
    // Phase 155: bật kiểm soát hợp đồng điện tử thì hợp đồng giá mới chờ hợp đồng điện tử ký đủ mới có hiệu lực
    const guard = econtractGuardOn();
    const id = await this.prisma.$transaction(async (tx) => {
      const c = await tx.salesContract.create({
        data: {
          code,
          isActive: !guard,
          econtractRequiredAt: guard ? new Date() : null,
          agentId: agent.id,
          propertyId,
          rateType: dto.rateType,
          allotmentKind: kind,
          commitBp: dto.commitPct === undefined ? null : pct2bp(dto.commitPct),
          commitBasis: dto.commitBasis ?? 'MONTH',
          penaltyBp: dto.penaltyPct === undefined ? 10000 : pct2bp(dto.penaltyPct),
          commissionBp: bp,
          validFrom: toDbDate(dto.validFrom),
          validTo: toDbDate(dto.validTo),
          cutoffDays: dto.cutoffDays ?? 7,
          note: dto.note,
          createdBy: u.username,
          rates: { create: dto.rates.map((r) => ({ roomTypeId: r.roomTypeId, rate: BigInt(r.rate) })) },
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'sales.contract.create', entity: 'sales_contract', entityId: c.id, after: { code, agent: agent.code, rateType: dto.rateType, allotmentKind: kind, commitPct: dto.commitPct, commitBasis: dto.commitBasis, penaltyPct: dto.penaltyPct, commissionBp: bp, rates: dto.rates, awaitingEcontract: guard } });
      return c.id;
    });
    return this.contract(id);
  }

  async updateContract(id: string, dto: UpdateContractDto, u: AuthUser) {
    const c = await this.contract(id);
    const bp = dto.commissionPct === undefined ? undefined : pct2bp(dto.commissionPct);
    if (bp && c.rateType === ContractRateType.NET) throw new BadRequestException('Hợp đồng giá net không có hoa hồng');
    if (dto.validTo && dto.validTo < fromDbDate(c.validFrom)) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu');
    if (dto.rates) await this.checkRates(c.propertyId, dto.rates);
    const bound = c.allotmentKind !== AllotmentKind.SOFT; // mua đứt / cam kết: đối tác đã nhận trả tiền phòng không dùng
    if (dto.commitPct !== undefined && c.allotmentKind !== AllotmentKind.COMMIT) throw new BadRequestException('Tỷ lệ cam kết chỉ dùng cho hợp đồng cam kết');
    const commitBp = dto.commitPct === undefined ? undefined : pct2bp(dto.commitPct);
    const penaltyBp = dto.penaltyPct === undefined ? undefined : pct2bp(dto.penaltyPct);
    const termsChanged = (commitBp !== undefined && commitBp !== c.commitBp) || (penaltyBp !== undefined && penaltyBp !== c.penaltyBp) || (dto.commitBasis !== undefined && dto.commitBasis !== c.commitBasis);
    if (termsChanged && (await this.prisma.allotmentSettlement.count({ where: { contractId: id, voidedAt: null } }))) throw new ConflictException({ statusCode: 409, code: 'ALLOTMENT_TERMS_LOCKED', message: 'Đã chốt quỹ phòng ít nhất một kỳ: điều khoản cam kết bị khoá, lập hợp đồng mới cho điều khoản mới' });
    const stopping = dto.isActive === false && c.isActive;
    if (bound && (stopping || termsChanged || (dto.validTo && dto.validTo < fromDbDate(c.validTo)))) this.requireManager(c, u, dto.reason, 'ngừng, rút ngắn hạn hoặc đổi điều khoản');
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: c.propertyId }, select: { businessDate: true } });
    // Phase 155: bật lại / kích hoạt hợp đồng giá cần hợp đồng điện tử đã ký đủ, còn hạn
    if (dto.isActive === true && !c.isActive && econtractGuardOn() && !(await salesContractSigned(this.prisma, id))) {
      throw new ConflictException({ statusCode: 409, code: 'ECONTRACT_NOT_SIGNED', message: `Hợp đồng giá ${c.code} chưa có hợp đồng điện tử ký đủ, còn hạn: lập hợp đồng điện tử, gửi đối tác ký số và ký số phía công ty; ký đủ thì hợp đồng giá tự có hiệu lực` });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.salesContract.update({ where: { id }, data: { isActive: dto.isActive, endedOn: stopping ? prop.businessDate : dto.isActive ? null : undefined, commitBp, commitBasis: dto.commitBasis, penaltyBp, validTo: dto.validTo ? toDbDate(dto.validTo) : undefined, cutoffDays: dto.cutoffDays, commissionBp: bp, note: dto.note } });
      for (const r of dto.rates ?? []) await tx.contractRate.upsert({ where: { contractId_roomTypeId: { contractId: id, roomTypeId: r.roomTypeId } }, create: { contractId: id, roomTypeId: r.roomTypeId, rate: BigInt(r.rate) }, update: { rate: BigInt(r.rate) } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'sales.contract.update', entity: 'sales_contract', entityId: id, before: { isActive: c.isActive, validTo: fromDbDate(c.validTo), cutoffDays: c.cutoffDays, commissionBp: c.commissionBp, commitBp: c.commitBp, commitBasis: c.commitBasis, penaltyBp: c.penaltyBp }, after: dto });
    });
    return this.contract(id);
  }

  /** Hợp đồng mua đứt / cam kết: bớt nghĩa vụ của đối tác chỉ quản lý làm được, kèm lý do */
  private requireManager(c: { propertyId: string; allotmentKind: AllotmentKind }, u: AuthUser, reason: string | undefined, what: string) {
    const name = c.allotmentKind === AllotmentKind.HARD ? 'mua đứt' : 'cam kết';
    if (!u.roles.some((r) => r.role === Role.ADMIN || (r.role === Role.MANAGER && (r.propertyId === null || r.propertyId === c.propertyId)))) throw new ForbiddenException(`Hợp đồng ${name}: chỉ quản lý được ${what}`);
    if (!reason) throw new BadRequestException(`Hợp đồng ${name}: cần ghi lý do khi ${what}`);
  }

  private async checkRates(propertyId: string, rates: { roomTypeId: string; rate: string }[]) {
    if (new Set(rates.map((r) => r.roomTypeId)).size !== rates.length) throw new BadRequestException('Một hạng phòng có hai giá');
    const n = await this.prisma.roomType.count({ where: { id: { in: rates.map((r) => r.roomTypeId) }, propertyId } });
    if (n !== rates.length) throw new BadRequestException('Có hạng phòng không thuộc cơ sở này');
    if (await this.prisma.roomType.count({ where: { id: { in: rates.map((r) => r.roomTypeId) }, isSellable: false } })) throw new BadRequestException('Loại phòng Nội bộ không mở bán, không đưa vào hợp đồng');
    if (rates.some((r) => BigInt(r.rate) <= 0n)) throw new BadRequestException('Giá phải lớn hơn 0');
  }

  // ------------------------------------------------------------ allotment

  /** Đặt số phòng giữ cho một hạng phòng trên một khoảng đêm (gồm cả hai đầu). Số 0 = bỏ giữ. */
  async setAllotment(contractId: string, dto: SetAllotmentDto, u: AuthUser) {
    const c = await this.contract(contractId);
    // Hợp đồng mới tạo khi bật kiểm soát hợp đồng điện tử cũng ở trạng thái tắt: nói đúng lý do, không gọi là "đã ngừng"
    if (!c.isActive) throw new ConflictException((await salesContractAwaitingEcontract(this.prisma, c)) ? 'Hợp đồng chưa hiệu lực: chờ hợp đồng điện tử ký đủ' : 'Hợp đồng đã ngừng');
    if (dto.from > dto.to) throw new BadRequestException('Khoảng đêm không hợp lệ');
    if (dto.from < fromDbDate(c.validFrom) || dto.to > fromDbDate(c.validTo)) throw new BadRequestException('Khoảng đêm nằm ngoài thời hạn hợp đồng');
    if (!c.rates.some((r) => r.roomTypeId === dto.roomTypeId)) throw new BadRequestException('Hợp đồng chưa có giá cho hạng phòng này');
    const span = nightsBetween(dto.from, addDays(dto.to, 1));
    const nights = dto.weekdays?.length ? span.filter((n) => dto.weekdays!.includes(isoWeekday(n))) : span;
    if (!nights.length) throw new BadRequestException('Khoảng đêm không có thứ nào đã chọn');
    if (span.length > 400) throw new BadRequestException('Tối đa 400 đêm mỗi lần');
    return this.prisma.serializable(async (tx) => {
      const prop = await tx.property.findUniqueOrThrow({ where: { id: c.propertyId }, select: { businessDate: true } });
      const bd = fromDbDate(prop.businessDate);
      if (nights[0] < bd) throw new ConflictException(`Đêm ${fmtDate(nights[0])} đã qua, không sửa quỹ phòng được`);
      const physical = await tx.room.count({ where: { roomTypeId: dto.roomTypeId, isActive: true } });
      const end = addDays(dto.to, 1);
      const [cells, others, free] = await Promise.all([
        allotmentCells(tx, c.propertyId, dto.from, end),
        protectedRooms(tx, c.propertyId, dto.from, end, contractId),
        freeRooms(tx, c.propertyId, [dto.roomTypeId], dto.from, end),
      ]);
      const mineAt = new Map(cells.filter((x) => x.contractId === contractId && x.roomTypeId === dto.roomTypeId).map((x) => [x.night, x]));
      for (const n of nights) {
        const mine = mineAt.get(n);
        if (mine && mine.picked > dto.rooms) throw new ConflictException(`Đêm ${fmtDate(n)} đối tác đã bán ${mine.picked} phòng, không giảm xuống ${dto.rooms} được`);
        // Mua đứt / cam kết: giảm là nhả phòng đối tác đã nhận trả tiền, chỉ quản lý làm được và phải ghi lý do
        if (mine && c.allotmentKind !== AllotmentKind.SOFT && dto.rooms < mine.rooms) this.requireManager(c, u, dto.reason, 'nhả bớt phòng');
        if (dto.rooms <= (mine?.rooms ?? 0)) continue; // giảm hoặc giữ nguyên: luôn được
        const allotted = cells.filter((x) => x.contractId !== contractId && x.roomTypeId === dto.roomTypeId && x.night === n && !x.released).reduce((a, x) => a + x.rooms, 0);
        if (allotted + dto.rooms > physical) throw new ConflictException(`Đêm ${fmtDate(n)}: tổng quỹ phòng ${allotted + dto.rooms} vượt số phòng thật của hạng (${physical})`);
        // Không giữ phòng đã bán cho khách khác, đang sửa chữa, hay đang giữ cho đối tác / đoàn khác
        const available = Math.max(0, (free.get(`${dto.roomTypeId}|${n}`) ?? 0) - (others.get(`${dto.roomTypeId}|${n}`) ?? 0));
        const more = dto.rooms - (mine?.picked ?? 0);
        if (more > available) throw new ConflictException(`Đêm ${fmtDate(n)}: chỉ còn ${available} phòng trống chưa giữ cho ai, không giữ thêm ${more} phòng được`);
      }
      const nightList = nights.map(toDbDate);
      if (dto.rooms === 0) await tx.allotment.deleteMany({ where: { contractId, roomTypeId: dto.roomTypeId, night: { in: nightList } } });
      else {
        // Đổi số phòng thì bỏ mốc đã nhả cũ: job nhả ghi lại theo số mới
        await tx.allotment.updateMany({ where: { contractId, roomTypeId: dto.roomTypeId, night: { in: nightList }, rooms: { not: dto.rooms } }, data: { rooms: dto.rooms, releasedAt: null, releasedRooms: null } });
        await tx.allotment.createMany({ data: nightList.map((night) => ({ contractId, roomTypeId: dto.roomTypeId, night, rooms: dto.rooms })), skipDuplicates: true });
      }
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'sales.allotment.set', entity: 'sales_contract', entityId: contractId, before: { rooms: [...new Set(nights.map((n) => mineAt.get(n)?.rooms ?? 0))] }, after: dto });
      // Đêm đã qua hạn nhả: đặt được nhưng không còn giữ cho đối tác, báo để kinh doanh biết
      const pastCutoff = c.allotmentKind === AllotmentKind.HARD || dto.rooms === 0 ? 0 : nights.filter((n) => addDays(bd, c.cutoffDays) > n).length;
      return { nights: nights.length, rooms: dto.rooms, pastCutoff };
    });
  }

  async allotments(contractId: string, from: string, to: string) {
    const c = await this.contract(contractId);
    const cells = await allotmentCells(this.prisma, c.propertyId, from, to, contractId);
    return { contract: { id: c.id, code: c.code, cutoffDays: c.cutoffDays }, cells };
  }

  /** Bảng tổng: theo hạng phòng và đêm, phòng trống thật, phòng đang giữ cho đối tác và phòng còn bán công khai. */
  async board(propertyId: string, from: string, to: string) {
    const nights = nightsBetween(from, to);
    if (nights.length > 62) throw new BadRequestException('Tối đa 62 đêm');
    const [inv, cells, contracts] = await Promise.all([this.inventory.inventory(propertyId, from, to), allotmentCells(this.prisma, propertyId, from, to), this.prisma.salesContract.findMany({ where: { propertyId, isActive: true }, select: { id: true, code: true, agent: { select: { name: true } } } })]);
    return {
      nights,
      contracts,
      types: inv.map((t) => ({
        roomTypeId: t.roomTypeId,
        code: t.code,
        name: t.name,
        nights: nights.map((n) => {
          const mine = cells.filter((c) => c.roomTypeId === t.roomTypeId && c.night === n);
          const held = mine.reduce((a, c) => a + c.outstanding, 0);
          const free = t.available[n] ?? 0;
          return { night: n, free, held, publicSellable: Math.max(0, free - held), allotted: mine.reduce((a, c) => a + c.rooms, 0), picked: mine.reduce((a, c) => a + c.picked, 0), byContract: mine };
        }),
      })),
    };
  }

  // ------------------------------------------------------------ đặt phòng theo hợp đồng

  async book(contractId: string, dto: AgentBookingDto, u: AuthUser) {
    const c = await this.contract(contractId);
    if (!c.isActive || !c.agent.isActive) throw new ConflictException('Hợp đồng hoặc đối tác đã ngừng');
    const nights = nightsBetween(dto.checkIn, dto.checkOut);
    if (dto.checkIn < fromDbDate(c.validFrom) || nights[nights.length - 1] > fromDbDate(c.validTo)) throw new BadRequestException('Ngày lưu trú nằm ngoài thời hạn hợp đồng');
    const rooms = await this.prisma.room.findMany({ where: { id: { in: dto.roomIds }, propertyId: c.propertyId }, select: { id: true, number: true, roomTypeId: true } });
    if (rooms.length !== new Set(dto.roomIds).size) throw new BadRequestException('Có phòng không thuộc cơ sở của hợp đồng');
    const rate = new Map(c.rates.map((r) => [r.roomTypeId, r.rate]));
    const noRate = rooms.find((r) => !rate.has(r.roomTypeId));
    if (noRate) throw new BadRequestException(`Hợp đồng chưa có giá cho hạng của phòng ${noRate.number}`);

    // Phòng bán cho đối tác không được lấn vào allotment đang giữ cho đối tác khác
    const [inv, others] = await Promise.all([this.inventory.inventory(c.propertyId, dto.checkIn, dto.checkOut), protectedRooms(this.prisma, c.propertyId, dto.checkIn, dto.checkOut, contractId)]);
    const need = new Map<string, number>();
    for (const r of rooms) need.set(r.roomTypeId, (need.get(r.roomTypeId) ?? 0) + 1);
    for (const [typeId, k] of need)
      for (const n of nights) {
        const free = inv.find((t) => t.roomTypeId === typeId)?.available[n] ?? 0;
        if (free - (others.get(`${typeId}|${n}`) ?? 0) < k) throw new ConflictException(`Đêm ${n}: phòng trống còn lại đang giữ cho đối tác khác`);
      }

    // Phase 74: hạng có giá mùa trong kỳ lưu trú thì ghi giá từng đêm
    const seasons = await this.prisma.contractRateSeason.findMany({ where: { contractId, roomTypeId: { in: [...need.keys()] }, startDate: { lte: toDbDate(nights[nights.length - 1]) }, endDate: { gte: toDbDate(nights[0]) } } });
    const contractNightlyMap = new Map<string, { night: IsoDate; rate: bigint }[]>();
    for (const typeId of need.keys()) {
      const mine = seasons.filter((s) => s.roomTypeId === typeId).map((s) => ({ startDate: fromDbDate(s.startDate), endDate: fromDbDate(s.endDate), rate: s.rate }));
      if (mine.length) contractNightlyMap.set(typeId, contractNightly(nights, rate.get(typeId)!, mine).map((n) => ({ night: n.night as IsoDate, rate: n.rate })));
    }
    const res = await this.prisma.serializable((tx) =>
      this.reservations.createTx(
        tx,
        { propertyId: c.propertyId, guest: dto.guest, checkIn: dto.checkIn, checkOut: dto.checkOut, rooms: rooms.map((r) => ({ roomId: r.id, ratePerNight: String(rate.get(r.roomTypeId)) })), channel: c.agent.kind, adults: dto.adults, children: dto.children, note: dto.note },
        { actor: u.username, sales: { agentId: c.agentId, contractId, agentRef: dto.agentRef }, contractNightly: contractNightlyMap },
      ),
    );
    const cells = await allotmentCells(this.prisma, c.propertyId, dto.checkIn, dto.checkOut, contractId);
    const over = cells.filter((x) => x.picked > x.rooms).map((x) => x.night);
    const covered = nights.every((n) => rooms.every((r) => cells.some((x) => x.night === n && x.roomTypeId === r.roomTypeId)));
    return { ...res, allotment: { covered: covered && over.length === 0, overNights: over } };
  }

  // ------------------------------------------------------------ Phase 74: giá theo mùa

  async seasons(contractId: string) {
    await this.contract(contractId);
    const rows = await this.prisma.contractRateSeason.findMany({ where: { contractId }, include: { roomType: { select: { code: true, name: true } } }, orderBy: [{ roomTypeId: 'asc' }, { startDate: 'asc' }] });
    return rows.map((s) => ({ id: s.id, roomTypeId: s.roomTypeId, roomType: s.roomType, name: s.name, startDate: fromDbDate(s.startDate), endDate: fromDbDate(s.endDate), rate: s.rate.toString() }));
  }

  /** Thay toàn bộ bảng giá mùa của hợp đồng. Mùa phải nằm trong thời hạn hợp đồng, hạng phòng phải có giá hợp đồng, cùng hạng không chồng ngày. */
  async setSeasons(contractId: string, dto: SetContractSeasonsDto, u: AuthUser) {
    const c = await this.contract(contractId);
    const from = fromDbDate(c.validFrom), to = fromDbDate(c.validTo);
    const typed = new Set(c.rates.map((r) => r.roomTypeId));
    const list = dto.seasons.map((s) => ({ ...s, rateN: BigInt(s.rate) }));
    for (const s of list) {
      if (s.endDate < s.startDate) throw new BadRequestException(`Mùa "${s.name}": ngày kết thúc trước ngày bắt đầu`);
      if (s.startDate < from || s.endDate > to) throw new BadRequestException(`Mùa "${s.name}" nằm ngoài thời hạn hợp đồng ${fmtDate(from)}–${fmtDate(to)}`);
      if (!typed.has(s.roomTypeId)) throw new BadRequestException(`Mùa "${s.name}": hạng phòng chưa có giá hợp đồng`);
      if (s.rateN <= 0n) throw new BadRequestException(`Mùa "${s.name}": giá phải lớn hơn 0`);
    }
    for (const a of list)
      for (const b of list)
        if (a !== b && a.roomTypeId === b.roomTypeId && a.startDate <= b.endDate && b.startDate <= a.endDate) throw new BadRequestException(`Mùa "${a.name}" và "${b.name}" chồng ngày trên cùng hạng phòng`);
    const before = await this.seasons(contractId);
    await this.prisma.$transaction(async (tx) => {
      await tx.contractRateSeason.deleteMany({ where: { contractId } });
      if (list.length) await tx.contractRateSeason.createMany({ data: list.map((s) => ({ contractId, roomTypeId: s.roomTypeId, name: s.name, startDate: toDbDate(s.startDate as IsoDate), endDate: toDbDate(s.endDate as IsoDate), rate: s.rateN, createdBy: u.username })) });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'sales.contract.seasons', entity: 'sales_contract', entityId: contractId, before: before.map(({ id: _id, roomType: _rt, ...r }) => r), after: list.map(({ rateN: _r, ...r }) => r) });
    });
    return this.seasons(contractId);
  }

  // ------------------------------------------------------------ hoa hồng

  commissions(propertyId: string, status?: CommissionStatus) {
    return this.prisma.commission.findMany({
      where: { propertyId, status },
      include: { agent: { select: { code: true, name: true } }, reservation: { select: { code: true, agentRef: true, checkIn: true, checkOut: true, guest: { select: { fullName: true } } } } },
      orderBy: [{ status: 'asc' }, { accruedAt: 'desc' }],
    });
  }

  /**
   * Ghi nhận hoa hồng cho các đặt phòng theo hợp đồng có hoa hồng: đã trả phòng, mọi folio đã đóng (đã thanh toán đủ).
   * Cơ sở tính = doanh thu phòng net (bộ phận ROOM, gồm giảm trừ, điều chỉnh). Chạy lại nhiều lần không ghi trùng.
   */
  async accrue(propertyId: string, actor?: string) {
    const cands = await this.prisma.reservation.findMany({
      where: { propertyId, status: ReservationStatus.CHECKED_OUT, commission: null, contract: { rateType: ContractRateType.COMMISSION }, folios: { none: { status: FolioStatus.OPEN } } },
      select: { id: true, code: true, agentId: true, contract: { select: { commissionBp: true } }, folios: { select: { id: true } } },
    });
    const created: { reservation: string; base: string; amount: string }[] = [];
    for (const r of cands) {
      if (!r.agentId || !r.contract) continue;
      // Chỉ tính khi đã thu đủ: phần chuyển công nợ đối tác của đặt phòng này phải được cấn trừ hết
      const ar = await this.prisma.arInvoice.findMany({ where: { reservationId: r.id, status: { not: 'VOID' } }, select: { amount: true, allocations: { where: { unappliedAt: null }, select: { amount: true } } } });
      if (ar.some((i) => i.amount - i.allocations.reduce((a, x) => a + x.amount, 0n) > 0n)) continue;
      const agg = await this.prisma.folioLine.aggregate({ where: { folioId: { in: r.folios.map((f) => f.id) }, department: 'ROOM' }, _sum: { net: true } });
      const base = agg._sum.net ?? 0n;
      const bp = r.contract.commissionBp;
      const amount = base > 0n ? (base * BigInt(bp)) / 10000n : 0n;
      const ok = await this.prisma.$transaction(async (tx) => {
        const exists = await tx.commission.findUnique({ where: { reservationId: r.id } });
        if (exists) return false;
        const cm = await tx.commission.create({ data: { reservationId: r.id, agentId: r.agentId as string, propertyId, base, bp, amount } });
        if (amount > 0n) {
          const prop = await tx.property.findUniqueOrThrow({ where: { id: propertyId } });
          await this.ledger.postTx(tx, {
            voucherType: 'TH',
            postingDate: fromDbDate(prop.businessDate),
            propertyId,
            description: `Hoa hồng đại lý đặt phòng ${r.code}`,
            source: 'COMMISSION',
            sourceRef: `CM:${cm.id}`,
            actor: actor ?? 'system',
            lines: [{ account: '6417', debit: amount, usaliDept: 'ROOMS' }, { account: '331', credit: amount, partnerType: 'AGENT', partnerId: r.agentId as string }],
          });
          // Phase 59: đối tác nước ngoài: ghi thuế nhà thầu trên hoa hồng
          await this.fct.accrueTx(tx, { propertyId, agentId: r.agentId as string, commission: amount, postingDate: fromDbDate(prop.businessDate), sourceType: 'COMMISSION', sourceRef: `CM:${cm.id}`, actor: actor ?? 'system' });
        }
        await this.audit.log(tx, { actor: actor ?? 'system', propertyId, action: 'sales.commission.accrue', entity: 'commission', entityId: cm.id, after: { reservation: r.code, base: String(base), bp, amount: String(amount) } });
        return true;
      });
      if (ok) created.push({ reservation: r.code, base: String(base), amount: String(amount) });
    }
    return { accrued: created.length, items: created };
  }

  async pay(propertyId: string, ids: string[], paidRef: string, actor: string) {
    return this.prisma.$transaction(async (tx) => {
      const list = await tx.commission.findMany({ where: { id: { in: ids } } });
      if (list.length !== new Set(ids).size || list.some((c) => c.propertyId !== propertyId)) throw new NotFoundException('Có dòng hoa hồng không thuộc cơ sở này');
      if (list.some((c) => c.status !== CommissionStatus.ACCRUED)) throw new ConflictException('Chỉ chi được hoa hồng đang ở trạng thái đã ghi nhận');
      const now = new Date();
      await tx.commission.updateMany({ where: { id: { in: ids } }, data: { status: CommissionStatus.PAID, paidAt: now, paidRef, paidBy: actor } });
      const total = list.reduce((a, c) => a + c.amount, 0n);
      // Ghi sổ chi hoa hồng qua ngân hàng, mỗi đối tác một dòng công nợ
      const byAgent = new Map<string, bigint>();
      for (const c of list) byAgent.set(c.agentId, (byAgent.get(c.agentId) ?? 0n) + c.amount);
      if (total > 0n) {
        const prop = await tx.property.findUniqueOrThrow({ where: { id: propertyId } });
        await this.ledger.postTx(tx, {
          voucherType: 'BN',
          postingDate: fromDbDate(prop.businessDate),
          propertyId,
          description: `Chi hoa hồng đại lý, chứng từ ${paidRef}`,
          source: 'COMMISSION',
          actor,
          lines: [...[...byAgent].filter(([, a]) => a > 0n).map(([agentId, a]) => ({ account: '331', debit: a, partnerType: 'AGENT', partnerId: agentId })), { account: '1121', credit: total }],
        });
      }
      await this.audit.log(tx, { actor, propertyId, action: 'sales.commission.pay', entity: 'commission', after: { ids, paidRef, total: String(total) } });
      return { paid: list.length, total, paidAt: now };
    });
  }

  async voidCommission(id: string, reason: string, actor: string) {
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.commission.findUnique({ where: { id } });
      if (!c) throw new NotFoundException('Không có dòng hoa hồng');
      if (c.status !== CommissionStatus.ACCRUED) throw new ConflictException('Chỉ huỷ được hoa hồng chưa chi');
      const out = await tx.commission.update({ where: { id }, data: { status: CommissionStatus.VOID } });
      await this.audit.log(tx, { actor, propertyId: c.propertyId, action: 'sales.commission.void', entity: 'commission', entityId: id, before: { status: c.status }, after: { status: out.status, reason } });
      return out;
    });
  }

  async commissionsCsv(propertyId: string, status?: CommissionStatus) {
    const rows = await this.commissions(propertyId, status);
    const esc = (v: unknown) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const st: Record<CommissionStatus, string> = { ACCRUED: 'Chờ chi', PAID: 'Đã chi', VOID: 'Huỷ' };
    const lines = [
      ['Mã đối tác', 'Đối tác', 'Mã đặt phòng', 'Mã voucher', 'Khách', 'Đến', 'Đi', 'Doanh thu phòng net', 'Tỷ lệ %', 'Hoa hồng', 'Trạng thái', 'Chứng từ chi'],
      ...rows.map((c) => [c.agent.code, c.agent.name, c.reservation.code, c.reservation.agentRef ?? '', c.reservation.guest.fullName, fromDbDate(c.reservation.checkIn), fromDbDate(c.reservation.checkOut), c.base, c.bp / 100, c.amount, st[c.status], c.paidRef ?? '']),
    ];
    return { grid: lines as unknown[][], filename: `HOA_HONG_${propertyId}${status ? '_' + status : ''}.csv`, body: '﻿' + lines.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n' };
  }
}
