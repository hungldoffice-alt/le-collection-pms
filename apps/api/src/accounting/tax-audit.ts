import { Controller, Get, Injectable, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { Prisma } from '@lc/db';
import { DEDUCTIBILITY_LABEL, fmtDate, fromDbDate, taxPackUnexplained, toDbDate, type IsoDate, type TaxDeductibilityState, type TaxPackBuckets } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { ExportService } from '../common/export.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService, BOOK_ROLES } from './accounting.service';
import { noncashThreshold } from './payables.service';

export class TaxPackQuery {
  @Matches(/^20\d{2}$/) year!: string;
  @IsOptional() @IsString() propertyId?: string;
  @IsOptional() @IsIn(['json', 'xlsx', 'csv']) format?: 'json' | 'xlsx' | 'csv';
}

const TZ = 7 * 3_600_000;
/**
 * Doanh thu thuộc phạm vi hoá đơn: chỉ doanh thu bán hàng 511x (bỏ bồi thường, thu nhập khác 711, bán phiếu quà tặng 3387,
 * chênh lệch tỷ giá 515 / 635, chi hộ / thu hộ theo quy tắc thuế Phase 111). Giá chưa VAT trên hoá đơn gồm TTĐB.
 */
const IN_SCOPE = Prisma.sql`fl.night_audit_id IS NOT NULL AND fl.revenue_account LIKE '511%'`;

type Pair = { value: bigint; vat: bigint };
const z = (): Pair => ({ value: 0n, vat: 0n });
const add = (a: Pair, b: Pair) => ({ value: a.value + b.value, vat: a.vat + b.vat });

/**
 * Phase 96: gói đối chiếu thuế năm. Doanh thu PMS ghi nhận trong năm = hoá đơn điện tử có mã trong năm, điều chỉnh bởi các
 * khoản chênh lệch thời điểm (doanh thu năm trước / năm sau xuất hoá đơn trong năm, doanh thu chưa xuất hoá đơn đến 31/12,
 * phát sinh thêm trên folio đã xuất năm trước, hoá đơn lệch folio, hoá đơn không gắn folio). Chênh lệch không giải thích
 * được phải bằng 0. Kèm tiền khách trả trước chưa phát sinh doanh thu tại 31/12 và hoá đơn mua từ 5 triệu trả tiền mặt.
 */
@Injectable()
export class TaxAuditService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async pack(year: number, propertyId: string | undefined, actor: string) {
    const ys = `${year}-01-01` as IsoDate;
    const ye = `${year}-12-31` as IsoDate;
    const tStart = new Date(Date.parse(`${ys}T00:00:00Z`) - TZ);
    const tEnd = new Date(Date.parse(`${year + 1}-01-01T00:00:00Z`) - TZ);
    const prop = propertyId ? Prisma.sql`AND fl.property_id = ${propertyId}` : Prisma.empty;
    const propInv = propertyId ? Prisma.sql`AND i.property_id = ${propertyId}` : Prisma.empty;

    // doanh thu theo folio, tách trước / trong / sau năm
    const rev = await this.prisma.$queryRaw<{ folio_id: string; pv: bigint; pt: bigint; cv: bigint; ct: bigint; av: bigint; at: bigint }[]>`
      SELECT fl.folio_id,
        coalesce(sum(fl.net + fl.service_charge + fl.excise) FILTER (WHERE fl.business_date < ${toDbDate(ys)}::date), 0)::bigint AS pv,
        coalesce(sum(fl.vat) FILTER (WHERE fl.business_date < ${toDbDate(ys)}::date), 0)::bigint AS pt,
        coalesce(sum(fl.net + fl.service_charge + fl.excise) FILTER (WHERE fl.business_date BETWEEN ${toDbDate(ys)}::date AND ${toDbDate(ye)}::date), 0)::bigint AS cv,
        coalesce(sum(fl.vat) FILTER (WHERE fl.business_date BETWEEN ${toDbDate(ys)}::date AND ${toDbDate(ye)}::date), 0)::bigint AS ct,
        coalesce(sum(fl.net + fl.service_charge + fl.excise) FILTER (WHERE fl.business_date > ${toDbDate(ye)}::date), 0)::bigint AS av,
        coalesce(sum(fl.vat) FILTER (WHERE fl.business_date > ${toDbDate(ye)}::date), 0)::bigint AS at
      FROM folio_lines fl WHERE ${IN_SCOPE} ${prop}
        AND fl.folio_id IN (SELECT folio_id FROM folio_lines x WHERE x.business_date BETWEEN ${toDbDate(ys)}::date AND ${toDbDate(ye)}::date
                            UNION SELECT folio_id FROM einvoices WHERE status = 'ISSUED' AND issued_at >= ${tStart} AND issued_at < ${tEnd} AND folio_id IS NOT NULL)
      GROUP BY fl.folio_id`;

    // hoá đơn có hiệu lực (đã có mã, chưa bị thay thế): gốc, thay thế, điều chỉnh
    const invs = await this.prisma.$queryRaw<{ id: string; folio_id: string | null; issued_at: Date; net: bigint; vat: bigint }[]>`
      SELECT i.id, i.folio_id, i.issued_at, i.net, i.vat FROM einvoices i
       WHERE i.status = 'ISSUED' AND i.issued_at < ${tEnd} ${propInv}
         AND (i.issued_at >= ${tStart} OR i.folio_id IN (SELECT fl.folio_id FROM folio_lines fl WHERE fl.business_date BETWEEN ${toDbDate(ys)}::date AND ${toDbDate(ye)}::date ${prop}))`;

    const firstIssue = new Map<string, Date>();
    const invInYear = new Map<string, Pair>();
    const b: Record<keyof TaxPackBuckets, Pair> = { earned: z(), invoiced: z(), notYetInvoiced: z(), priorYearRevenueInvoiced: z(), nextYearRevenueInvoiced: z(), earnedOnPriorInvoices: z(), invoiceFolioDifference: z(), unlinkedInvoices: z() };
    for (const i of invs) {
      const p = { value: i.net, vat: i.vat };
      const inYear = i.issued_at >= tStart;
      if (inYear) b.invoiced = add(b.invoiced, p);
      if (!i.folio_id) {
        if (inYear) b.unlinkedInvoices = add(b.unlinkedInvoices, p);
        continue;
      }
      const f = firstIssue.get(i.folio_id);
      if (!f || i.issued_at < f) firstIssue.set(i.folio_id, i.issued_at);
      if (inYear) invInYear.set(i.folio_id, add(invInYear.get(i.folio_id) ?? z(), p));
    }

    const open: { folioId: string; value: bigint; vat: bigint }[] = [];
    const seen = new Set<string>();
    for (const r of rev) {
      seen.add(r.folio_id);
      const cur = { value: r.cv, vat: r.ct };
      b.earned = add(b.earned, cur);
      const first = firstIssue.get(r.folio_id);
      if (!first) {
        // chưa có hoá đơn nào đến 31/12
        b.notYetInvoiced = add(b.notYetInvoiced, cur);
        if (r.cv || r.ct) open.push({ folioId: r.folio_id, value: r.cv, vat: r.ct });
        continue;
      }
      const inv = invInYear.get(r.folio_id) ?? z();
      if (first < tStart) {
        // folio đã xuất năm trước: phát sinh trong năm cần điều chỉnh; hoá đơn điều chỉnh trong năm là chênh lệch
        b.earnedOnPriorInvoices = add(b.earnedOnPriorInvoices, cur);
        b.invoiceFolioDifference = add(b.invoiceFolioDifference, inv);
        continue;
      }
      const prior = { value: r.pv, vat: r.pt };
      const after = { value: r.av, vat: r.at };
      b.priorYearRevenueInvoiced = add(b.priorYearRevenueInvoiced, prior);
      b.nextYearRevenueInvoiced = add(b.nextYearRevenueInvoiced, after);
      const folioTotal = add(add(prior, cur), after);
      b.invoiceFolioDifference = add(b.invoiceFolioDifference, { value: inv.value - folioTotal.value, vat: inv.vat - folioTotal.vat });
    }
    // hoá đơn trong năm của folio không có doanh thu trong phạm vi (vd chỉ còn dòng ngoài phạm vi): toàn bộ là chênh lệch
    for (const [fid, p] of invInYear) if (!seen.has(fid)) b.invoiceFolioDifference = add(b.invoiceFolioDifference, p);

    const pick = (k: 'value' | 'vat') => Object.fromEntries(Object.entries(b).map(([n, p]) => [n, p[k]])) as unknown as TaxPackBuckets;
    const value = pick('value');
    const vat = pick('vat');

    // tiền khách trả trước chưa phát sinh doanh thu tại 31/12 (folio có số dư Có)
    const propPay = propertyId ? Prisma.sql`AND f.property_id = ${propertyId}` : Prisma.empty;
    const deposits = await this.prisma.$queryRaw<{ folio_id: string; code: string | null; check_in: Date | null; paid: bigint; charged: bigint }[]>`
      SELECT f.id AS folio_id, r.code, r.check_in,
             coalesce((SELECT sum(p.amount) FROM payments p WHERE p.folio_id = f.id AND p.business_date <= ${toDbDate(ye)}::date), 0)::bigint AS paid,
             coalesce((SELECT sum(l.net + l.service_charge + l.vat) FROM folio_lines l WHERE l.folio_id = f.id AND l.business_date <= ${toDbDate(ye)}::date), 0)::bigint AS charged
        FROM folios f LEFT JOIN reservations r ON r.id = f.reservation_id
       WHERE f.created_at < ${tEnd} ${propPay}
         AND EXISTS (SELECT 1 FROM payments p WHERE p.folio_id = f.id AND p.business_date <= ${toDbDate(ye)}::date)`;
    const unearned = deposits.filter((d) => d.paid > d.charged).map((d) => ({ folioId: d.folio_id, reservation: d.code, checkIn: d.check_in ? fromDbDate(d.check_in) : null, amount: d.paid - d.charged }));

    // hoá đơn mua vào trong năm từ ngưỡng: trạng thái khấu trừ
    const purchases = await this.prisma.purchaseInvoice.groupBy({
      by: ['taxDeductibility'],
      where: { status: 'POSTED', invoiceDate: { gte: toDbDate(ys), lte: toDbDate(ye) }, ...(propertyId ? { propertyId } : {}), total: { gte: noncashThreshold() } },
      _sum: { total: true, vat: true, net: true },
      _count: { _all: true },
    });
    const cashPaid = await this.prisma.purchaseInvoice.findMany({
      where: { status: 'POSTED', taxDeductibility: 'NON_DEDUCTIBLE_TAX_ADJUSTMENT', paidAt: { gte: toDbDate(ys), lte: toDbDate(ye) }, ...(propertyId ? { propertyId } : {}) },
      select: { id: true, serial: true, invoiceNo: true, invoiceDate: true, paidAt: true, net: true, vat: true, total: true, expenseAccount: true, supplier: { select: { code: true, name: true } } },
      orderBy: { paidAt: 'asc' },
    });

    const out = {
      year,
      propertyId: propertyId ?? null,
      threshold: noncashThreshold(),
      value: { buckets: value, unexplained: taxPackUnexplained(value) },
      vat: { buckets: vat, unexplained: taxPackUnexplained(vat) },
      notYetInvoiced: open.sort((x, y) => (y.value > x.value ? 1 : -1)).slice(0, 200),
      deposits: { count: unearned.length, amount: unearned.reduce((a, d) => a + d.amount, 0n), rows: unearned.slice(0, 500) },
      purchases: purchases.map((p) => ({ state: p.taxDeductibility, label: DEDUCTIBILITY_LABEL[p.taxDeductibility as TaxDeductibilityState], count: p._count._all, net: p._sum.net ?? 0n, vat: p._sum.vat ?? 0n, total: p._sum.total ?? 0n })),
      cashPaid: cashPaid.map((c) => ({ ...c, invoiceDate: fromDbDate(c.invoiceDate), paidAt: c.paidAt ? fromDbDate(c.paidAt) : null })),
    };
    await this.prisma.$transaction((tx) => this.audit.log(tx, { actor, propertyId, action: 'tax_audit.pack', entity: 'tax_audit_pack', entityId: String(year), after: { unexplainedValue: out.value.unexplained, unexplainedVat: out.vat.unexplained } }));
    return out;
  }

  /** Bảng tính để tải về: phần đối chiếu, tiền trả trước, hoá đơn mua trả tiền mặt */
  grid(p: Awaited<ReturnType<TaxAuditService['pack']>>): unknown[][] {
    const L: [keyof TaxPackBuckets, string, string][] = [
      ['earned', 'Doanh thu PMS ghi nhận trong năm (đã qua Night Audit)', ''],
      ['invoiced', 'Hoá đơn điện tử có mã trong năm', ''],
      ['priorYearRevenueInvoiced', 'Trừ: doanh thu năm trước xuất hoá đơn trong năm', '-'],
      ['nextYearRevenueInvoiced', 'Trừ: doanh thu sau 31/12 đã nằm trong hoá đơn', '-'],
      ['invoiceFolioDifference', 'Trừ: hoá đơn lệch folio / điều chỉnh hoá đơn năm trước', '-'],
      ['unlinkedInvoices', 'Trừ: hoá đơn không gắn folio', '-'],
      ['earnedOnPriorInvoices', 'Cộng: phát sinh trong năm trên folio đã xuất hoá đơn năm trước', '+'],
      ['notYetInvoiced', 'Cộng: doanh thu trong năm chưa xuất hoá đơn đến 31/12', '+'],
    ];
    const rows: unknown[][] = [['Khoản mục', 'Dấu', 'Giá trị chưa thuế', 'Thuế GTGT']];
    for (const [k, label, sign] of L) rows.push([label, sign, p.value.buckets[k].toString(), p.vat.buckets[k].toString()]);
    rows.push(['Chênh lệch không giải thích được (phải bằng 0)', '', p.value.unexplained.toString(), p.vat.unexplained.toString()]);
    rows.push([]);
    rows.push([`Tiền khách trả trước chưa phát sinh doanh thu tại 31/12/${p.year}`, '', p.deposits.amount.toString(), `${p.deposits.count} folio`]);
    for (const d of p.deposits.rows) rows.push([`  ${d.reservation ?? d.folioId}`, d.checkIn ? fmtDate(d.checkIn) : '', d.amount.toString(), '']);
    rows.push([]);
    rows.push([`Hoá đơn mua vào từ ${p.threshold} ₫ (gồm thuế)`, 'Số hoá đơn', 'Tiền hàng', 'Thuế GTGT']);
    for (const x of p.purchases) rows.push([x.label, x.count, x.net.toString(), x.vat.toString()]);
    rows.push([]);
    rows.push(['Hoá đơn trả tiền mặt: thuế không khấu trừ, chi phí không được trừ', 'Ngày trả', 'Tiền hàng', 'Thuế GTGT']);
    for (const c of p.cashPaid) rows.push([`  ${c.supplier.name} ${c.serial}/${c.invoiceNo} (TK ${c.expenseAccount})`, c.paidAt ? fmtDate(c.paidAt) : '', c.net.toString(), c.vat.toString()]);
    return rows;
  }
}

@Controller()
export class TaxAuditController {
  constructor(private readonly svc: TaxAuditService, private readonly acc: AccountingService, private readonly ex: ExportService) {}

  /** Gói đối chiếu thuế năm: xem (json) hoặc tải Excel / CSV */
  @Get('accounting/tax-audit-pack')
  @Allow(BOOK_ROLES, 'any')
  @Perm('TAX.AUDIT')
  async pack(@Query() q: TaxPackQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    this.acc.assertScope(u, q.propertyId);
    const p = await this.svc.pack(+q.year, q.propertyId, u.username);
    if (!q.format || q.format === 'json') return res.json(p);
    return this.ex.send(res, u, q.format, {
      module: 'DOI_CHIEU_THUE_NAM',
      propertyId: q.propertyId ?? null,
      title: `Gói đối chiếu thuế năm ${q.year}`,
      subtitle: `Doanh thu PMS - hoá đơn điện tử - tiền trả trước cuối năm. Chênh lệch không giải thích được: ${p.value.unexplained} ₫`,
      date: `${q.year}-12-31`,
      grid: this.svc.grid(p),
      csvName: `DOI_CHIEU_THUE_${q.propertyId ?? 'CHUOI'}_${q.year}.csv`,
    });
  }
}
