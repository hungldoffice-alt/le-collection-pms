import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PurchaseInvoiceStatus, VatReturnStatus } from '@lc/db';
import { fmtDate, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService } from './accounting.service';
import { LedgerService } from './ledger.service';
import { B01, B02, computeB02, rollup, ruleFor, type Movement } from './statements';

/** Kỳ khai thuế: tháng YYYY-MM hoặc quý YYYY-Qn */
export function periodRange(period: string): { from: IsoDate; to: IsoDate } {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
  const q = /^(\d{4})-Q([1-4])$/.exec(period);
  const end = (y: number, mo: number) => new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10) as IsoDate;
  if (m) return { from: `${m[1]}-${m[2]}-01` as IsoDate, to: end(+m[1], +m[2]) };
  if (q) {
    const first = (+q[2] - 1) * 3 + 1;
    return { from: `${q[1]}-${String(first).padStart(2, '0')}-01` as IsoDate, to: end(+q[1], first + 2) };
  }
  throw new BadRequestException('Kỳ khai thuế dạng YYYY-MM (tháng) hoặc YYYY-Qn (quý)');
}

const RATE_ROWS: Record<number, { value: string; tax: string | null }> = {
  0: { value: '29', tax: null },
  500: { value: '30', tax: '31' },
  // Thuế suất 8% (giảm 2% theo chính sách giảm thuế GTGT): kê khai cùng dòng 10%, số thuế theo 8%, kèm phụ lục giảm thuế
  800: { value: '32', tax: '33' },
  1000: { value: '32', tax: '33' },
};

/** Báo cáo tài chính B01-DN, B02-DN (TT99) và tờ khai thuế GTGT 01/GTGT từ sổ cái. */
@Injectable()
export class StatementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly acc: AccountingService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------ B01-DN

  /** Số liệu chỉ tiêu chi tiết B01 tại cuối ngày asOf */
  private async b01Values(asOf: string, propertyId?: string) {
    const prop = propertyId ? Prisma.sql`AND property_id = ${propertyId}` : Prisma.empty;
    const rows = await this.prisma.$queryRaw<{ code: string; partner: string | null; bal: bigint }[]>`
      SELECT account_code AS code,
             CASE WHEN account_code LIKE '131%' OR account_code LIKE '331%' THEN coalesce(partner_type, '') || ':' || coalesce(partner_id, '') END AS partner,
             sum(debit - credit)::bigint AS bal
        FROM gl_lines WHERE posting_date <= ${toDbDate(asOf)}::date ${prop}
       GROUP BY 1, 2 HAVING sum(debit - credit) <> 0`;
    const values = new Map<string, bigint>();
    const add = (k: string, v: bigint) => values.set(k, (values.get(k) ?? 0n) + v);
    const unmapped: { account: string; balance: bigint }[] = [];
    for (const r of rows) {
      const rule = ruleFor(r.code);
      if (!rule) {
        unmapped.push({ account: r.code, balance: r.bal });
        continue;
      }
      // Dư Nợ vào tài sản, dư Có vào nguồn vốn; 131/331 xét theo từng đối tượng (khoản khách lẻ không theo dõi đối tượng gộp chung)
      const pair = rule.partner ?? rule.split;
      if (pair) add(r.bal >= 0n ? pair[0] : pair[1], r.bal >= 0n ? r.bal : -r.bal);
      else if (rule.asset) add(rule.asset, r.bal);
      else if (rule.liab) add(rule.liab, -r.bal);
    }
    return { values, unmapped };
  }

  async b01(asOf: string, propertyId?: string) {
    const prevYearEnd = `${Number(asOf.slice(0, 4)) - 1}-12-31`;
    const [cur, open] = await Promise.all([this.b01Values(asOf, propertyId), this.b01Values(prevYearEnd, propertyId)]);
    const c = rollup(B01, cur.values);
    const o = rollup(B01, open.values);
    const lines = c.map((l, i) => ({ ...l, opening: o[i].value }));
    const get = (code: string) => lines.find((l) => l.code === code)!;
    return {
      asOf,
      openingDate: prevYearEnd,
      propertyId: propertyId ?? null,
      lines,
      check: { assets: get('280').value, sources: get('440').value, balanced: get('280').value === get('440').value, openingBalanced: get('280').opening === get('440').opening },
      unmapped: cur.unmapped,
    };
  }

  // ------------------------------------------------------------ B02-DN

  /** Phát sinh trong kỳ, bỏ bút toán kết chuyển cuối kỳ; bút toán đảo được trừ vào đúng bên của bút toán gốc. */
  private async movements(from: string, to: string, propertyId?: string): Promise<Movement[]> {
    const prop = propertyId ? Prisma.sql`AND l.property_id = ${propertyId}` : Prisma.empty;
    return this.prisma.$queryRaw<Movement[]>`
      SELECT l.account_code AS code,
             sum(CASE WHEN e.reversal_of_id IS NULL THEN l.debit ELSE -l.credit END)::bigint AS debit,
             sum(CASE WHEN e.reversal_of_id IS NULL THEN l.credit ELSE -l.debit END)::bigint AS credit
        FROM gl_lines l JOIN gl_entries e ON e.id = l.entry_id
       WHERE l.posting_date BETWEEN ${toDbDate(from)}::date AND ${toDbDate(to)}::date AND e.source <> 'CLOSING' ${prop}
         AND (l.account_code ~ '^[5-8]')
       GROUP BY 1`;
  }

  async b02(from: string, to: string, propertyId?: string) {
    if (from > to) throw new BadRequestException('Từ ngày phải trước đến ngày');
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
    const shift = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`.replace(/-02-29$/, '-02-28');
    const [cur, prev] = await Promise.all([this.movements(from, to, propertyId), this.movements(shift(from), shift(to), propertyId)]);
    const c = computeB02(cur);
    const p = computeB02(prev);
    return {
      from,
      to,
      days: days + 1,
      prior: { from: shift(from), to: shift(to) },
      propertyId: propertyId ?? null,
      lines: B02.map((l) => ({ ...l, value: c[l.code], prior: p[l.code] })),
    };
  }

  // ------------------------------------------------------------ 01/GTGT

  /** Lập tờ khai từ dữ liệu: bán ra theo dòng folio đã qua Night Audit; mua vào theo hoá đơn đầu vào đã ghi sổ. */
  async vatPreview(period: string) {
    const { from, to } = periodRange(period);
    const filed = await this.prisma.vatReturn.findUnique({ where: { period } });
    const prev = await this.prisma.vatReturn.findFirst({ where: { status: VatReturnStatus.FILED, toDate: { lt: toDbDate(from) } }, orderBy: { toDate: 'desc' } });

    // Phase 111: giá tính VAT gồm TTĐB; phí phục vụ ngoài giá tính VAT (quy tắc BASE_AMOUNT) và phí thu hộ nhà nước vào dòng không phải kê khai
    const sales = await this.prisma.$queryRaw<{ vat_bp: number; value: bigint; tax: bigint }[]>`
      SELECT vat_bp, sum(net + excise + CASE WHEN vat_on_service_charge THEN service_charge ELSE 0 END)::bigint AS value, sum(vat)::bigint AS tax
        FROM folio_lines WHERE business_date BETWEEN ${toDbDate(from)}::date AND ${toDbDate(to)}::date AND night_audit_id IS NOT NULL
         AND revenue_account <> '3387' -- tiền bán phiếu quà tặng: chịu VAT khi khách dùng phiếu
       GROUP BY 1
      UNION ALL
      SELECT -1, sum(levy + CASE WHEN vat_on_service_charge THEN 0 ELSE service_charge END)::bigint, 0::bigint
        FROM folio_lines WHERE business_date BETWEEN ${toDbDate(from)}::date AND ${toDbDate(to)}::date AND night_audit_id IS NOT NULL
         AND revenue_account <> '3387' AND (levy <> 0 OR NOT vat_on_service_charge)
      HAVING count(*) > 0
      ORDER BY 1`;
    const pend = await this.prisma.folioLine.count({ where: { businessDate: { gte: toDbDate(from), lte: toDbDate(to) }, nightAuditId: null } });
    const purchases = await this.prisma.purchaseInvoice.findMany({ where: { postingDate: { gte: toDbDate(from), lte: toDbDate(to) }, status: PurchaseInvoiceStatus.POSTED } });
    // Hoá đơn đã huỷ sau khi kỳ này đã chốt thì điều chỉnh ở kỳ huỷ; ở đây chỉ lấy hoá đơn còn hiệu lực trong kỳ
    const r: Record<string, bigint> = {};
    for (const k of ['22', '23', '24', '25', '26', '29', '30', '31', '32', '33', '32a', '37', '38', '39a', '40b', '42']) r[k] = 0n;
    r['22'] = prev?.carryForward ?? 0n;
    const reduced: { rate: number; value: bigint; tax: bigint; reduction: bigint }[] = [];
    for (const s of sales) {
      const row = RATE_ROWS[s.vat_bp];
      if (!row) {
        // dòng không tính thuế (bồi thường, thu hộ…): không phải kê khai, tính nộp thuế
        r['32a'] += s.value;
        continue;
      }
      r[row.value] += s.value;
      if (row.tax) r[row.tax] += s.tax;
      if (s.vat_bp === 800) reduced.push({ rate: 800, value: s.value, tax: s.tax, reduction: (s.value * 200n) / 10000n });
    }
    for (const p of purchases) {
      if (p.vatRateBp === null) continue;
      r['23'] += p.net;
      r['24'] += p.vat;
    }
    // Phase 96: thuế GTGT của hoá đơn từ 5 triệu trả tiền mặt (ghi Có 1331 ngày trả) không được khấu trừ trong kỳ trả
    const nonCash = await this.prisma.purchaseInvoice.aggregate({ where: { taxDeductibility: 'NON_DEDUCTIBLE_TAX_ADJUSTMENT', paidAt: { gte: toDbDate(from), lte: toDbDate(to) } }, _sum: { vat: true }, _count: { _all: true } });
    const nonCashVat = nonCash._sum.vat ?? 0n;
    r['25'] = r['24'] - nonCashVat;
    r['27'] = r['29'] + r['30'] + r['32'] + r['32a'];
    r['28'] = r['31'] + r['33'];
    r['34'] = r['26'] + r['27'];
    r['35'] = r['28'];
    r['36'] = r['35'] - r['25'];
    const net = r['36'] - r['22'] + r['37'] - r['38'] - r['39a'];
    r['40a'] = net > 0n ? net : 0n;
    r['40'] = r['40a'] - r['40b'];
    r['41'] = net < 0n ? -net : 0n;
    r['43'] = r['41'] - r['42'];

    // Đối chiếu sổ cái: thuế đầu ra ghi Có 33311 và đầu vào ghi Nợ 1331 trong kỳ (không gồm bút toán bù trừ thuế)
    const gl = await this.prisma.$queryRaw<{ code: string; debit: bigint; credit: bigint }[]>`
      SELECT left(l.account_code, 4) AS code, sum(l.debit)::bigint AS debit, sum(l.credit)::bigint AS credit
        FROM gl_lines l JOIN gl_entries e ON e.id = l.entry_id
       WHERE l.posting_date BETWEEN ${toDbDate(from)}::date AND ${toDbDate(to)}::date AND e.source NOT IN ('VAT_OFFSET', 'CLOSING')
         AND (l.account_code LIKE '3331%' OR l.account_code LIKE '133%')
       GROUP BY 1`;
    const glOut = gl.filter((g) => g.code.startsWith('3331')).reduce((a, g) => a + g.credit - g.debit, 0n);
    const glIn = gl.filter((g) => g.code.startsWith('133')).reduce((a, g) => a + g.debit - g.credit, 0n);
    const lagging = await this.prisma.property.findMany({ where: { businessDate: { lte: toDbDate(to) } }, select: { id: true, name: true, shortName: true, businessDate: true } });

    return {
      period,
      from,
      to,
      rows: r,
      reducedRateAppendix: reduced,
      nonCashAdjustment: { invoices: nonCash._count._all, vat: nonCashVat },
      previous: prev ? { period: prev.period, carryForward: prev.carryForward } : null,
      reconciliation: { outputLedger: glOut, outputReturn: r['28'], inputLedger: glIn, inputReturn: r['25'] },
      blockers: [
        ...(pend ? [`${pend} dòng folio trong kỳ chưa qua Night Audit`] : []),
        // Tên cơ sở và ngày viết cho người đọc (trước ghi mã LE_GARDEN và ngày dạng 2026-12-26)
        ...lagging.map((p) => `${p.shortName || p.name} chưa chạy Night Audit hết kỳ (đang ở ngày ${fmtDate(fromDbDate(p.businessDate))})`),
      ],
      warnings: [
        ...(glOut !== r['28'] ? [`Thuế đầu ra trên sổ 33311 (${glOut}) khác tờ khai (${r['28']})`] : []),
        ...(glIn !== r['25'] ? [`Thuế đầu vào trên sổ 133 (${glIn}) khác tờ khai (${r['25']}): có chứng từ ghi 133 không qua hoá đơn đầu vào`] : []),
      ],
      filed: filed ? { status: filed.status, filedAt: filed.filedAt, filedBy: filed.filedBy, offsetEntryId: filed.offsetEntryId, data: filed.data } : null,
    };
  }

  /** Chốt tờ khai: lưu số liệu, bù trừ thuế đầu vào với đầu ra (Nợ 33311 / Có 1331) vào ngày cuối kỳ. */
  async fileVat(period: string, u: AuthUser) {
    this.acc.assertScope(u, null);
    const p = await this.vatPreview(period);
    if (p.blockers.length) throw new ConflictException(`Chưa chốt được tờ khai: ${p.blockers.join('; ')}`);
    const earlierOpen = await this.prisma.vatReturn.findFirst({ where: { status: VatReturnStatus.FILED, fromDate: { gt: toDbDate(p.to) } } });
    if (earlierOpen) throw new ConflictException(`Đã chốt tờ khai kỳ sau (${earlierOpen.period}); huỷ kỳ đó trước`);
    const offset = p.rows['35'] - p.rows['40'] > 0n ? p.rows['35'] - p.rows['40'] : 0n; // phần thuế đầu ra được bù bằng thuế đầu vào
    return this.prisma.serializable(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('vat:file'))`;
      const cur = await tx.vatReturn.findUnique({ where: { period } });
      if (cur?.status === VatReturnStatus.FILED) throw new ConflictException('Tờ khai kỳ này đã chốt');
      let offsetEntryId: string | null = null;
      if (offset > 0n) {
        const n = await tx.glEntry.count({ where: { sourceRef: { startsWith: `VAT:${period}:` } } });
        const e = await this.ledger.postTx(tx, {
          voucherType: 'TH',
          postingDate: p.to,
          description: `Khấu trừ thuế GTGT đầu vào với đầu ra kỳ ${period}`,
          source: 'VAT_OFFSET',
          sourceRef: `VAT:${period}:${n + 1}`,
          actor: u.username,
          lines: [{ account: '33311', debit: offset }, { account: '1331', credit: offset }],
        });
        offsetEntryId = e.id;
      }
      const data = JSON.parse(JSON.stringify({ rows: p.rows, reducedRateAppendix: p.reducedRateAppendix, reconciliation: p.reconciliation }, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
      const row = { fromDate: toDbDate(p.from), toDate: toDbDate(p.to), data, carryForward: p.rows['43'], payable: p.rows['40'], status: VatReturnStatus.FILED, offsetEntryId, filedBy: u.username, filedAt: new Date(), revokedAt: null, revokedBy: null, revokeReason: null };
      const saved = cur ? await tx.vatReturn.update({ where: { period }, data: row }) : await tx.vatReturn.create({ data: { period, ...row } });
      await this.audit.log(tx, { actor: u.username, action: 'vat_return.file', entity: 'vat_return', entityId: period, after: { payable: p.rows['40'], carryForward: p.rows['43'], offset } });
      return saved;
    });
  }

  /** Huỷ chốt (chỉ quản trị, khi cần lập lại hoặc khai bổ sung): đảo bút toán bù trừ. Kỳ sau phải chưa chốt. */
  async revokeVat(period: string, reason: string, u: AuthUser) {
    return this.prisma.serializable(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('vat:file'))`;
      const cur = await tx.vatReturn.findUnique({ where: { period } });
      if (!cur || cur.status !== VatReturnStatus.FILED) throw new NotFoundException('Kỳ này chưa chốt tờ khai');
      const later = await tx.vatReturn.findFirst({ where: { status: VatReturnStatus.FILED, fromDate: { gt: cur.toDate } } });
      if (later) throw new ConflictException(`Huỷ tờ khai kỳ ${later.period} trước`);
      if (cur.offsetEntryId) await this.ledger.reverseTx(tx, cur.offsetEntryId, fromDbDate(cur.toDate), `huỷ chốt tờ khai GTGT: ${reason}`, u.username, 'VAT_OFFSET');
      await this.audit.log(tx, { actor: u.username, action: 'vat_return.revoke', entity: 'vat_return', entityId: period, after: { reason }, sensitive: true });
      return tx.vatReturn.update({ where: { period }, data: { status: VatReturnStatus.REVOKED, revokedAt: new Date(), revokedBy: u.username, revokeReason: reason } });
    });
  }

  vatReturns() {
    return this.prisma.vatReturn.findMany({ orderBy: { toDate: 'desc' }, select: { period: true, fromDate: true, toDate: true, status: true, payable: true, carryForward: true, filedAt: true, filedBy: true, revokedAt: true, revokeReason: true } });
  }
}

