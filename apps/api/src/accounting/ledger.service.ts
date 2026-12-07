import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { VoucherType } from '@lc/db';
import { toDbDate, type IsoDate } from '@lc/shared';
import { Tx } from '../prisma/prisma.service';

export interface PostLine {
  account: string;
  debit?: bigint;
  credit?: bigint;
  description?: string;
  propertyId?: string | null;
  usaliDept?: string | null;
  partnerType?: string | null;
  partnerId?: string | null;
}
export interface PostEntry {
  voucherType: VoucherType;
  postingDate: IsoDate;
  docDate?: IsoDate;
  propertyId?: string | null;
  description: string;
  counterparty?: string | null;
  source: string;
  sourceRef?: string;
  reversalOfId?: string;
  actor?: string;
  lines: PostLine[];
}

/**
 * Ghi sổ kép. Mọi phân hệ (Night Audit, chia SC, hoa hồng, chứng từ tay, kết chuyển) đều ghi qua đây, trong transaction của nghiệp vụ.
 * CSDL tự kiểm tra lần nữa: cân Nợ = Có khi commit, tài khoản hạch toán được, kỳ chưa khoá, không sửa/xoá sau khi ghi.
 */
@Injectable()
export class LedgerService {
  async postTx(tx: Tx, e: PostEntry) {
    if (e.sourceRef) {
      const dup = await tx.glEntry.findUnique({ where: { sourceRef: e.sourceRef }, include: { lines: true } });
      if (dup) return dup;
    }
    const lines = e.lines.filter((l) => (l.debit ?? 0n) !== 0n || (l.credit ?? 0n) !== 0n);
    if (lines.length < 2) throw new BadRequestException('Chứng từ cần ít nhất 2 dòng có số tiền');
    for (const l of lines) {
      const d = l.debit ?? 0n;
      const c = l.credit ?? 0n;
      if (d < 0n || c < 0n || (d > 0n && c > 0n)) throw new BadRequestException(`Dòng TK ${l.account}: mỗi dòng chỉ ghi Nợ hoặc Có, số dương`);
    }
    const dr = lines.reduce((a, l) => a + (l.debit ?? 0n), 0n);
    const cr = lines.reduce((a, l) => a + (l.credit ?? 0n), 0n);
    if (dr !== cr) throw new BadRequestException(`Chứng từ không cân: Nợ ${dr}, Có ${cr}`);
    const codes = [...new Set(lines.map((l) => l.account))];
    const accts = await tx.ledgerAccount.findMany({ where: { code: { in: codes } } });
    for (const code of codes) {
      const a = accts.find((x) => x.code === code);
      if (!a) throw new BadRequestException(`Không có tài khoản ${code}`);
      if (!a.isPostable || !a.isActive) throw new BadRequestException(`Tài khoản ${code} là tài khoản tổng hợp hoặc đã ngừng dùng, hãy chọn tài khoản chi tiết`);
    }
    const month = e.postingDate.slice(0, 7);
    const period = await tx.accountingPeriod.findUnique({ where: { month } });
    if (period?.status === 'CLOSED') throw new ConflictException(`Kỳ ${month.slice(5)}/${month.slice(0, 4)} đã khoá sổ`);

    const voucherNo = await this.nextVoucherNo(tx, e.voucherType, e.postingDate);
    return tx.glEntry.create({
      data: {
        voucherNo,
        voucherType: e.voucherType,
        postingDate: toDbDate(e.postingDate),
        docDate: toDbDate(e.docDate ?? e.postingDate),
        propertyId: e.propertyId ?? null,
        description: e.description,
        counterparty: e.counterparty ?? null,
        source: e.source,
        sourceRef: e.sourceRef ?? null,
        reversalOfId: e.reversalOfId ?? null,
        createdBy: e.actor ?? null,
        lines: {
          create: lines.map((l, i) => ({
            lineNo: i + 1,
            accountCode: l.account,
            debit: l.debit ?? 0n,
            credit: l.credit ?? 0n,
            description: l.description ?? null,
            propertyId: l.propertyId ?? e.propertyId ?? null,
            usaliDept: l.usaliDept ?? null,
            partnerType: l.partnerType ?? null,
            partnerId: l.partnerId ?? null,
            postingDate: toDbDate(e.postingDate),
          })),
        },
      },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
  }

  /** Lập chứng từ đảo cho một chứng từ (Nợ ↔ Có), ghi vào ngày chỉ định. */
  async reverseTx(tx: Tx, entryId: string, postingDate: IsoDate, reason: string, actor?: string, source = 'REVERSAL') {
    const o = await tx.glEntry.findUnique({ where: { id: entryId }, include: { lines: { orderBy: { lineNo: 'asc' } }, reversedBy: true } });
    if (!o) throw new BadRequestException('Không có chứng từ');
    if (o.reversalOfId) throw new ConflictException('Không đảo một chứng từ đảo');
    if (o.reversedBy) throw new ConflictException(`Chứng từ đã được đảo bởi ${o.reversedBy.voucherNo}`);
    return this.postTx(tx, {
      voucherType: o.voucherType === 'KC' ? 'KC' : 'TH',
      postingDate,
      propertyId: o.propertyId,
      description: `Đảo ${o.voucherNo}: ${reason}`,
      counterparty: o.counterparty,
      source,
      reversalOfId: o.id,
      actor,
      lines: o.lines.map((l) => ({ account: l.accountCode, debit: l.credit, credit: l.debit, description: l.description ?? undefined, propertyId: l.propertyId, usaliDept: l.usaliDept, partnerType: l.partnerType, partnerId: l.partnerId })),
    });
  }

  /** Số chứng từ liên tục theo loại và tháng, vd PT2612-0001. Khoá theo (loại, tháng) để không trùng khi ghi đồng thời. */
  private async nextVoucherNo(tx: Tx, type: VoucherType, date: IsoDate) {
    const ym = date.slice(2, 4) + date.slice(5, 7);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'gl:' + type + ':' + ym}))`;
    const n = await tx.glEntry.count({ where: { voucherType: type, voucherNo: { startsWith: `${type}${ym}-` } } });
    return `${type}${ym}-${String(n + 1).padStart(4, '0')}`;
  }
}
