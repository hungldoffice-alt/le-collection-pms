import { BadRequestException, Body, Controller, Delete, Get, Injectable, Param, ParseUUIDPipe, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { Role } from '@lc/db';
import { COA_MAP_HINTS, entryToPairs, fmtDate, fromDbDate, mapAccount, toDbDate, type CoaMapRow, type VoucherPair } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { ExportService } from '../common/export.service';
import { PrismaService } from '../prisma/prisma.service';
import { BOOK_ROLES } from './accounting.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
type Target = 'MISA' | 'FAST';

export class CoaMappingDto {
  @IsIn(['ALL', 'MISA', 'FAST']) target: string;
  @Matches(/^\d{3,10}$/) accountCode: string;
  @IsOptional() @IsIn(['', 'ROOMS', 'FB', 'SPA', 'OOD', 'MINIBAR', 'MISC', 'NONOP']) usaliDept?: string;
  @Matches(/^[0-9A-Za-z._-]{2,20}$/) exportCode: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

export class JournalExportQuery {
  @Matches(DATE) from: string;
  @Matches(DATE) to: string;
  @IsOptional() @IsString() propertyId?: string;
  @IsOptional() @IsIn(['MISA', 'FAST']) target?: Target;
  /** day = mỗi chứng từ PMS một chứng từ; month = chứng từ ghi sổ tổng hợp mỗi tháng */
  @IsOptional() @IsIn(['day', 'month']) group?: 'day' | 'month';
  @IsOptional() @IsIn(['json', 'xlsx', 'csv']) format?: string;
}

interface VoucherRow extends VoucherPair {
  postingDate: string;
  docDate: string;
  voucherNo: string;
  debitExport: string;
  creditExport: string;
  partner: string;
}

/**
 * Phase 91: chứng từ ghi sổ theo Thông tư 99/2025/TT-BTC xuất sang MISA / FAST.
 * - Nguồn là sổ cái PMS (gl_entries / gl_lines: kiểm toán đêm, thu chi, công nợ, khấu hao...), đã cân từng chứng từ (trigger gl_entry_balanced).
 * - Mỗi chứng từ kép tách thành cặp Nợ/Có (entryToPairs); tài khoản được đổi sang tài khoản chi tiết bên phần mềm kế toán theo
 *   bảng ánh xạ coa_mappings (theo phần mềm + bộ phận USALI); không có dòng ánh xạ thì giữ số tài khoản PMS.
 * - Gộp theo tháng: cộng các cặp cùng TK Nợ / TK Có / bộ phận / đối tượng thành chứng từ ghi sổ CTGS-yyyymm.
 * - Tổng Nợ phải bằng tổng Có, lệch thì từ chối xuất.
 */
@Injectable()
export class JournalExportService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async mappings() {
    const rows = await this.prisma.coaMapping.findMany({ orderBy: [{ target: 'asc' }, { accountCode: 'asc' }, { usaliDept: 'asc' }] });
    return { rows, hints: COA_MAP_HINTS };
  }

  async upsertMapping(dto: CoaMappingDto, u: AuthUser) {
    const usaliDept = dto.usaliDept ?? '';
    const acct = await this.prisma.ledgerAccount.findUnique({ where: { code: dto.accountCode }, select: { code: true } });
    if (!acct) throw new BadRequestException(`Không có tài khoản ${dto.accountCode} trong hệ thống tài khoản PMS`);
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.coaMapping.findUnique({ where: { target_accountCode_usaliDept: { target: dto.target, accountCode: dto.accountCode, usaliDept } } });
      const row = await tx.coaMapping.upsert({
        where: { target_accountCode_usaliDept: { target: dto.target, accountCode: dto.accountCode, usaliDept } },
        create: { target: dto.target, accountCode: dto.accountCode, usaliDept, exportCode: dto.exportCode, note: dto.note?.trim() || null, updatedBy: u.username },
        update: { exportCode: dto.exportCode, note: dto.note?.trim() || null, updatedBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, action: 'gl.coa_mapping', entity: 'coa_mapping', entityId: row.id, before, after: row });
      return row;
    });
  }

  async deleteMapping(id: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.coaMapping.delete({ where: { id } });
      await this.audit.log(tx, { actor: u.username, action: 'gl.coa_mapping_delete', entity: 'coa_mapping', entityId: id, before });
      return { ok: true };
    });
  }

  async vouchers(q: JournalExportQuery) {
    if (q.from > q.to) throw new BadRequestException('Từ ngày phải trước đến ngày');
    if (Date.parse(q.to) - Date.parse(q.from) > 366 * 864e5) throw new BadRequestException('Xuất tối đa 12 tháng mỗi lần');
    const target: Target = q.target ?? 'MISA';
    const map: CoaMapRow[] = await this.prisma.coaMapping.findMany({ select: { target: true, accountCode: true, usaliDept: true, exportCode: true } });
    const entries = await this.prisma.glEntry.findMany({
      where: { postingDate: { gte: toDbDate(q.from), lte: toDbDate(q.to) }, ...(q.propertyId ? { OR: [{ propertyId: q.propertyId }, { lines: { some: { propertyId: q.propertyId } } }] } : {}) },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
      orderBy: [{ postingDate: 'asc' }, { voucherNo: 'asc' }],
    });
    const agentIds = [...new Set(entries.flatMap((e) => e.lines.filter((l) => l.partnerType === 'AGENT' && l.partnerId).map((l) => l.partnerId!)))];
    const agents = new Map((await this.prisma.salesAgent.findMany({ where: { id: { in: agentIds } }, select: { id: true, code: true } })).map((a) => [a.id, a.code]));
    const out: VoucherRow[] = [];
    for (const e of entries) {
      let pairs: VoucherPair[];
      try {
        pairs = entryToPairs(e.lines.map((l) => ({ accountCode: l.accountCode, debit: l.debit, credit: l.credit, usaliDept: l.usaliDept, description: l.description })));
      } catch (err) {
        throw new BadRequestException(`Chứng từ ${e.voucherNo} không cân: ${(err as Error).message}`);
      }
      const partnerLine = e.lines.find((l) => l.partnerType === 'AGENT' && l.partnerId);
      const partner = partnerLine ? agents.get(partnerLine.partnerId!) ?? '' : '';
      for (const p of pairs) {
        out.push({
          ...p,
          description: p.description ?? e.description,
          postingDate: fromDbDate(e.postingDate),
          docDate: fromDbDate(e.docDate),
          voucherNo: e.voucherNo,
          debitExport: mapAccount(map, target, p.debitAccount, p.usaliDept),
          creditExport: mapAccount(map, target, p.creditAccount, p.usaliDept),
          partner,
        });
      }
    }
    let rows = out;
    if (q.group === 'month') {
      const by = new Map<string, VoucherRow>();
      for (const r of out) {
        const ym = r.postingDate.slice(0, 7);
        const key = `${ym}|${r.debitExport}|${r.creditExport}|${r.usaliDept ?? ''}|${r.partner}`;
        const last = `${ym}-${String(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate()).padStart(2, '0')}`;
        const cur = by.get(key) ?? { ...r, amount: 0n, postingDate: last, docDate: last, voucherNo: `CTGS-${ym.replace('-', '')}`, description: `Tổng hợp tháng ${ym.slice(5, 7)}/${ym.slice(0, 4)}: Nợ ${r.debitExport} / Có ${r.creditExport}${r.usaliDept ? ` (${r.usaliDept})` : ''}` };
        cur.amount += r.amount;
        by.set(key, cur);
      }
      rows = [...by.values()].sort((a, b) => a.postingDate.localeCompare(b.postingDate) || a.debitExport.localeCompare(b.debitExport) || a.creditExport.localeCompare(b.creditExport));
    }
    const total = rows.reduce((a, r) => a + r.amount, 0n);
    const linesDebit = entries.reduce((a, e) => a + e.lines.reduce((s, l) => s + l.debit, 0n), 0n);
    const linesCredit = entries.reduce((a, e) => a + e.lines.reduce((s, l) => s + l.credit, 0n), 0n);
    if (linesDebit !== linesCredit || total !== linesDebit) throw new BadRequestException(`Số liệu xuất không cân: Nợ ${linesDebit}, Có ${linesCredit}, cặp ${total}`);
    return { target, group: q.group ?? 'day', from: q.from, to: q.to, entries: entries.length, rows, totalDebit: linesDebit, totalCredit: linesCredit, balanced: true, unmapped: [...new Set(rows.flatMap((r) => [r.debitExport === r.debitAccount ? r.debitAccount : null, r.creditExport === r.creditAccount ? r.creditAccount : null]).filter(Boolean))] as string[] };
  }

  /** Cột theo mẫu nhập của từng phần mềm (kế toán chọn dòng tiêu đề khi nhập) */
  grid(target: Target, rows: VoucherRow[]) {
    if (target === 'FAST') {
      return [
        ['Ngày ct', 'Số ct', 'Diễn giải', 'Tk nợ', 'Tk có', 'Tiền', 'Mã khách', 'Mã bộ phận'],
        ...rows.map((r) => [fmtDate(r.docDate), r.voucherNo, r.description ?? '', r.debitExport, r.creditExport, r.amount.toString(), r.partner, r.usaliDept ?? '']),
      ];
    }
    return [
      ['Ngày hạch toán (*)', 'Ngày chứng từ (*)', 'Số chứng từ (*)', 'Diễn giải', 'TK Nợ (*)', 'TK Có (*)', 'Số tiền', 'Đối tượng', 'Mã thống kê'],
      ...rows.map((r) => [fmtDate(r.postingDate), fmtDate(r.docDate), r.voucherNo, r.description ?? '', r.debitExport, r.creditExport, r.amount.toString(), r.partner, r.usaliDept ?? '']),
    ];
  }
}

@Controller()
export class JournalExportController {
  constructor(private readonly svc: JournalExportService, private readonly ex: ExportService) {}

  @Get('accounting/coa-mappings')
  @Allow([...BOOK_ROLES, Role.EXTERNAL_AUDITOR], 'any')
  list() {
    return this.svc.mappings();
  }

  @Put('accounting/coa-mappings')
  @Allow(BOOK_ROLES, 'any')
  @Perm('GL.EXPORT')
  upsert(@Body() dto: CoaMappingDto, @CurrentUser() u: AuthUser) {
    return this.svc.upsertMapping(dto, u);
  }

  @Delete('accounting/coa-mappings/:id')
  @Allow(BOOK_ROLES, 'any')
  @Perm('GL.EXPORT')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.deleteMapping(id, u);
  }

  /** Chứng từ ghi sổ: xem trước (json) hoặc tải Excel / CSV để nhập MISA / FAST */
  @Get('accounting/journal-vouchers')
  @Allow([...BOOK_ROLES, Role.EXTERNAL_AUDITOR], 'any')
  async vouchers(@Query() q: JournalExportQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const v = await this.svc.vouchers(q);
    if (!q.format || q.format === 'json') return res.json(v);
    const tag = q.group === 'month' ? 'THANG' : 'NGAY';
    return this.ex.send(res, u, q.format, {
      module: `CHUNG_TU_GHI_SO_${v.target}_${tag}`,
      propertyId: q.propertyId ?? null,
      title: `Chứng từ ghi sổ ${v.target} ${fmtDate(q.from)} - ${fmtDate(q.to)}`,
      subtitle: `${v.entries} chứng từ PMS, tổng phát sinh ${v.totalDebit.toLocaleString('vi-VN')} VND (Nợ = Có)`,
      date: q.to,
      grid: this.svc.grid(v.target, v.rows),
      csvName: `${v.target}_CTGS_${q.propertyId ?? 'CHUOI'}_${q.from}_${q.to}.csv`,
    });
  }
}
