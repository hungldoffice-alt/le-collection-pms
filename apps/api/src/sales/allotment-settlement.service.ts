import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AllotmentKind, FolioStatus, PaymentMethod, Prisma } from '@lc/db';
import { addDays, commitCalc, commitPeriods, contractNightly, fmtDate, fromDbDate, nightsBetween, toDbDate, type CommitCell, type CommitPeriod, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { salesContractAwaitingEcontract } from '../common/econtract-guard';
import { lockPropertyShared } from '../common/property-lock';
import { FolioService } from '../folio/folio.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { allotmentCells } from '../room-holds/allotment';
import type { SettleAllotmentDto } from './dto';

const contractInclude = {
  agent: { select: { id: true, code: true, name: true, taxCode: true, address: true, isForeign: true } },
  rates: { select: { roomTypeId: true, rate: true, roomType: { select: { code: true, name: true } } } },
  seasons: { select: { roomTypeId: true, startDate: true, endDate: true, rate: true } },
} satisfies Prisma.SalesContractInclude;
type Contract = Prisma.SalesContractGetPayload<{ include: typeof contractInclude }>;

const periodLabel = (p: string) => (p === 'CONTRACT' ? 'cả hợp đồng' : `tháng ${p.slice(5)}/${p.slice(0, 4)}`);

/**
 * Theo dõi và chốt quỹ phòng của hợp đồng mua đứt (HARD) / cam kết (COMMIT).
 * Chốt một kỳ: tính phòng-đêm không dùng / thiếu cam kết theo giá từng đêm (đã theo mùa), ghi phí vào một folio riêng,
 * bộ phận Phòng giữ theo hợp đồng không sử dụng (5113, giá đã gồm VAT, thuế suất của ngày cuối kỳ), rồi chuyển hết sang
 * công nợ đối tác (hoá đơn công nợ, hạn thanh toán theo đối tác). Folio đóng như trả phòng nên hoá đơn điện tử lập cho đối tác
 * theo MST: kế toán bấm xuất ở màn Hoá đơn điện tử, hoặc hệ thống tự xuất sau EINVOICE_AUTO_DELAY_MIN phút.
 * Đối tác nước ngoài không có MST Việt Nam: không tự xuất, kế toán lập hoá đơn riêng.
 */
@Injectable()
export class AllotmentSettlementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly folio: FolioService,
  ) {}

  private async contract(db: Tx | PrismaService, id: string): Promise<Contract> {
    const c = await db.salesContract.findUnique({ where: { id }, include: contractInclude });
    if (!c) throw new NotFoundException('Không có hợp đồng');
    return c;
  }

  /** Đêm cuối quỹ phòng còn hiệu lực: hạn hợp đồng, hoặc đêm trước ngày ngừng hợp đồng */
  private lastNight(c: Contract): IsoDate {
    const to = fromDbDate(c.validTo);
    const stop = c.endedOn ? addDays(fromDbDate(c.endedOn), -1) : to;
    return stop < to ? stop : to;
  }

  /** Gắn giá hợp đồng từng đêm (theo mùa) vào quỹ phòng */
  private priced(c: Contract, cells: { roomTypeId: string; night: IsoDate; rooms: number; picked: number }[]): CommitCell[] {
    const seasons = c.seasons.map((s) => ({ roomTypeId: s.roomTypeId, startDate: fromDbDate(s.startDate), endDate: fromDbDate(s.endDate), rate: s.rate }));
    return cells.map((x) => {
      const flat = c.rates.find((r) => r.roomTypeId === x.roomTypeId)?.rate ?? 0n;
      const [n] = contractNightly([x.night], flat, seasons.filter((s) => s.roomTypeId === x.roomTypeId));
      return { night: x.night, roomTypeId: x.roomTypeId, rooms: x.rooms, picked: x.picked, rate: n.rate };
    });
  }

  private typeName(c: Contract, id: string) {
    return c.rates.find((r) => r.roomTypeId === id)?.roomType.name ?? id;
  }

  /** Bảng kê phòng mua đứt không dùng: các đêm đã qua trong khoảng [from, to), theo giá hợp đồng từng đêm. */
  async statement(contractId: string, from: string, to: string) {
    const c = await this.contract(this.prisma, contractId);
    if (c.allotmentKind !== AllotmentKind.HARD) throw new BadRequestException('Hợp đồng không phải mua đứt');
    const cells = (await allotmentCells(this.prisma, c.propertyId, from, to, contractId)).filter((x) => x.past);
    const r = commitCalc({ kind: c.allotmentKind, commitBp: c.commitBp, penaltyBp: c.penaltyBp }, this.priced(c, cells));
    const lines = r.lines.filter((l) => l.unused > 0).map((l) => ({ night: l.night, roomType: this.typeName(c, l.roomTypeId), rooms: l.rooms, used: l.picked, unused: l.unused, rate: l.rate, amount: l.amount }));
    return { contract: { id: c.id, code: c.code, agent: c.agent.name, taxCode: c.agent.taxCode }, from, to, lines, unusedNights: r.shortfall, total: r.amount };
  }

  private async businessDate(db: Tx | PrismaService, propertyId: string) {
    return fromDbDate((await db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { businessDate: true } })).businessDate);
  }

  private async calcPeriod(db: Tx | PrismaService, c: Contract, p: CommitPeriod) {
    const cells = this.priced(c, await allotmentCells(db, c.propertyId, p.from, addDays(p.to, 1), c.id));
    return commitCalc({ kind: c.allotmentKind, commitBp: c.commitBp, penaltyBp: c.penaltyBp }, cells);
  }

  private periodsOf(c: Contract) {
    return commitPeriods(c.allotmentKind, c.commitBasis, fromDbDate(c.validFrom), this.lastNight(c));
  }

  /** Mọi kỳ có quỹ phòng của hợp đồng, kèm biên bản đã chốt / đã huỷ */
  async periods(contractId: string) {
    const c = await this.contract(this.prisma, contractId);
    const bd = await this.businessDate(this.prisma, c.propertyId);
    const list = this.periodsOf(c);
    const [settlements, all] = await Promise.all([
      this.prisma.allotmentSettlement.findMany({ where: { contractId }, orderBy: { createdAt: 'desc' } }),
      list.length ? allotmentCells(this.prisma, c.propertyId, list[0].from, addDays(list[list.length - 1].to, 1), contractId) : Promise.resolve([]),
    ]);
    const cells = this.priced(c, all);
    const folioIds = settlements.flatMap((s) => (s.folioId && !s.voidedAt ? [s.folioId] : []));
    const invoices = folioIds.length ? await this.prisma.eInvoice.findMany({ where: { folioId: { in: folioIds }, kind: { not: 'ADJUSTMENT' }, status: { not: 'REPLACED' } }, orderBy: { createdAt: 'desc' }, select: { folioId: true, status: true, symbol: true, number: true } }) : [];
    const terms = { kind: c.allotmentKind, commitBp: c.commitBp, penaltyBp: c.penaltyBp };
    const awaitingEcontract = await salesContractAwaitingEcontract(this.prisma, c);
    const rows = list.map((p) => {
      const { lines, ...r } = commitCalc(terms, cells.filter((x) => x.night >= p.from && x.night <= p.to));
      const settled = settlements.find((s) => s.period === p.period && !s.voidedAt) ?? null;
      const state = settled ? 'SETTLED' : !r.contracted ? 'EMPTY' : p.to < bd ? 'DUE' : p.from <= bd ? 'RUNNING' : 'FUTURE';
      return { ...p, ...r, lines: lines.filter((l) => l.unused > 0).map((l) => ({ ...l, roomType: this.typeName(c, l.roomTypeId) })), state, settled, einvoice: invoices.find((i) => i.folioId === settled?.folioId) ?? null };
    });
    return {
      contract: {
        id: c.id, code: c.code, propertyId: c.propertyId, agent: c.agent, isActive: c.isActive, allotmentKind: c.allotmentKind, rateType: c.rateType, cutoffDays: c.cutoffDays, commitBp: c.commitBp, commitBasis: c.commitBasis, penaltyBp: c.penaltyBp,
        validFrom: fromDbDate(c.validFrom), validTo: fromDbDate(c.validTo), endedOn: c.endedOn ? fromDbDate(c.endedOn) : null, rates: c.rates,
        awaitingEcontract,
      },
      businessDate: bd,
      periods: rows.filter((r) => r.state !== 'EMPTY'),
      voided: settlements.filter((s) => s.voidedAt),
    };
  }

  async settle(contractId: string, dto: SettleAllotmentDto, u: AuthUser) {
    return this.prisma.serializable(async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_contracts WHERE id = ${contractId}::uuid FOR UPDATE`;
      const c = await this.contract(tx, contractId);
      if (c.allotmentKind === AllotmentKind.SOFT) throw new BadRequestException('Quỹ phòng giữ mềm không phải chốt: phần chưa bán tự nhả');
      const p = this.periodsOf(c).find((x) => x.period === dto.period);
      if (!p) throw new BadRequestException('Kỳ này không thuộc hợp đồng');
      const property = await lockPropertyShared(tx, c.propertyId);
      const bd = fromDbDate(property.businessDate);
      if (p.to >= bd) throw new ConflictException({ statusCode: 409, code: 'ALLOTMENT_PERIOD_OPEN', message: `Kỳ ${periodLabel(p.period)} chưa hết: chốt được từ ngày kinh doanh ${fmtDate(addDays(p.to, 1))}` });
      if (await tx.allotmentSettlement.count({ where: { contractId, period: p.period, voidedAt: null } })) throw new ConflictException({ statusCode: 409, code: 'ALLOTMENT_SETTLED', message: `Kỳ ${periodLabel(p.period)} đã chốt` });
      const r = await this.calcPeriod(tx, c, p);
      if (!r.contracted) throw new BadRequestException(`Kỳ ${periodLabel(p.period)} không có quỹ phòng`);
      if (r.amount !== BigInt(dto.expectedAmount)) throw new ConflictException({ statusCode: 409, code: 'ALLOTMENT_AMOUNT_CHANGED', message: `Số liệu vừa thay đổi: số phải thu tính lại là ${r.amount.toLocaleString('vi-VN')} ₫. Tải lại trang, xem lại rồi chốt` });

      if (r.amount > 0n && !c.agent.isForeign && (!c.agent.taxCode || !c.agent.address?.trim()))
        throw new ConflictException({ statusCode: 409, code: 'ALLOTMENT_BUYER_INFO', message: `Đối tác ${c.agent.name} chưa có ${[!c.agent.taxCode && 'mã số thuế', !c.agent.address?.trim() && 'địa chỉ'].filter(Boolean).join(' và ')}: nhập thông tin xuất hoá đơn trước khi chốt` });

      let folioId: string | null = null;
      let arInvoiceNo: string | null = null;
      if (r.amount > 0n) {
        const title = `${c.allotmentKind === AllotmentKind.HARD ? 'Phòng mua đứt không dùng' : 'Thiếu cam kết phòng'} ${periodLabel(p.period)}, HĐ ${c.code}`;
        const f = await tx.folio.create({ data: { propertyId: c.propertyId, label: `${c.agent.name}: ${title}`.slice(0, 200), adjustmentReason: title } });
        const detail =
          c.allotmentKind === AllotmentKind.HARD
            ? `mua ${r.contracted} phòng-đêm, dùng ${r.contracted - r.shortfall}, không dùng ${r.shortfall}`
            : `quỹ ${r.contracted} phòng-đêm, cam kết ${(c.commitBp ?? 0) / 100}% là ${r.guaranteed}, dùng ${r.picked}, thiếu ${r.shortfall} × ${r.avgRate.toLocaleString('vi-VN')} ₫`;
        await this.folio.chargeTx(tx, { folioId: f.id, property, department: 'ROOM_UNUSED', gross: r.amount, quantity: r.shortfall, taxDate: toDbDate(p.to), description: `${title}: ${detail}${c.penaltyBp < 10000 ? `, tính ${c.penaltyBp / 100}% giá` : ''}`.slice(0, 500), actor: u.username });
        const pay = await this.folio.payTx(tx, { folioId: f.id, method: PaymentMethod.CITY_LEDGER, amount: r.amount, agentId: c.agentId, reference: `Chốt quỹ phòng ${c.code} ${p.period}`, actor: u.username });
        await tx.folio.update({ where: { id: f.id }, data: { status: FolioStatus.CLOSED, closedAt: c.agent.isForeign ? null : new Date() } });
        folioId = f.id;
        arInvoiceNo = (await tx.arInvoice.findUnique({ where: { paymentId: pay.id }, select: { invoiceNo: true } }))?.invoiceNo ?? null;
      }
      const s = await tx.allotmentSettlement.create({
        data: {
          contractId, propertyId: c.propertyId, period: p.period, periodFrom: toDbDate(p.from), periodTo: toDbDate(p.to), kind: c.allotmentKind,
          contractedNights: r.contracted, guaranteedNights: r.guaranteed, pickedNights: r.picked, shortfallNights: r.shortfall, penaltyBp: c.penaltyBp, amount: r.amount,
          lines: r.lines.map((l) => ({ night: l.night, roomType: this.typeName(c, l.roomTypeId), rooms: l.rooms, picked: l.picked, unused: l.unused, rate: l.rate.toString(), amount: l.amount.toString() })),
          folioId, arInvoiceNo, note: dto.note?.trim() || null, createdBy: u.username,
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'sales.allotment.settle', entity: 'sales_contract', entityId: contractId, after: { settlementId: s.id, period: p.period, contracted: r.contracted, guaranteed: r.guaranteed, picked: r.picked, shortfall: r.shortfall, amount: r.amount.toString(), arInvoiceNo }, sensitive: true });
      return s;
    });
  }

  /** Huỷ biên bản: đảo chuyển công nợ và phí ở ngày kinh doanh hiện tại. Đã xuất hoá đơn điện tử thì phải điều chỉnh giảm về 0 trước. Hoá đơn công nợ đã cấn trừ phiếu thu thì phải bỏ cấn trừ trước. */
  async void(contractId: string, id: string, reason: string, u: AuthUser) {
    const why = reason.trim();
    if (why.length < 10) throw new BadRequestException('Lý do tối thiểu 10 ký tự');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM allotment_settlements WHERE id = ${id}::uuid FOR UPDATE`;
      const s = await tx.allotmentSettlement.findUnique({ where: { id } });
      if (!s || s.contractId !== contractId) throw new NotFoundException('Không có biên bản này');
      if (s.voidedAt) throw new ConflictException('Biên bản đã huỷ');
      if (s.folioId) {
        // Khoá folio để hoá đơn đang lập dở (khoá ngoại tới folio) xong trước khi kiểm
        await tx.$queryRaw`SELECT id FROM folios WHERE id = ${s.folioId}::uuid FOR UPDATE`;
        // Còn lại tối đa 2 đồng do làm tròn VAT của hoá đơn điều chỉnh thì coi như đã về 0
        const invs = await tx.eInvoice.findMany({ where: { folioId: s.folioId, status: { not: 'REPLACED' } }, select: { status: true, total: true } });
        if (invs.some((i) => i.status !== 'ISSUED') || invs.reduce((a, i) => a + i.total, 0n) > 2n)
          throw new ConflictException({ statusCode: 409, code: 'ALLOTMENT_INVOICED', message: 'Kỳ này đã lập hoá đơn điện tử: vào Hoá đơn điện tử lập hoá đơn điều chỉnh giảm về 0 trước, rồi huỷ chốt' });
        const f = await tx.folio.findUniqueOrThrow({ where: { id: s.folioId }, include: { lines: { where: { type: 'CHARGE' } }, payments: { where: { method: PaymentMethod.CITY_LEDGER, reversalOfId: null } } } });
        await tx.folio.update({ where: { id: f.id }, data: { status: FolioStatus.OPEN } });
        for (const p of f.payments) await this.folio.payTx(tx, { folioId: f.id, method: p.method, amount: -p.amount, agentId: p.agentId ?? undefined, reversalOfId: p.id, reference: `Huỷ chốt quỹ phòng: ${why}`, actor: u.username, reason: why });
        for (const l of f.lines) await this.folio.rebateTx(tx, l.id, `huỷ chốt quỹ phòng: ${why}`, undefined, u.username);
        await tx.folio.update({ where: { id: f.id }, data: { status: FolioStatus.CLOSED, closedAt: null } });
      }
      const out = await tx.allotmentSettlement.update({ where: { id }, data: { voidedAt: new Date(), voidedBy: u.username, voidReason: why } });
      await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId, action: 'sales.allotment.settle_void', entity: 'sales_contract', entityId: contractId, before: { settlementId: id, period: s.period, amount: s.amount.toString(), arInvoiceNo: s.arInvoiceNo }, after: { reason: why }, sensitive: true });
      return out;
    });
  }

  /** Tình hình quỹ phòng từng hợp đồng trong [from, to): đã dùng, còn giữ, sắp nhả trong 7 ngày, thiếu cam kết dự kiến; và các kỳ chờ chốt */
  async performance(propertyId: string, from: string, to: string) {
    if (nightsBetween(from, to).length > 400) throw new BadRequestException('Tối đa 400 đêm');
    const bd = await this.businessDate(this.prisma, propertyId);
    const [contracts, cells] = await Promise.all([
      this.prisma.salesContract.findMany({ where: { propertyId, allotments: { some: { night: { gte: toDbDate(from), lt: toDbDate(to) } } } }, include: contractInclude, orderBy: [{ isActive: 'desc' }, { code: 'asc' }] }),
      allotmentCells(this.prisma, propertyId, from, to),
    ]);
    const rows = [];
    for (const c of contracts) {
      const mine = c.isActive ? cells.filter((x) => x.contractId === c.id) : await allotmentCells(this.prisma, propertyId, from, to, c.id);
      if (!mine.length) continue;
      const { lines: _l, ...r } = commitCalc({ kind: c.allotmentKind, commitBp: c.commitBp, penaltyBp: c.penaltyBp }, this.priced(c, mine));
      // Sắp nhả: đêm vượt hạn nhả trong 7 ngày kinh doanh tới, còn phòng chưa bán
      const soon = c.allotmentKind === AllotmentKind.HARD ? [] : mine.filter((x) => x.outstanding > 0 && x.night < addDays(bd, c.cutoffDays + 7));
      rows.push({
        contractId: c.id, code: c.code, agent: c.agent.name, isActive: c.isActive, kind: c.allotmentKind, commitBp: c.commitBp, commitBasis: c.commitBasis, cutoffDays: c.cutoffDays, ...r,
        outstanding: mine.reduce((a, x) => a + x.outstanding, 0),
        releasing: soon.reduce((a, x) => a + x.outstanding, 0),
        nextRelease: soon.length ? addDays(soon.reduce((a, x) => (x.night < a ? x.night : a), soon[0].night), 1 - c.cutoffDays) : null,
      });
    }
    return { propertyId, from, to, businessDate: bd, rows, due: await this.due(propertyId, bd) };
  }

  /** Kỳ đã hết, có quỹ phòng, chưa chốt */
  private async due(propertyId: string, bd: IsoDate) {
    const contracts = await this.prisma.salesContract.findMany({
      where: { propertyId, allotmentKind: { not: AllotmentKind.SOFT }, allotments: { some: { night: { lt: toDbDate(bd) } } } },
      include: { ...contractInclude, settlements: { where: { voidedAt: null }, select: { period: true } } },
    });
    const out: { contractId: string; code: string; agent: string; period: string; amount: bigint; shortfall: number }[] = [];
    for (const c of contracts)
      for (const p of this.periodsOf(c)) {
        if (p.to >= bd || c.settlements.some((s) => s.period === p.period)) continue;
        const r = await this.calcPeriod(this.prisma, c, p);
        if (r.contracted) out.push({ contractId: c.id, code: c.code, agent: c.agent.name, period: p.period, amount: r.amount, shortfall: r.shortfall });
      }
    return out;
  }
}
