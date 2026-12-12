import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { LedgerService, type PostLine } from '../accounting/ledger.service';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { computeFct, fctAccounts } from './fct';

@Injectable()
export class FctService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly ledger: LedgerService) {}

  /**
   * Ghi thuế nhà thầu cho một khoản hoa hồng (trong giao dịch có sẵn). Đối tác không phải nước ngoài thì bỏ qua.
   * Khoá chống trùng theo sourceRef (CM:<id> hoặc INV:<đối tác>:<số hoá đơn>).
   */
  async accrueTx(tx: Tx, a: { propertyId: string; agentId: string; commission: bigint; postingDate: IsoDate; sourceType: 'COMMISSION' | 'INVOICE'; sourceRef: string; invoiceNo?: string; actor: string }) {
    const agent = await tx.salesAgent.findUniqueOrThrow({ where: { id: a.agentId } });
    if (!agent.isForeign || a.commission <= 0n) return null;
    if (await tx.fctEntry.findUnique({ where: { sourceRef: a.sourceRef } })) return null;
    const f = computeFct(a.commission, { vatBp: agent.fctVatBp, citBp: agent.fctCitBp, grossUp: agent.fctGrossUp });
    const acc = fctAccounts();
    const d = `Thuế nhà thầu ${agent.name}${a.invoiceNo ? ` hoá đơn ${a.invoiceNo}` : ''}`;
    const lines: PostLine[] = [
      { account: acc.vatInput, debit: f.vat, description: `${d}: GTGT` },
      { account: acc.vatPayable, credit: f.vat, description: `${d}: GTGT nộp thay` },
      { account: acc.citExpense, debit: f.cit, usaliDept: 'SM', description: `${d}: TNDN` },
      { account: acc.citPayable, credit: f.cit, description: `${d}: TNDN nộp thay` },
    ];
    const e = f.vat + f.cit > 0n ? await this.ledger.postTx(tx, { voucherType: 'TH', postingDate: a.postingDate, propertyId: a.propertyId, description: d, source: 'FCT', sourceRef: `FCT:${a.sourceRef}`, actor: a.actor, lines }) : null;
    const row = await tx.fctEntry.create({ data: { propertyId: a.propertyId, agentId: a.agentId, period: a.postingDate.slice(0, 7), postingDate: toDbDate(a.postingDate), sourceType: a.sourceType, sourceRef: a.sourceRef, invoiceNo: a.invoiceNo ?? null, commission: a.commission, grossUp: agent.fctGrossUp, vatBp: agent.fctVatBp, citBp: agent.fctCitBp, ...f, glEntryId: e?.id ?? null, createdBy: a.actor } });
    await this.audit.log(tx, { actor: a.actor, propertyId: a.propertyId, action: 'tax.fct.accrue', entity: 'fct_entry', entityId: row.id, after: { agent: agent.code, commission: a.commission, cit: f.cit, vat: f.vat, sourceRef: a.sourceRef } });
    return row;
  }

  /** Hoá đơn hoa hồng hằng tháng của OTA (khách sạn thu tiền khách, OTA gửi hoá đơn hoa hồng): ghi chi phí hoa hồng và thuế nhà thầu */
  async invoice(dto: { propertyId: string; agentId: string; invoiceNo: string; invoiceDate: string; commission: string }, u: AuthUser) {
    const commission = BigInt(dto.commission);
    if (commission <= 0n) throw new BadRequestException('Hoa hồng phải lớn hơn 0');
    return this.prisma.serializable(async (tx) => {
      const agent = await tx.salesAgent.findUnique({ where: { id: dto.agentId } });
      if (!agent) throw new NotFoundException('Không có đối tác');
      if (!agent.isForeign) throw new BadRequestException(`${agent.name} chưa đánh dấu là đối tác nước ngoài: hoa hồng trong nước ghi qua công nợ phải trả thông thường`);
      const ref = `INV:${agent.id}:${dto.invoiceNo.trim().toUpperCase()}`;
      if (await tx.fctEntry.findUnique({ where: { sourceRef: ref } })) throw new ConflictException(`Hoá đơn ${dto.invoiceNo} của ${agent.name} đã ghi`);
      const e = await this.ledger.postTx(tx, { voucherType: 'TH', postingDate: dto.invoiceDate as IsoDate, propertyId: dto.propertyId, description: `Hoa hồng ${agent.name} hoá đơn ${dto.invoiceNo}`, source: 'COMMISSION', sourceRef: `OTAINV:${ref}`, actor: u.username, lines: [{ account: '6417', debit: commission, usaliDept: 'SM' }, { account: '331', credit: commission, partnerType: 'AGENT', partnerId: agent.id }] });
      const f = await this.accrueTx(tx, { propertyId: dto.propertyId, agentId: agent.id, commission, postingDate: dto.invoiceDate as IsoDate, sourceType: 'INVOICE', sourceRef: ref, invoiceNo: dto.invoiceNo.trim(), actor: u.username });
      return { commissionVoucher: e.voucherNo, fct: f };
    });
  }

  async setAgent(id: string, dto: { isForeign: boolean; fctVatBp?: number; fctCitBp?: number; fctGrossUp?: boolean }, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.salesAgent.findUnique({ where: { id } });
      if (!a) throw new NotFoundException('Không có đối tác');
      const n = await tx.salesAgent.update({ where: { id }, data: { isForeign: dto.isForeign, fctVatBp: dto.fctVatBp, fctCitBp: dto.fctCitBp, fctGrossUp: dto.fctGrossUp } });
      await this.audit.log(tx, { actor: u.username, action: 'tax.fct.agent', entity: 'sales_agent', entityId: id, before: { isForeign: a.isForeign, fctVatBp: a.fctVatBp, fctCitBp: a.fctCitBp, fctGrossUp: a.fctGrossUp }, after: { isForeign: n.isForeign, fctVatBp: n.fctVatBp, fctCitBp: n.fctCitBp, fctGrossUp: n.fctGrossUp }, sensitive: true });
      return n;
    });
  }

  /** Bảng kê thuế nhà thầu theo tháng, nhóm theo OTA và cơ sở (để kê khai mẫu 01/NTNN) */
  async schedule(month: string, propertyIds: string[] | null) {
    const rows = await this.prisma.fctEntry.findMany({ where: { period: month, ...(propertyIds ? { propertyId: { in: propertyIds } } : {}) }, include: { agent: { select: { code: true, name: true, taxCode: true } } }, orderBy: [{ agentId: 'asc' }, { propertyId: 'asc' }, { postingDate: 'asc' }] });
    const groups = new Map<string, { agent: string; agentCode: string; propertyId: string; entries: number; commission: bigint; citBase: bigint; cit: bigint; vatBase: bigint; vat: bigint }>();
    for (const r of rows) {
      const k = `${r.agentId}|${r.propertyId}`;
      const g = groups.get(k) ?? { agent: r.agent.name, agentCode: r.agent.code, propertyId: r.propertyId, entries: 0, commission: 0n, citBase: 0n, cit: 0n, vatBase: 0n, vat: 0n };
      g.entries++;
      g.commission += r.commission; g.citBase += r.citBase; g.cit += r.cit; g.vatBase += r.vatBase; g.vat += r.vat;
      groups.set(k, g);
    }
    const list = [...groups.values()].map((g) => ({ ...g, total: g.cit + g.vat }));
    const sum = (k: 'commission' | 'cit' | 'vat' | 'total') => list.reduce((s, g) => s + g[k], 0n);
    return { month, rows: list, totals: { commission: sum('commission'), cit: sum('cit'), vat: sum('vat'), total: sum('total') }, entries: rows.map((r) => ({ ...r, postingDate: fromDbDate(r.postingDate) })) };
  }
}
