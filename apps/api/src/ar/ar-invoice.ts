import { BadRequestException, ConflictException } from '@nestjs/common';
import { ArInvoiceStatus, PaymentMethod, Prisma, type Payment } from '@lc/db';
import { addDays, daysPastDue, foreignOf, fromDbDate, shouldCreditHold, toDbDate, type IsoDate } from '@lc/shared';
import { decStr, fxRateOnTx } from './ar-fx';
import type { Tx } from '../prisma/prisma.service';

/** Số chứng từ công nợ theo tháng: CLyymm-0001 (hoá đơn công nợ). Khoá tư vấn chống trùng số. */
export async function nextArNo(tx: Tx, prefix: string, date: IsoDate) {
  const ym = date.slice(2, 4) + date.slice(5, 7);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'ar:' + prefix + ':' + ym}))`;
  const like = `${prefix}${ym}-`;
  const last = await tx.arInvoice.findFirst({ where: { invoiceNo: { startsWith: like } }, orderBy: { invoiceNo: 'desc' } });
  const n = last ? Number(last.invoiceNo.slice(like.length)) || 0 : 0;
  return `${like}${String(n + 1).padStart(4, '0')}`;
}

/** Số còn phải thu của một hoá đơn: số tiền trừ các lần cấn trừ còn hiệu lực. */
export async function invoiceOpenTx(tx: Tx, invoiceId: string, amount: bigint) {
  const a = await tx.arAllocation.aggregate({ where: { invoiceId, unappliedAt: null }, _sum: { amount: true } });
  return amount - (a._sum.amount ?? 0n);
}

/** Dư nợ hiện tại của đối tác theo hoá đơn công nợ (chưa trừ phiếu thu chưa cấn trừ). */
export async function agentOutstandingTx(tx: Tx, agentId: string) {
  const [inv, alloc] = await Promise.all([
    tx.arInvoice.aggregate({ where: { agentId, status: { not: ArInvoiceStatus.VOID } }, _sum: { amount: true } }),
    tx.arAllocation.aggregate({ where: { unappliedAt: null, invoice: { agentId, status: { not: ArInvoiceStatus.VOID } } }, _sum: { amount: true } }),
  ]);
  return (inv._sum.amount ?? 0n) - (alloc._sum.amount ?? 0n);
}

/** Hoá đơn công nợ còn mở đã quá hạn thanh toán tính đến ngày kinh doanh `asOf` */
export async function agentOverdueTx(tx: Tx, agentId: string, asOf: Date) {
  const inv = await tx.arInvoice.findMany({ where: { agentId, status: { not: ArInvoiceStatus.VOID }, dueDate: { lt: asOf } }, select: { amount: true, allocations: { where: { unappliedAt: null }, select: { amount: true } } } });
  const open = inv.map((i) => i.amount - i.allocations.reduce((a, x) => a + x.amount, 0n)).filter((x) => x > 0n);
  return { count: open.length, amount: open.reduce((a, x) => a + x, 0n) };
}

/** Phase 89: ngưỡng khoá tín dụng (ngày quá hạn), mặc định 30 */
export const creditHoldDays = () => {
  const v = Number(process.env.AR_CREDIT_HOLD_DAYS);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 30;
};

/** Số ngày quá hạn lâu nhất trong các hoá đơn công nợ còn mở của đối tác (0 nếu không có hoá đơn quá hạn) */
export async function agentMaxLateTx(tx: Tx, agentId: string, asOf: IsoDate) {
  const inv = await tx.arInvoice.findMany({ where: { agentId, status: { not: ArInvoiceStatus.VOID }, dueDate: { lt: toDbDate(asOf) } }, select: { dueDate: true, amount: true, allocations: { where: { unappliedAt: null }, select: { amount: true } } }, orderBy: { dueDate: 'asc' } });
  for (const i of inv) {
    if (i.amount - i.allocations.reduce((a, x) => a + x.amount, 0n) > 0n) return daysPastDue(fromDbDate(i.dueDate), asOf);
  }
  return 0;
}

/**
 * Phase 89: đối tác bị khoá tín dụng (CREDIT_HOLD) khi còn hoá đơn quá hạn > AR_CREDIT_HOLD_DAYS (tính ngay, không chờ lượt quét)
 * hoặc đã bị đánh dấu khoá. Chặn chuyển công nợ và đặt phòng trả sau mới, trừ khi quản trị hệ thống cho vượt còn hạn.
 */
export async function assertAgentCreditTx(tx: Tx, agentId: string, asOf: IsoDate, what = 'nhận thêm công nợ') {
  const a = await tx.salesAgent.findUnique({ where: { id: agentId }, select: { name: true, creditOverrideUntil: true } });
  if (!a) return;
  if (a.creditOverrideUntil && a.creditOverrideUntil > new Date()) return;
  // Tính theo dữ liệu hiện tại: thu đủ nợ quá hạn là hết khoá ngay, không chờ lượt quét gỡ cờ
  const late = await agentMaxLateTx(tx, agentId, asOf);
  if (!shouldCreditHold(late, creditHoldDays())) return;
  const why = `còn hoá đơn quá hạn ${late} ngày (ngưỡng ${creditHoldDays()} ngày)`;
  throw new ConflictException({ code: 'CREDIT_HOLD', message: `${a.name} đang bị khoá tín dụng: ${why}. Không ${what} cho đến khi thu nợ, hoặc quản trị hệ thống cho vượt có thời hạn.` });
}

/**
 * Gọi sau khi ghi một thanh toán: chuyển công nợ (CITY_LEDGER) dương thì sinh hoá đơn công nợ, kiểm tra hạn mức;
 * dòng âm huỷ (reversal) thì giảm / huỷ hoá đơn gốc, nhưng chặn nếu hoá đơn đã được cấn trừ.
 */
export async function syncArInvoiceTx(tx: Tx, p: Payment, actor?: string) {
  if (p.method !== PaymentMethod.CITY_LEDGER || !p.agentId) return null;
  if (p.amount > 0n) {
    const agent = await tx.salesAgent.findUniqueOrThrow({ where: { id: p.agentId } });
    // khoá theo đối tác để hai lần chuyển đồng thời không cùng vượt hạn mức
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'ar-agent:' + p.agentId}))`;
    await assertAgentCreditTx(tx, agent.id, fromDbDate(p.businessDate), 'chuyển thêm công nợ');
    if (agent.creditLimit !== null) {
      // Đối tác có hạn mức (kiểm soát tín dụng): còn hoá đơn quá hạn thanh toán thì không nhận thêm nợ
      const overdue = await agentOverdueTx(tx, agent.id, p.businessDate);
      if (overdue.amount > 0n) throw new ConflictException(`${agent.name} còn ${overdue.count} hoá đơn quá hạn thanh toán (${overdue.amount.toLocaleString('vi-VN')} VND, hạn ${agent.paymentTermDays} ngày): thu nợ trước hoặc thu trực tiếp của khách`);
      const owed = await agentOutstandingTx(tx, agent.id);
      if (owed + p.amount > agent.creditLimit) {
        throw new ConflictException(`Vượt hạn mức công nợ của ${agent.name}: đang nợ ${owed.toLocaleString('vi-VN')}, hạn mức ${agent.creditLimit.toLocaleString('vi-VN')} VND`);
      }
    }
    const folio = await tx.folio.findUniqueOrThrow({ where: { id: p.folioId }, include: { reservation: { select: { id: true, sourceCurrency: true, sourceExchangeRate: true, guest: { select: { fullName: true } } } } } });
    const issue = fromDbDate(p.businessDate);
    // Phase 141: đối tác lập hoá đơn ngoại tệ: quy đổi theo tỷ giá kế toán nhập cho ngày (7 ngày trước); chưa có tỷ giá thì để VND,
    // kế toán chuyển sau ở Công nợ phải thu
    let fx: { currency: string; foreignAmount: Prisma.Decimal; invoicedFxRate: Prisma.Decimal; bookedFxRate: Prisma.Decimal | null } | null = null;
    if (agent.billingCurrency !== 'VND') {
      const rate = await fxRateOnTx(tx, agent.billingCurrency, issue);
      if (rate) {
        const r = folio.reservation;
        fx = {
          currency: agent.billingCurrency,
          foreignAmount: new Prisma.Decimal(foreignOf(p.amount, rate.rate, agent.billingCurrency)),
          invoicedFxRate: new Prisma.Decimal(rate.rate),
          bookedFxRate: r?.sourceCurrency === agent.billingCurrency && r.sourceExchangeRate ? r.sourceExchangeRate : null,
        };
      }
    }
    return tx.arInvoice.create({
      data: {
        invoiceNo: await nextArNo(tx, 'CL', issue),
        propertyId: p.propertyId,
        agentId: p.agentId,
        paymentId: p.id,
        folioId: p.folioId,
        reservationId: folio.reservation?.id ?? null,
        guestName: folio.reservation?.guest.fullName ?? folio.label,
        issueDate: p.businessDate,
        dueDate: toDbDate(addDays(issue, agent.paymentTermDays)),
        amount: p.amount,
        createdBy: actor,
        ...(fx ?? {}),
      },
    });
  }
  if (!p.reversalOfId) throw new BadRequestException('Giảm công nợ đối tác: huỷ đúng dòng chuyển công nợ gốc');
  const inv = await tx.arInvoice.findUnique({ where: { paymentId: p.reversalOfId } });
  if (!inv || inv.status === ArInvoiceStatus.VOID) return null;
  const used = await tx.arAllocation.count({ where: { invoiceId: inv.id, unappliedAt: null } });
  if (used) throw new ConflictException(`Hoá đơn công nợ ${inv.invoiceNo} đã cấn trừ phiếu thu: kế toán huỷ cấn trừ trước`);
  const left = inv.amount + p.amount;
  // Phase 141: hoá đơn ngoại tệ giảm một phần: số ngoại tệ tính lại theo tỷ giá ghi sổ
  const foreign = left > 0n && inv.currency !== 'VND' && inv.invoicedFxRate ? { foreignAmount: new Prisma.Decimal(foreignOf(left, decStr(inv.invoicedFxRate, 4), inv.currency)) } : {};
  return tx.arInvoice.update({ where: { id: inv.id }, data: left > 0n ? { amount: left, ...foreign } : { status: ArInvoiceStatus.VOID, voidedAt: new Date() } });
}
