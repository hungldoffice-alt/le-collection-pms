import { Injectable } from '@nestjs/common';
import type { Response } from 'express';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { legalEntityFor } from './legal-entity';
import { AuditService } from './audit.service';
import { attachment, exportFilename, gridToTable, tableToXlsx, XLSX_TYPE, type ExportMeta, type TableData } from './xlsx';

const csvText = (rows: unknown[][]) => '﻿' + rows.map((r) => r.map((v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n') + '\r\n';

export interface ExportSpec {
  /** Mã module cho tên file, vd SO_CAI, CAN_DOI_PHAT_SINH */
  module: string;
  propertyId?: string | null;
  title: string;
  subtitle?: string;
  /** Ngày ghi trong tên file (thường là ngày cuối kỳ); mặc định hôm nay */
  date?: string;
  table?: TableData;
  grid?: unknown[][];
  /** Tên file khi tải CSV (giữ tên cũ cho file nhập MISA, HTKK) */
  csvName?: string;
}

/** Xuất file chuẩn: Excel có tiêu đề công ty/cơ sở (mặc định cho người dùng) hoặc CSV (nhập phần mềm khác). Ghi nhật ký. */
@Injectable()
export class ExportService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async meta(propertyId?: string | null, user?: string): Promise<ExportMeta> {
    const [c, p] = await Promise.all([
      legalEntityFor(this.prisma, propertyId).catch(() => null), // Phase 56: pháp nhân của cơ sở (mặc định công ty chính)
      propertyId ? this.prisma.property.findUnique({ where: { id: propertyId }, select: { name: true } }).catch(() => null) : Promise.resolve(null),
    ]);
    return { company: c?.name ?? 'Le Collection', taxCode: c?.taxCode || undefined, address: c?.address || undefined, property: p?.name ?? (propertyId ? propertyId : 'Toàn chuỗi'), propertyId: propertyId ?? null, user, at: new Date() };
  }

  async xlsxBuffer(spec: ExportSpec, user?: string) {
    const table = spec.table ?? gridToTable(spec.title, spec.grid ?? [], spec.subtitle);
    if (spec.table && spec.subtitle && !table.subtitle) table.subtitle = spec.subtitle;
    return tableToXlsx(table, await this.meta(spec.propertyId, user));
  }

  /** format = 'xlsx' → Excel chuẩn; còn lại → CSV (giữ tương thích đường dẫn cũ). */
  async send(res: Response, u: AuthUser, format: string | undefined, spec: ExportSpec) {
    const xlsx = format === 'xlsx';
    await this.audit.log(this.prisma as unknown as Tx, { actor: u.username, propertyId: spec.propertyId ?? undefined, action: 'export.download', entity: 'export', entityId: spec.module, after: { format: xlsx ? 'xlsx' : 'csv', title: spec.title, date: spec.date ?? null } });
    if (xlsx) {
      const buf = await this.xlsxBuffer(spec, u.username);
      res.setHeader('Content-Type', XLSX_TYPE);
      res.setHeader('Content-Disposition', attachment(exportFilename(spec.module, spec.propertyId, spec.date)));
      return res.send(buf);
    }
    const grid = spec.grid ?? (spec.table ? [spec.table.columns.map((c) => c.label), ...spec.table.rows.map((r) => spec.table!.columns.map((c) => r[c.key]))] : []);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', attachment(spec.csvName ?? exportFilename(spec.module, spec.propertyId, spec.date, 'csv')));
    return res.send(csvText(grid));
  }
}
