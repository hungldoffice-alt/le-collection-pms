import { defaultVatBpOn } from '../common/vat-default';
import { confirmTentativeOnPaymentTx } from '../common/tentative';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { applyVoucherTx, checkVoucherTx } from '../vouchers/redeem';
import { applyLoyaltyTx, checkLoyaltyTx } from '../loyalty/wallet';
import { syncArInvoiceTx } from '../ar/ar-invoice';
import { FolioLineType, FolioStatus, PaymentMethod, Prisma, Property } from '@lc/db';
import { addDays, DEPARTMENTS, DepartmentCode, DepartmentDef, FX_GAIN_ACCOUNT, FX_LOSS_ACCOUNT, fromDbDate, isDepartment, splitByRule, splitInclusive, splitLike, SYSTEM_DEPARTMENTS, toDbDate } from '@lc/shared';
import { remainingOfTx, resolveTaxRuleTx } from '../common/tax-rule';

const FOREIGN_METHODS: PaymentMethod[] = [PaymentMethod.CASH, PaymentMethod.CARD, PaymentMethod.BANK_TRANSFER];
/** Không phải tiền khách đã trả: không tính vào số được hoàn, và có đường huỷ riêng tự giới hạn theo khoản gốc */
export const NON_CASH_SETTLEMENTS: PaymentMethod[] = [PaymentMethod.CITY_LEDGER, PaymentMethod.GIFT_VOUCHER, PaymentMethod.LOYALTY];
/** Tỷ giá thanh toán của ngân hàng chỉ được lệch tối đa 5% so với tỷ giá ngày (chặn nhập nhầm số) */
const SETTLE_RATE_MAX_DEVIATION = new Prisma.Decimal('0.05');
/** Chênh lệch tỷ giá tối đa được khép tự động trên một folio (VND); lớn hơn là sai sót cần kế toán xem */
export const fxAdjustMax = () => {
  const v = Number(process.env.FX_ADJUST_MAX_VND ?? 200000);
  return BigInt(Number.isFinite(v) && v >= 0 ? Math.floor(v) : 200000);
};
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { PrismaService, Tx } from '../prisma/prisma.service';

/**
 * Folio: mọi dòng phát sinh lưu tách net / phí phục vụ / VAT và mang ngày kinh doanh của cơ sở.
 * Dòng đã ghi không sửa, không xoá. Muốn giảm trừ thì tạo dòng REBATE (trước Night Audit) hoặc
 * ADJUSTMENT (sau Night Audit) mang số âm ở ngày kinh doanh hiện tại.
 */
/** Phí cà thẻ ước tính: CARD_MDR_BP_<LOẠI THẺ> hoặc CARD_MDR_BP (phần vạn); chưa cấu hình = không ước tính */
export function mdrEstimate(amount: bigint, scheme?: string | null, env = process.env): bigint | null {
  const raw = (scheme && env[`CARD_MDR_BP_${scheme}`]) || env.CARD_MDR_BP;
  const bp = raw ? Number(raw) : NaN;
  if (!Number.isFinite(bp) || bp <= 0 || bp > 1000) return null;
  return (amount * BigInt(Math.round(bp)) + 5000n) / 10000n;
}

/**
 * Phase 179: khoá các folio (thứ tự theo id, tránh khoá chéo) trước khi kiểm số dư để đóng / trả phòng.
 * Mỗi lần ghi dòng / thanh toán, trigger CSDL tăng posting_seq của folio (cũng khoá dòng folio), nên việc đóng chờ các lượt ghi đang chạy
 * xong rồi mới tính số dư; lượt ghi đến sau khi đã đóng bị CSDL từ chối (FOLIO_CLOSED). Trả trạng thái mới nhất của từng folio.
 */
export async function lockFoliosTx(tx: Tx, ids: string[]): Promise<Map<string, FolioStatus>> {
  if (!ids.length) return new Map();
  const rows = await tx.$queryRaw<{ id: string; status: FolioStatus }[]>`SELECT id::text AS id, status::text AS status FROM folios WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
  return new Map(rows.map((r) => [r.id, r.status]));
}

/**
 * Ngày tính thuế của dòng điều chỉnh sau trả phòng: ngày khách dùng dịch vụ nếu người ghi chọn, không thì đêm cuối của kỳ ở.
 * Phải nằm trong kỳ ở và không sau ngày kinh doanh.
 */
function adjustmentTaxDate(stay: { checkIn: Date; checkOut: Date } | null, businessDate: Date, serviceDate?: string): Date {
  if (!stay) return businessDate;
  if (serviceDate) {
    const day = toDbDate(serviceDate.slice(0, 10));
    if (day < stay.checkIn || day > stay.checkOut || day > businessDate) throw new BadRequestException('Ngày dịch vụ phải nằm trong kỳ khách ở');
    return day;
  }
  const lastNight = toDbDate(addDays(fromDbDate(stay.checkOut), -1));
  const day = lastNight < stay.checkIn ? stay.checkIn : lastNight;
  return day > businessDate ? businessDate : day;
}

@Injectable()
export class FolioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async postCharge(folioId: string, input: { department: string; gross: string; description: string; quantity?: number }, actor?: string) {
    if (!isDepartment(input.department) || SYSTEM_DEPARTMENTS.includes(input.department)) throw new BadRequestException('Bộ phận không hợp lệ');
    const gross = BigInt(input.gross);
    if (gross <= 0n) throw new BadRequestException('Số tiền phải lớn hơn 0');
    return this.prisma.$transaction(async (tx) => {
      const folio = await tx.folio.findUnique({ where: { id: folioId } });
      if (!folio) throw new NotFoundException('Không có folio');
      const property = await lockPropertyShared(tx, folio.propertyId);
      if (folio.status === FolioStatus.CLOSED) throw new ConflictException('Folio đã đóng');
      const line = await this.chargeTx(tx, { folioId, property, department: input.department as DepartmentCode, gross, description: input.description, quantity: input.quantity, actor });
      await this.audit.log(tx, { actor, propertyId: folio.propertyId, action: 'folio.charge', entity: 'folio_line', entityId: line.id, after: line });
      return line;
    });
  }

  /**
   * Ghi một dòng phát sinh trong transaction có sẵn (dùng chung cho lễ tân và Night Audit).
   * Người gọi phải đã khoá cơ sở. sourceKey chống ghi trùng khi chạy lại.
   * taxDate: ngày hoàn thành dịch vụ để lấy thuế suất, khi khác ngày ghi sổ (quyết toán quỹ phòng tháng trước).
   */
  async chargeTx(tx: Tx, a: { folioId: string; property: Property; department: DepartmentCode; gross: bigint; description: string; quantity?: number; sourceKey?: string; actor?: string; taxDate?: Date }) {
    const dep: DepartmentDef = DEPARTMENTS[a.department];
    const taxDate = a.taxDate ?? a.property.businessDate;
    // Phase 111: quy tắc thuế của bộ phận (cơ sở trước, rồi mặc định chuỗi) theo ngày kinh doanh; không có thì cách tính cũ
    const rule = await resolveTaxRuleTx(tx, a.property.id, a.department, taxDate);
    // 8% chỉ đến hết 31/12/2026 (NQ 204/2025): sau đó mức mặc định 8% của cơ sở tự về 10%
    const s = splitByRule(a.gross, a.quantity ?? 1, rule, { propertyScBp: a.property.serviceChargeBp, defaultVatBp: defaultVatBpOn(a.property.defaultVatBp, taxDate), department: dep });
    return tx.folioLine.create({
      data: {
        folioId: a.folioId,
        propertyId: a.property.id,
        businessDate: a.property.businessDate,
        type: FolioLineType.CHARGE,
        department: a.department,
        usaliDept: dep.usali,
        revenueAccount: s.revenueAccount,
        description: a.description,
        quantity: a.quantity ?? 1,
        net: s.net,
        serviceCharge: s.serviceCharge,
        vat: s.vat,
        gross: s.gross,
        serviceChargeBp: s.serviceChargeBp,
        vatBp: s.vatBp,
        excise: s.excise,
        exciseBp: s.exciseBp,
        levy: s.levy,
        vatOnServiceCharge: s.vatOnServiceCharge,
        taxRuleId: rule?.id ?? null,
        sourceKey: a.sourceKey,
        createdBy: a.actor,
      },
    });
  }

  /** Thu tiền (số dương) hoặc hoàn tiền (số âm) vào folio, ghi theo ngày kinh doanh hiện tại. */
  async pay(folioId: string, input: { method: PaymentMethod; amount?: string; reference?: string; agentId?: string; voucherCode?: string; isDeposit?: boolean; currency?: string; foreignAmount?: string; vndAmount?: string; reason?: string; cardScheme?: string; loyaltyVelocityOverride?: boolean }, actor?: string) {
    // Hoàn tiền cho khách, bằng hình thức nào cũng bắt buộc lý do (một người làm được, ca đêm chỉ có một lễ tân; được ghi nhật ký nhạy cảm)
    const negative = (input.amount ?? '').startsWith('-') || (input.foreignAmount ?? '').startsWith('-');
    if (negative && (input.reason ?? '').trim().length < 10) throw new BadRequestException('Hoàn tiền cần lý do tối thiểu 10 ký tự');
    if (input.currency && input.currency !== 'VND') {
      // Ngoại tệ: quy đổi VND theo tỷ giá của ngày kinh doanh (hoặc tỷ giá gần nhất trong 7 ngày trước)
      if (!FOREIGN_METHODS.includes(input.method)) throw new BadRequestException('Ngoại tệ chỉ nhận tiền mặt, thẻ hoặc chuyển khoản');
      const currency = input.currency;
      return this.prisma.$transaction(async (tx) => {
        const folio = await tx.folio.findUnique({ where: { id: folioId }, select: { propertyId: true } });
        if (!folio) throw new NotFoundException('Không có folio');
        const prop = await tx.property.findUniqueOrThrow({ where: { id: folio.propertyId } });
        const fx = await tx.exchangeRate.findFirst({ where: { currency, date: { lte: prop.businessDate, gte: toDbDate(addDays(fromDbDate(prop.businessDate), -7)) } }, orderBy: { date: 'desc' } });
        if (!fx) throw new ConflictException(`Chưa có tỷ giá ${currency} cho ngày ${fromDbDate(prop.businessDate)}: kế toán nhập tỷ giá trước`);
        const foreign = new Prisma.Decimal(input.foreignAmount ?? '0');
        if (foreign.isZero()) throw new BadRequestException('Số tiền phải khác 0');
        // Thẻ / chuyển khoản: ngân hàng quy đổi theo tỷ giá của họ; nhập số VND thực nhận để folio khớp sao kê
        let rate = fx.rate;
        let amount = BigInt(foreign.mul(fx.rate).toFixed(0, Prisma.Decimal.ROUND_HALF_UP));
        if (input.vndAmount !== undefined) {
          if (input.method === PaymentMethod.CASH) throw new BadRequestException('Tiền mặt ngoại tệ quy đổi theo tỷ giá ngày; số VND ngân hàng chỉ dùng cho thẻ, chuyển khoản');
          const vnd = BigInt(input.vndAmount);
          if (vnd === 0n || (vnd > 0n) !== foreign.isPositive()) throw new BadRequestException('Số VND thực nhận phải cùng dấu với số ngoại tệ');
          rate = new Prisma.Decimal(vnd.toString()).div(foreign).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
          const dev = rate.sub(fx.rate).abs().div(fx.rate);
          if (dev.gt(SETTLE_RATE_MAX_DEVIATION)) throw new BadRequestException(`Tỷ giá suy ra ${rate.toFixed(0)} lệch hơn 5% so với tỷ giá ngày ${fx.rate.toFixed(0)}: kiểm tra lại số tiền`);
          amount = vnd;
        }
        const ref = `${foreign.toFixed(2)} ${currency} × ${rate.toFixed(rate.isInteger() ? 0 : 2)}${input.vndAmount !== undefined ? ' (tỷ giá ngân hàng)' : ''}${input.reference ? ` · ${input.reference}` : ''}`;
        return this.payTx(tx, { folioId, method: input.method, amount, reference: ref, agentId: input.agentId, isDeposit: input.isDeposit, actor, reason: input.reason, cardScheme: input.cardScheme, fx: { currency, foreignAmount: foreign, exchangeRate: rate } });
      });
    }
    const amount = BigInt(input.amount ?? '0');
    if (amount === 0n) throw new BadRequestException('Số tiền phải khác 0');
    return this.prisma.$transaction((tx) => this.payTx(tx, { folioId, method: input.method, amount, reference: input.reference, agentId: input.agentId, voucherCode: input.voucherCode, isDeposit: input.isDeposit, actor, reason: input.reason, cardScheme: input.cardScheme, loyaltyVelocityOverride: input.loyaltyVelocityOverride }));
  }

  /** Ghi thanh toán trong transaction có sẵn: tự khoá chia sẻ cơ sở, chặn folio đã đóng. */
  async payTx(tx: Tx, a: { folioId: string; method: PaymentMethod; amount: bigint; reference?: string; agentId?: string; voucherCode?: string; isDeposit?: boolean; reversalOfId?: string; actor?: string; reason?: string; cardScheme?: string; loyaltyVelocityOverride?: boolean; fx?: { currency: string; foreignAmount: Prisma.Decimal; exchangeRate: Prisma.Decimal } }) {
    const folio = await tx.folio.findUnique({ where: { id: a.folioId }, include: { reservation: { select: { agentId: true, status: true } } } });
    if (!folio) throw new NotFoundException('Không có folio');
    const property = await lockPropertyShared(tx, folio.propertyId);
    if (folio.status === FolioStatus.CLOSED) throw new ConflictException('Folio đã đóng');
    if (a.amount < 0n && !a.reversalOfId && !NON_CASH_SETTLEMENTS.includes(a.method)) await this.checkRefundCap(tx, folio, a.amount);
    // Chuyển công nợ (city ledger): số tiền chuyển từ công nợ khách sang công nợ đối tác (TK 131 chi tiết theo đối tác)
    let agentId: string | null = null;
    if (a.method === PaymentMethod.CITY_LEDGER) {
      agentId = a.agentId ?? folio.reservation?.agentId ?? null;
      if (!agentId) throw new BadRequestException('Chuyển công nợ cần chọn đối tác');
      const agent = await tx.salesAgent.findUnique({ where: { id: agentId } });
      if (!agent?.isActive) throw new BadRequestException('Đối tác không tồn tại hoặc đã ngừng');
    } else if (a.agentId) throw new BadRequestException('Chỉ chọn đối tác khi chuyển công nợ');
    if (a.isDeposit) {
      const st = folio.reservation?.status;
      if (st !== 'CONFIRMED' && st !== 'TENTATIVE') throw new BadRequestException('Đặt cọc chỉ ghi cho đặt phòng chưa nhận phòng');
      if (a.amount <= 0n) throw new BadRequestException('Tiền cọc phải lớn hơn 0; hoàn cọc ghi số âm không đánh dấu cọc');
    }
    // Phiếu quà tặng: khoá phiếu, kiểm tra hiệu lực và số dư trước khi ghi
    const voucherId = a.method === PaymentMethod.GIFT_VOUCHER ? await checkVoucherTx(tx, { amount: a.amount, voucherCode: a.voucherCode, reversalOfId: a.reversalOfId, businessDate: property.businessDate, propertyId: property.id }) : null;
    if (a.isDeposit && voucherId) throw new BadRequestException('Không nhận cọc bằng phiếu quà tặng');
    // Phase 131: điểm thưởng: khoá ví, trừ theo lô sắp hết hạn trước
    if (a.method === PaymentMethod.LOYALTY && a.isDeposit) throw new BadRequestException('Không nhận cọc bằng điểm thưởng');
    const loyalty = a.method === PaymentMethod.LOYALTY ? await checkLoyaltyTx(tx, { folioId: a.folioId, amount: a.amount, reversalOfId: a.reversalOfId, businessDate: property.businessDate, velocityOverride: a.loyaltyVelocityOverride }) : null;
    if (a.cardScheme && a.method !== PaymentMethod.CARD) throw new BadRequestException('Loại thẻ chỉ ghi cho thanh toán thẻ');
    // Phase 58: phí cà thẻ ước tính (folio vẫn ghi đủ số khách trả); phí thực đối soát theo sao kê ở card_settlements
    const mdrFeeEstimate = a.method === PaymentMethod.CARD && a.amount > 0n ? mdrEstimate(a.amount, a.cardScheme) : null;
    const p = await tx.payment.create({ data: { cardScheme: a.cardScheme ?? null, mdrFeeEstimate, folioId: a.folioId, propertyId: property.id, businessDate: property.businessDate, method: a.method, amount: a.amount, reference: a.reference ?? (a.voucherCode && !a.reversalOfId ? `Phiếu ${a.voucherCode.trim().toUpperCase()}` : loyalty && !a.reversalOfId ? `Điểm thưởng: ${loyalty.parts.reduce((s, x) => s + x.points, 0n).toString()} điểm` : undefined), agentId, isDeposit: a.isDeposit ?? false, reversalOfId: a.reversalOfId, createdBy: a.actor, ...(a.fx ? { currency: a.fx.currency, foreignAmount: a.fx.foreignAmount, exchangeRate: a.fx.exchangeRate } : {}) } });
    await syncArInvoiceTx(tx, p, a.actor);
    if (voucherId) await applyVoucherTx(tx, voucherId, p, a.actor);
    if (loyalty) await applyLoyaltyTx(tx, loyalty, p);
    if (loyalty?.velocityOverride) await this.audit.log(tx, { actor: a.actor, propertyId: property.id, action: 'loyalty.velocity_override', entity: 'payment', entityId: p.id, after: { cap: loyalty.velocityOverride, amount: a.amount, reason: a.reason?.trim() }, sensitive: true });
    await this.audit.log(tx, { actor: a.actor, propertyId: property.id, action: a.reversalOfId ? 'folio.payment_reversal' : a.isDeposit ? 'folio.deposit' : a.amount > 0n ? 'folio.payment' : 'folio.refund', entity: 'payment', entityId: p.id, after: a.reason ? { ...p, reason: a.reason.trim() } : p, sensitive: a.amount < 0n });
    // Đặt phòng chờ xác nhận nhận được tiền (cọc tay, VietQR) thì tự xác nhận
    if (folio.reservationId && folio.reservation?.status === 'TENTATIVE' && a.amount > 0n && !a.reversalOfId) await confirmTentativeOnPaymentTx(tx, folio.reservationId, this.audit, a.actor ?? 'system', p.id);
    return p;
  }

  /**
   * Hoàn tiền (khoản âm không phải huỷ một khoản thu cụ thể) không vượt số tiền thật folio đã nhận.
   * Số được hoàn = mọi khoản tiền thật của folio (thu, huỷ thu, hoàn trước đó) cộng lại; không tính chuyển công nợ, phiếu quà tặng, điểm thưởng
   * vì đó không phải tiền khách đã trả. Khoá dòng folio để hai lệnh hoàn cùng lúc không cùng lọt.
   * Folio điều chỉnh sau trả phòng: folio gốc đã đóng nên tiền nằm ở các folio khác của cùng đặt phòng; trần tính trên cả đặt phòng.
   */
  private async checkRefundCap(tx: Tx, folio: { id: string; reservationId: string | null; adjustmentReason: string | null }, amount: bigint) {
    const wide = !!folio.adjustmentReason && !!folio.reservationId;
    if (wide) await tx.$queryRaw`SELECT id FROM folios WHERE reservation_id = ${folio.reservationId}::uuid ORDER BY id FOR UPDATE`;
    else await tx.$queryRaw`SELECT id FROM folios WHERE id = ${folio.id}::uuid FOR UPDATE`;
    const got = await tx.payment.aggregate({ where: { ...(wide ? { folio: { reservationId: folio.reservationId } } : { folioId: folio.id }), method: { notIn: NON_CASH_SETTLEMENTS } }, _sum: { amount: true } });
    const left = got._sum.amount ?? 0n;
    if (left + amount < 0n) {
      const fmt = (n: bigint) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
      throw new ConflictException(left > 0n ? `Chỉ còn hoàn được ${fmt(left)} đ: ${wide ? 'đặt phòng' : 'folio'} này đã thu ${fmt(left)} đ sau khi trừ các khoản đã huỷ và đã hoàn` : `Không hoàn được: ${wide ? 'đặt phòng' : 'folio'} này chưa thu khoản tiền nào còn hoàn được. Hoàn ở đúng folio đã thu tiền`);
    }
  }

  /**
   * Phase 34: khép số dư lẻ do chênh lệch tỷ giá (tỷ giá OTA / ngày đặt khác tỷ giá ngân hàng thanh toán) về 0.
   * Chỉ cho folio có thanh toán ngoại tệ hoặc đặt phòng khai báo tiền tệ gốc, số dư trong ngưỡng FX_ADJUST_MAX_VND.
   * Khách trả thiếu: dòng âm TK 635 (Nợ 635 / Có 131). Khách trả thừa: dòng dương TK 515 (Nợ 131 / Có 515).
   * Không VAT, không phí phục vụ, không vào doanh thu bán hàng, không lên hoá đơn.
   */
  async fxAdjust(folioId: string, reason: string, actor?: string) {
    return this.prisma.$transaction(async (tx) => {
      const folio = await tx.folio.findUnique({ where: { id: folioId }, include: { reservation: { select: { code: true, sourceCurrency: true } } } });
      if (!folio) throw new NotFoundException('Không có folio');
      const property = await lockPropertyShared(tx, folio.propertyId);
      if (folio.status === FolioStatus.CLOSED) throw new ConflictException('Folio đã đóng');
      const foreignPaid = await tx.payment.count({ where: { folioId, currency: { not: 'VND' } } });
      if (!foreignPaid && !folio.reservation?.sourceCurrency) throw new BadRequestException('Folio không có thanh toán ngoại tệ và đặt phòng không khai tiền tệ gốc: không phải chênh lệch tỷ giá');
      const balance = await this.balanceTx(tx, folioId);
      if (balance === 0n) throw new BadRequestException('Folio đã cân, không có chênh lệch');
      const max = fxAdjustMax();
      const abs = balance < 0n ? -balance : balance;
      if (abs > max) throw new ConflictException(`Chênh lệch ${abs.toLocaleString('vi-VN')} ₫ vượt ngưỡng ${max.toLocaleString('vi-VN')} ₫: kiểm tra lại thanh toán, không khép bằng tỷ giá`);
      const gross = -balance; // khách trả thiếu (balance > 0) → dòng âm (lỗ); trả thừa → dòng dương (lãi)
      const gain = gross > 0n;
      const line = await tx.folioLine.create({
        data: {
          folioId,
          propertyId: property.id,
          businessDate: property.businessDate,
          type: FolioLineType.ADJUSTMENT,
          department: 'FX_GAIN_LOSS',
          usaliDept: DEPARTMENTS.FX_GAIN_LOSS.usali,
          revenueAccount: gain ? FX_GAIN_ACCOUNT : FX_LOSS_ACCOUNT,
          description: `${gain ? 'Lãi' : 'Lỗ'} chênh lệch tỷ giá${folio.reservation?.sourceCurrency ? ` (${folio.reservation.sourceCurrency})` : ''}: ${reason.trim()}`,
          net: gross,
          serviceCharge: 0n,
          vat: 0n,
          gross,
          serviceChargeBp: 0,
          vatBp: 0,
          createdBy: actor,
        },
      });
      await this.audit.log(tx, { actor, propertyId: property.id, action: 'folio.fx_adjust', entity: 'folio_line', entityId: line.id, before: { folioId, balance: balance.toString() }, after: { gross: gross.toString(), account: line.revenueAccount, reason: reason.trim(), reservation: folio.reservation?.code ?? null }, sensitive: true });
      return { line, balance: '0' };
    });
  }

  /** Số dư còn phải thu của folio (tổng phát sinh trừ đã thu). */
  async balanceTx(tx: Tx, folioId: string) {
    const [l, p] = await Promise.all([
      tx.folioLine.aggregate({ where: { folioId }, _sum: { gross: true } }),
      tx.payment.aggregate({ where: { folioId }, _sum: { amount: true } }),
    ]);
    return (l._sum.gross ?? 0n) - (p._sum.amount ?? 0n);
  }

  async rebate(lineId: string, reason: string, amount?: string, actor?: string) {
    return this.prisma.$transaction((tx) => this.rebateTx(tx, lineId, reason, amount, actor));
  }

  /** Giảm trừ trong transaction có sẵn (dùng khi mở lại bill nhà hàng). */
  async rebateTx(tx: Tx, lineId: string, reason: string, amount?: string, actor?: string) {
    {
      // Phase 179: khoá dòng gốc: giảm trừ / huỷ đồng thời không vượt quá phần còn lại
      await tx.$queryRaw`SELECT id FROM folio_lines WHERE id = ${lineId}::uuid FOR UPDATE`;
      const orig = await tx.folioLine.findUnique({ where: { id: lineId }, include: { folio: true } });
      if (!orig) throw new NotFoundException('Không có dòng folio');
      const property = await lockPropertyShared(tx, orig.propertyId);
      if (orig.type !== FolioLineType.CHARGE) throw new BadRequestException('Chỉ giảm trừ được dòng phát sinh gốc');
      if (orig.folio.status === FolioStatus.CLOSED) throw new ConflictException('Folio đã đóng');
      const already = await tx.folioLine.aggregate({ where: { reversalOfId: orig.id }, _sum: { gross: true } });
      const remaining = orig.gross + (already._sum.gross ?? 0n); // các dòng giảm trừ mang số âm
      const want = amount !== undefined ? BigInt(amount) : remaining;
      if (want <= 0n || want > remaining) throw new BadRequestException(`Số tiền giảm trừ phải trong khoảng 1–${remaining}`);
      // Phase 111: dòng có quy tắc thuế (TTĐB, phí thu hộ…) giảm theo đúng tỷ lệ các phần còn lại; dòng thường tính như cũ
      const s = orig.taxRuleId ? splitLike(-want, await remainingOfTx(tx, orig)) : { ...splitInclusive(-want, { serviceChargeBp: orig.serviceChargeBp, vatBp: orig.vatBp }), excise: 0n, levy: 0n };
      const audited = orig.nightAuditId !== null;
      const line = await tx.folioLine.create({
        data: {
          folioId: orig.folioId,
          propertyId: orig.propertyId,
          businessDate: property.businessDate,
          type: audited ? FolioLineType.ADJUSTMENT : FolioLineType.REBATE,
          department: orig.department,
          usaliDept: orig.usaliDept,
          revenueAccount: orig.revenueAccount,
          description: `${audited ? 'Điều chỉnh' : 'Giảm trừ'}: ${orig.description} · ${reason}`,
          quantity: 1,
          net: s.net,
          serviceCharge: s.serviceCharge,
          vat: s.vat,
          gross: s.gross,
          serviceChargeBp: orig.serviceChargeBp,
          vatBp: orig.vatBp,
          excise: s.excise,
          exciseBp: orig.exciseBp,
          levy: s.levy,
          vatOnServiceCharge: orig.vatOnServiceCharge,
          taxRuleId: orig.taxRuleId,
          reversalOfId: orig.id,
          createdBy: actor,
        },
      });
      await this.audit.log(tx, { actor, propertyId: orig.propertyId, action: audited ? 'folio.adjustment' : 'folio.rebate', entity: 'folio_line', entityId: line.id, before: { lineId: orig.id, gross: orig.gross }, after: { gross: line.gross, reason }, sensitive: true });
      return line;
    }
  }

  /**
   * Folio điều chỉnh sau trả phòng (25/12/2026): ghi phần chênh cho đặt phòng đã trả phòng mà không mở lại folio cũ.
   * Chỉ đặt phòng CHECKED_OUT, lý do bắt buộc, nhật ký nhạy cảm. Dòng và khoản thu ghi theo ngày kinh doanh hiện tại,
   * vào sổ ở kiểm toán đêm như mọi dòng khác. Đóng folio này không xuất hoá đơn điện tử mới.
   */
  async openAdjustmentFolio(reservationId: string, reason: string, actor?: string) {
    const why = reason.trim();
    if (why.length < 10) throw new BadRequestException('Lý do tối thiểu 10 ký tự');
    return this.prisma.$transaction(async (tx) => {
      const res = await tx.reservation.findUnique({ where: { id: reservationId }, select: { id: true, code: true, propertyId: true, status: true } });
      if (!res) throw new NotFoundException('Không có đặt phòng');
      await lockPropertyShared(tx, res.propertyId);
      if (res.status !== 'CHECKED_OUT') throw new ConflictException('Folio điều chỉnh chỉ mở cho đặt phòng đã trả phòng; đặt phòng còn mở thì ghi thẳng vào folio của khách');
      const f = await tx.folio.create({ data: { propertyId: res.propertyId, reservationId: res.id, label: 'Điều chỉnh sau trả phòng', adjustmentReason: why } });
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'folio.adjustment_open', entity: 'folio', entityId: f.id, after: { reservationId: res.id, code: res.code, reason: why }, sensitive: true });
      return f;
    });
  }

  /**
   * Dòng trên folio điều chỉnh: dương = thu thêm, âm = giảm (loại ADJUSTMENT). Chia phí, thuế theo quy tắc của bộ phận.
   * Thuế suất theo ngày khách dùng dịch vụ (kỳ ở tháng 12/2026 vẫn 8% dù ghi trong tháng 1/2027), doanh thu vẫn ghi vào
   * ngày kinh doanh hiện tại vì các ngày cũ đã chốt sổ.
   */
  async adjustmentCharge(folioId: string, input: { department: string; gross: string; description: string; serviceDate?: string }, actor?: string) {
    if (!isDepartment(input.department) || SYSTEM_DEPARTMENTS.includes(input.department)) throw new BadRequestException('Bộ phận không hợp lệ');
    const gross = BigInt(input.gross);
    if (gross === 0n) throw new BadRequestException('Số tiền phải khác 0');
    return this.prisma.$transaction(async (tx) => {
      const folio = await tx.folio.findUnique({ where: { id: folioId }, include: { reservation: { select: { checkIn: true, checkOut: true } } } });
      if (!folio) throw new NotFoundException('Không có folio');
      const property = await lockPropertyShared(tx, folio.propertyId);
      if (!folio.adjustmentReason) throw new ConflictException('Chỉ ghi dòng điều chỉnh vào folio điều chỉnh sau trả phòng');
      if ((await lockFoliosTx(tx, [folioId])).get(folioId) === FolioStatus.CLOSED) throw new ConflictException('Folio đã đóng');
      const department = input.department as DepartmentCode;
      const dep: DepartmentDef = DEPARTMENTS[department];
      const taxDate = adjustmentTaxDate(folio.reservation, property.businessDate, input.serviceDate);
      const rule = await resolveTaxRuleTx(tx, property.id, department, taxDate);
      const abs = gross < 0n ? -gross : gross;
      const s = splitByRule(abs, 1, rule, { propertyScBp: property.serviceChargeBp, defaultVatBp: defaultVatBpOn(property.defaultVatBp, taxDate), department: dep });
      const sign = gross < 0n ? -1n : 1n;
      const line = await tx.folioLine.create({
        data: {
          folioId, propertyId: property.id, businessDate: property.businessDate,
          type: gross < 0n ? FolioLineType.ADJUSTMENT : FolioLineType.CHARGE,
          department, usaliDept: dep.usali, revenueAccount: s.revenueAccount,
          description: `Điều chỉnh sau trả phòng: ${input.description.trim()}`, quantity: 1,
          net: s.net * sign, serviceCharge: s.serviceCharge * sign, vat: s.vat * sign, gross: s.gross * sign,
          serviceChargeBp: s.serviceChargeBp, vatBp: s.vatBp, excise: s.excise * sign, exciseBp: s.exciseBp, levy: s.levy * sign,
          vatOnServiceCharge: s.vatOnServiceCharge, taxRuleId: rule?.id ?? null, createdBy: actor,
        },
      });
      await this.audit.log(tx, { actor, propertyId: property.id, action: 'folio.adjustment_line', entity: 'folio_line', entityId: line.id, after: { folioId, gross: line.gross, description: line.description, reason: folio.adjustmentReason, serviceDate: fromDbDate(taxDate), vatBp: line.vatBp }, sensitive: true });
      return line;
    });
  }

  /** Đóng folio điều chỉnh khi số dư bằng 0. Không đặt closedAt nên không tự xuất hoá đơn điện tử. */
  async closeAdjustmentFolio(folioId: string, actor?: string) {
    return this.prisma.$transaction(async (tx) => {
      const f = await tx.folio.findUnique({ where: { id: folioId } });
      if (!f) throw new NotFoundException('Không có folio');
      await lockPropertyShared(tx, f.propertyId);
      if (!f.adjustmentReason) throw new ConflictException('Không phải folio điều chỉnh');
      if ((await lockFoliosTx(tx, [folioId])).get(folioId) === FolioStatus.CLOSED) throw new ConflictException('Folio đã đóng');
      const bal = await this.balanceTx(tx, folioId);
      if (bal !== 0n) throw new ConflictException(`Folio còn số dư ${bal} VND`);
      const c = await tx.folio.update({ where: { id: folioId }, data: { status: FolioStatus.CLOSED } });
      await this.audit.log(tx, { actor, propertyId: f.propertyId, action: 'folio.adjustment_close', entity: 'folio', entityId: folioId, sensitive: true });
      return c;
    });
  }

  /** Đóng folio vãng lai (spa, nhà hàng) khi đã thu đủ. Folio của đặt phòng đóng lúc trả phòng. */
  async close(folioId: string, actor?: string) {
    return this.prisma.$transaction(async (tx) => {
      const f = await tx.folio.findUnique({ where: { id: folioId } });
      if (!f) throw new NotFoundException('Không có folio');
      await lockPropertyShared(tx, f.propertyId);
      if (f.reservationId) throw new ConflictException('Folio của đặt phòng đóng khi trả phòng');
      if ((await lockFoliosTx(tx, [folioId])).get(folioId) === FolioStatus.CLOSED) throw new ConflictException('Folio đã đóng');
      const bal = await this.balanceTx(tx, folioId);
      if (bal !== 0n) throw new ConflictException(`Folio còn số dư ${bal} VND`);
      const c = await tx.folio.update({ where: { id: folioId }, data: { status: FolioStatus.CLOSED, closedAt: new Date() } });
      await this.audit.log(tx, { actor, propertyId: f.propertyId, action: 'folio.close', entity: 'folio', entityId: folioId });
      return c;
    });
  }

  async get(folioId: string) {
    const f = await this.prisma.folio.findUnique({ where: { id: folioId }, include: { lines: { orderBy: { createdAt: 'asc' } }, payments: { orderBy: { createdAt: 'asc' } } } });
    if (!f) throw new NotFoundException('Không có folio');
    const sum = (k: 'net' | 'serviceCharge' | 'excise' | 'levy' | 'vat' | 'gross') => f.lines.reduce((a, l) => a + l[k], 0n);
    const paid = f.payments.reduce((a, p) => a + p.amount, 0n);
    // dòng bị huỷ / chuyển hết: tổng các dòng âm trỏ về nó bằng đúng số gốc
    const rev = new Map<string, bigint>();
    for (const l of f.lines) if (l.reversalOfId) rev.set(l.reversalOfId, (rev.get(l.reversalOfId) ?? 0n) + l.gross);
    const prev = new Map<string, bigint>();
    for (const p of f.payments) if (p.reversalOfId) prev.set(p.reversalOfId, (prev.get(p.reversalOfId) ?? 0n) + p.amount);
    const lines = f.lines.map((l) => ({ ...l, cancelled: l.type === FolioLineType.CHARGE && (rev.get(l.id) ?? 0n) + l.gross === 0n }));
    const payments = f.payments.map((p) => ({ ...p, cancelled: !p.reversalOfId && (prev.get(p.id) ?? 0n) + p.amount === 0n }));
    const inv = await this.prisma.eInvoice.findMany({ where: { folioId }, select: { kind: true, status: true, template: true, symbol: true, number: true, issuedAt: true, lookupCode: true, lookupUrl: true }, orderBy: { createdAt: 'asc' } });
    const lastIssued = [...inv].reverse().find((i) => i.status === 'ISSUED');
    // Bản in folio giao khách: mã tra cứu hoá đơn đã xuất, đơn vị nhận công nợ (khoản chuyển công nợ còn hiệu lực gần nhất)
    const cl = [...payments].reverse().find((p) => p.method === PaymentMethod.CITY_LEDGER && p.agentId && !p.reversalOfId && !p.cancelled);
    const billTo = cl?.agentId ? await this.prisma.salesAgent.findUnique({ where: { id: cl.agentId }, select: { name: true, taxCode: true, address: true } }) : null;
    return {
      ...f, lines, payments,
      einvoice: { ...einvoiceState(inv), einvoiceLookupCode: lastIssued?.lookupCode ?? null, einvoiceLookupUrl: lastIssued?.lookupUrl ?? null },
      billTo,
      // net + serviceCharge + excise (TTĐB) + levy (phí thu hộ) + vat = gross
      totals: { net: sum('net'), serviceCharge: sum('serviceCharge'), excise: sum('excise'), levy: sum('levy'), vat: sum('vat'), gross: sum('gross'), paid, balance: sum('gross') - paid },
    };
  }

  /**
   * Nhật ký in folio giao khách: mỗi lần in ghi một dòng audit (ai, lúc nào, ngôn ngữ, folio đã chốt hay chưa).
   * Bản chốt (folio đã đóng hoặc khách đã trả phòng) in từ lần thứ hai trở đi là "bản in lại".
   */
  private async folioFinal(folioId: string) {
    const f = await this.prisma.folio.findUnique({ where: { id: folioId }, select: { propertyId: true, status: true, reservation: { select: { status: true } } } });
    if (!f) throw new NotFoundException('Không có folio');
    return { propertyId: f.propertyId, final: f.status === FolioStatus.CLOSED || f.reservation?.status === 'CHECKED_OUT' };
  }

  async prints(folioId: string) {
    const { final } = await this.folioFinal(folioId);
    const where = { entity: 'folio', entityId: folioId, action: 'folio.print', after: { path: ['final'], equals: true } } satisfies Prisma.AuditLogWhereInput;
    const [finalPrints, last] = await Promise.all([this.prisma.auditLog.count({ where }), this.prisma.auditLog.findFirst({ where, orderBy: { at: 'desc' }, select: { at: true, actor: true } })]);
    return { final, finalPrints, last };
  }

  async recordPrint(folioId: string, lang: string | undefined, actor?: string) {
    const { propertyId, final } = await this.folioFinal(folioId);
    const lg = lang === 'vi' || lang === 'en' || lang === 'both' ? lang : 'vi';
    await this.audit.log(this.prisma, { actor, propertyId, action: 'folio.print', entity: 'folio', entityId: folioId, after: { final, lang: lg } });
    return this.prints(folioId);
  }

  /**
   * Huỷ (void) một dòng phát sinh trong ngày, trước Night Audit: ghi dòng REBATE âm đúng bằng phần còn lại, có lý do.
   * Dòng đã chốt Night Audit thì dùng giảm trừ / điều chỉnh của kế toán.
   */
  async voidLine(lineId: string, reason: string, actor?: string) {
    const l = await this.prisma.folioLine.findUnique({ where: { id: lineId } });
    if (!l) throw new NotFoundException('Không có dòng folio');
    if (l.nightAuditId) throw new ConflictException('Dòng đã chốt Night Audit: dùng giảm trừ / điều chỉnh của kế toán');
    return this.rebate(lineId, `Huỷ: ${reason}`, undefined, actor);
  }

  /** Huỷ một khoản thu trong ngày (trước Night Audit): ghi khoản âm trỏ về khoản gốc. */
  async voidPayment(folioId: string, paymentId: string, reason: string, actor?: string) {
    return this.prisma.$transaction(async (tx) => {
      // Phase 179: khoá khoản thu gốc: hai người bấm huỷ cùng lúc không ghi hai dòng hoàn
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const p = await tx.payment.findUnique({ where: { id: paymentId } });
      if (!p || p.folioId !== folioId) throw new NotFoundException('Không có khoản thu này trong folio');
      if (p.reversalOfId) throw new BadRequestException('Không huỷ được dòng huỷ / chuyển');
      if (p.nightAuditId) throw new ConflictException('Khoản thu đã chốt Night Audit: ghi hoàn tiền (số âm) thay cho huỷ');
      const done = await tx.payment.aggregate({ where: { reversalOfId: p.id }, _sum: { amount: true } });
      if ((done._sum.amount ?? 0n) + p.amount === 0n) throw new ConflictException('Khoản thu đã huỷ trước đó');
      return this.payTx(tx, { folioId, method: p.method, amount: -(p.amount + (done._sum.amount ?? 0n)), reference: `Huỷ thu: ${reason}`, agentId: p.agentId ?? undefined, reversalOfId: p.id, actor });
    });
  }

  /**
   * Chuyển dòng phát sinh / khoản thu sang folio khác cùng cơ sở.
   * Chưa chốt Night Audit: đổi folio của dòng (giữ nguyên dòng). Đã chốt: dòng âm ở folio nguồn + dòng dương ở folio đích
   * cùng ngày kinh doanh hiện tại, nên doanh thu không đổi.
   */
  async transfer(folioId: string, input: { toFolioId: string; lineIds?: string[]; paymentIds?: string[]; reason?: string }, actor?: string) {
    const lineIds = input.lineIds ?? [];
    const paymentIds = input.paymentIds ?? [];
    if (!lineIds.length && !paymentIds.length) throw new BadRequestException('Chọn ít nhất một dòng để chuyển');
    if (input.toFolioId === folioId) throw new BadRequestException('Folio đích trùng folio nguồn');
    return this.prisma.$transaction(async (tx) => {
      const [src, dst] = await Promise.all([tx.folio.findUnique({ where: { id: folioId } }), tx.folio.findUnique({ where: { id: input.toFolioId }, include: { reservation: { select: { code: true } } } })]);
      if (!src || !dst) throw new NotFoundException('Không có folio');
      if (src.propertyId !== dst.propertyId) throw new BadRequestException('Chỉ chuyển giữa các folio cùng cơ sở');
      const property = await lockPropertyShared(tx, src.propertyId);
      // Phase 179: khoá hai folio và các dòng được chuyển (chuyển đồng thời không nhân đôi, không chuyển vào folio vừa đóng)
      const st = await lockFoliosTx(tx, [src.id, dst.id]);
      if (st.get(src.id) === FolioStatus.CLOSED || st.get(dst.id) === FolioStatus.CLOSED) throw new ConflictException('Folio đã đóng');
      if (lineIds.length) await tx.$queryRaw`SELECT id FROM folio_lines WHERE id = ANY(${lineIds}::uuid[]) ORDER BY id FOR UPDATE`;
      if (paymentIds.length) await tx.$queryRaw`SELECT id FROM payments WHERE id = ANY(${paymentIds}::uuid[]) ORDER BY id FOR UPDATE`;
      const note = (d: string) => `${d}${input.reason ? ` · ${input.reason}` : ''}`;
      let moved = 0;
      let reposted = 0;
      const lines = await tx.folioLine.findMany({ where: { id: { in: lineIds } } });
      if (lines.length !== lineIds.length || lines.some((l) => l.folioId !== folioId)) throw new BadRequestException('Có dòng không thuộc folio nguồn');
      for (const l of lines) {
        if (l.type !== FolioLineType.CHARGE) throw new BadRequestException('Chỉ chuyển dòng phát sinh gốc');
        const back = await tx.folioLine.aggregate({ where: { reversalOfId: l.id }, _sum: { gross: true } });
        const remain = l.gross + (back._sum.gross ?? 0n);
        if (remain <= 0n) throw new ConflictException(`Dòng "${l.description}" đã huỷ hoặc chuyển`);
        if (!l.nightAuditId && remain === l.gross) {
          await tx.folioLine.update({ where: { id: l.id }, data: { folioId: dst.id } });
          moved++;
          continue;
        }
        const rest = l.taxRuleId ? await remainingOfTx(tx, l) : null;
        const neg = rest ? splitLike(-remain, rest) : { ...splitInclusive(-remain, { serviceChargeBp: l.serviceChargeBp, vatBp: l.vatBp }), excise: 0n, levy: 0n };
        const pos = rest ? splitLike(remain, rest) : { ...splitInclusive(remain, { serviceChargeBp: l.serviceChargeBp, vatBp: l.vatBp }), excise: 0n, levy: 0n };
        const base = { propertyId: l.propertyId, businessDate: property.businessDate, department: l.department, usaliDept: l.usaliDept, revenueAccount: l.revenueAccount, quantity: l.quantity, serviceChargeBp: l.serviceChargeBp, vatBp: l.vatBp, exciseBp: l.exciseBp, vatOnServiceCharge: l.vatOnServiceCharge, taxRuleId: l.taxRuleId, createdBy: actor };
        await tx.folioLine.create({ data: { ...base, folioId, type: FolioLineType.TRANSFER, reversalOfId: l.id, description: note(`Chuyển sang folio ${dst.label}${dst.reservation ? ` (${dst.reservation.code})` : ''}: ${l.description}`), net: neg.net, serviceCharge: neg.serviceCharge, vat: neg.vat, excise: neg.excise, levy: neg.levy, gross: neg.gross } });
        await tx.folioLine.create({ data: { ...base, folioId: dst.id, type: FolioLineType.CHARGE, description: note(`Chuyển từ folio ${src.label}: ${l.description}`), net: pos.net, serviceCharge: pos.serviceCharge, vat: pos.vat, excise: pos.excise, levy: pos.levy, gross: pos.gross } });
        reposted++;
      }
      const pays = await tx.payment.findMany({ where: { id: { in: paymentIds } }, include: { cardSettlement: true } });
      if (pays.length !== paymentIds.length || pays.some((p) => p.folioId !== folioId)) throw new BadRequestException('Có khoản thu không thuộc folio nguồn');
      for (const p of pays) {
        if (p.reversalOfId) throw new BadRequestException('Không chuyển dòng huỷ / chuyển');
        if (p.method === PaymentMethod.CITY_LEDGER) throw new BadRequestException('Khoản chuyển công nợ không chuyển folio được: huỷ rồi chuyển công nợ lại ở folio đích');
        const back = await tx.payment.aggregate({ where: { reversalOfId: p.id }, _sum: { amount: true } });
        const remain = p.amount + (back._sum.amount ?? 0n);
        if (remain === 0n) throw new ConflictException('Khoản thu đã huỷ hoặc chuyển');
        if (!p.nightAuditId && remain === p.amount) {
          await tx.payment.update({ where: { id: p.id }, data: { folioId: dst.id } });
          moved++;
          continue;
        }
        const base = { propertyId: p.propertyId, businessDate: property.businessDate, method: p.method, agentId: p.agentId, createdBy: actor };
        const out = await tx.payment.create({ data: { ...base, folioId, amount: -remain, reversalOfId: p.id, reference: note(`Chuyển sang folio ${dst.label}`) } });
        const into = await tx.payment.create({ data: { ...base, folioId: dst.id, amount: remain, reference: note(`Chuyển từ folio ${src.label}${p.reference ? `: ${p.reference}` : ''}`) } });
        // tiền thẻ, ví đã về ngân hàng: cặp dòng chuyển folio không phải tiền mới, đánh dấu đã đối soát để kế toán không ghi lần hai
        if (p.cardSettlement) {
          const done = { propertyId: p.propertyId, mdrFee: 0n, settledOn: property.businessDate, bankRef: p.cardSettlement.bankRef, createdBy: actor ?? 'system' };
          await tx.cardSettlement.createMany({ data: [{ ...done, paymentId: out.id, gross: -remain, netSettled: -remain }, { ...done, paymentId: into.id, gross: remain, netSettled: remain }] });
        }
        reposted++;
      }
      await this.audit.log(tx, { actor, propertyId: src.propertyId, action: 'folio.transfer', entity: 'folio', entityId: folioId, after: { toFolioId: dst.id, lineIds, paymentIds, moved, reposted, reason: input.reason } });
      return { moved, reposted };
    });
  }
}

/**
 * Tình trạng hoá đơn điện tử của folio (Phase 18), suy ra từ bảng einvoices (mỗi folio chỉ một hoá đơn gốc: chỉ mục einvoices_one_original).
 * NOT_ISSUED: chưa có hoá đơn có mã (kể cả đang chờ / lỗi gửi); ISSUED: hoá đơn gốc đã có mã; ADJUSTED: đã có hoá đơn điều chỉnh / thay thế;
 * CANCELLED: hoá đơn gốc bị thay thế mà chưa có hoá đơn thay thế được cấp mã.
 */
export function einvoiceState(inv: { kind: string; status: string; template: string; symbol: string; number: number | null; issuedAt: Date | null }[]) {
  const orig = inv.find((i) => i.kind === 'ORIGINAL');
  const issuedFix = inv.filter((i) => i.kind !== 'ORIGINAL' && i.status === 'ISSUED');
  const last = [...inv].reverse().find((i) => i.status === 'ISSUED') ?? null;
  const status = !orig || (orig.status !== 'ISSUED' && orig.status !== 'REPLACED') ? 'NOT_ISSUED' : issuedFix.length ? 'ADJUSTED' : orig.status === 'REPLACED' ? 'CANCELLED' : 'ISSUED';
  return {
    einvoiceStatus: status as 'NOT_ISSUED' | 'ISSUED' | 'ADJUSTED' | 'CANCELLED',
    pending: inv.some((i) => i.status === 'PENDING'),
    einvoiceSerial: last ? `${last.template}${last.symbol}` : null,
    einvoiceNumber: last?.number ?? null,
    einvoiceIssuedAt: last?.issuedAt?.toISOString() ?? null,
  };
}

