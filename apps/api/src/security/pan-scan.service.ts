import { Injectable } from '@nestjs/common';
import { isPan, splitRecordIds } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';

/** Cột văn bản tự do có thể bị gõ / dán số thẻ: quét định kỳ để chứng minh không còn PAN trong CSDL */
const TARGETS: { table: string; column: string; expr?: string }[] = [
  { table: 'payments', column: 'reference' },
  { table: 'folio_lines', column: 'description' },
  { table: 'reservations', column: 'notes' },
  { table: 'reservations', column: 'special_requests' },
  { table: 'guests', column: 'notes' },
  { table: 'guests', column: 'preferences' },
  { table: 'bank_transactions', column: 'content' },
  { table: 'bank_transactions', column: 'raw', expr: 'raw::text' },
  { table: 'audit_logs', column: 'after', expr: 'after::text' },
  { table: 'audit_logs', column: 'before', expr: 'before::text' },
  { table: 'guest_messages', column: 'body' },
  { table: 'stay_incidents', column: 'description' },
];
const CAND = /\d(?:[ -]?\d){12,18}/g;

/**
 * Phase 62: quét CSDL tìm số thẻ đầy đủ. Lọc thô bằng regex trong Postgres (13–19 chữ số liền / cách), rồi kiểm đầu số
 * và Luhn trong ứng dụng. Kết quả chỉ trả bảng, cột, id dòng và 4 số cuối; không trả nội dung.
 */
@Injectable()
export class PanScanService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async scan(u: AuthUser) {
    const cols = await this.prisma.$queryRaw<{ table_name: string; column_name: string }[]>`SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema()`;
    const have = new Set(cols.map((c) => `${c.table_name}.${c.column_name}`));
    const findings: { table: string; column: string; id: string; last4: string }[] = [];
    const scanned: string[] = [];
    for (const t of TARGETS) {
      if (!have.has(`${t.table}.${t.column}`)) continue;
      scanned.push(`${t.table}.${t.column}`);
      const expr = t.expr ?? `"${t.column}"::text`;
      // tên bảng / cột lấy từ danh sách cố định ở trên, không từ người dùng
      const rows = await this.prisma.$queryRawUnsafe<{ id: string; v: string }[]>(`SELECT id::text AS id, ${expr} AS v FROM "${t.table}" WHERE ${expr} ~ '[0-9]([ -]?[0-9]){12,18}' LIMIT 5000`);
      // mã bản ghi (UUID) trong nhật ký / dữ liệu thô không phải số thẻ: chỉ dò phần văn bản ngoài mã, giống bộ lọc lúc ghi
      for (const r of rows) for (const [i, part] of splitRecordIds(r.v).entries()) {
        if (i % 2) continue;
        for (const m of part.match(CAND) ?? []) {
          const d = m.replace(/[ -]/g, '');
          if (isPan(d)) findings.push({ table: t.table, column: t.column, id: r.id, last4: d.slice(-4) });
        }
      }
    }
    await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: u.username, action: 'security.pan_scan', entity: 'database', after: { scanned: scanned.length, findings: findings.length } }));
    return { scannedAt: new Date().toISOString(), scanned, findings, clean: findings.length === 0 };
  }
}
