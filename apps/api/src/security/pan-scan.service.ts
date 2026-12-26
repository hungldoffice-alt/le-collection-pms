import { Injectable } from '@nestjs/common';
import { findPans, isNonCardField } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';

/** Kiểu cột chứa văn bản: chữ, JSON, mảng chữ. Số thẻ gõ / dán nhầm có thể nằm ở bất kỳ cột nào như vậy. */
const TEXT_TYPES = new Set(['text', 'varchar', 'bpchar', 'json', 'jsonb', '_text', '_varchar']);
/** Cột do máy sinh (mã băm, chữ ký, khoá bí mật): không ai gõ số thẻ vào đó, chuỗi hex dài chỉ gây báo nhầm */
const MACHINE_COLUMN = /(hash|sha256|checksum|token|secret|signature)$/;
/**
 * Lọc thô trong Postgres: dòng có từ 13 chữ số, giữa các số có thể có một dấu ngăn (dấu cách, dấu cách không ngắt dòng, gạch).
 * Phải rộng bằng hoặc hơn cách nhận diện trong `findPans`, để dòng nào bộ lọc lúc ghi coi là có số thẻ thì lần quét cũng xét tới.
 */
const PREFILTER = '[0-9]([ \\u00a0\\u2009\\u202f\\u2010-\\u2013-]?[0-9]){12}';
const q = (name: string): string => `"${name.replace(/"/g, '""')}"`;

/**
 * Phase 62: quét CSDL tìm số thẻ đầy đủ. Quét mọi cột văn bản của mọi bảng (danh sách lấy từ chính CSDL, nên cột thêm sau này
 * cũng được quét), trừ cột mã băm / khoá và các cột số tài khoản, mã số thuế, số giấy tờ mà bộ lọc lúc ghi cũng bỏ qua.
 * Lọc thô bằng regex trong Postgres, rồi nhận diện bằng đúng hàm của bộ lọc lúc ghi (`findPans`: đầu số, Luhn, số thẻ nằm sát
 * hạn thẻ / số khác, bỏ qua mã bản ghi). Đọc hết mọi dòng theo từng trang theo khoá chính, không dừng ở một số dòng nhất định.
 * Kết quả chỉ trả bảng, cột, khoá của dòng và 4 số cuối; không trả nội dung.
 */
@Injectable()
export class PanScanService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** Số dòng mỗi trang khi đọc một bảng (bài thử hạ xuống để kiểm việc lật trang) */
  static pageSize = 500;

  async scan(u: AuthUser) {
    // tên bảng, cột, kiểu đều lấy từ information_schema của chính CSDL này, không từ người dùng
    const cols = await this.prisma.$queryRaw<{ table_name: string; column_name: string; udt_name: string }[]>`
      SELECT c.table_name, c.column_name, c.udt_name FROM information_schema.columns c
      JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.table_schema = current_schema() AND t.table_type = 'BASE TABLE' ORDER BY c.table_name, c.ordinal_position`;
    const keys = await this.prisma.$queryRaw<{ table_name: string; column_name: string }[]>`
      SELECT k.table_name, k.column_name FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage k ON k.constraint_schema = tc.constraint_schema AND k.constraint_name = tc.constraint_name AND k.table_name = tc.table_name
      WHERE tc.table_schema = current_schema() AND tc.constraint_type = 'PRIMARY KEY' ORDER BY k.table_name, k.ordinal_position`;
    const tables = new Map<string, { text: string[]; pk: { name: string; type: string }[] }>();
    for (const c of cols) {
      if (c.table_name.startsWith('_')) continue; // bảng của công cụ (lịch sử migration)
      const t = tables.get(c.table_name) ?? { text: [], pk: [] };
      tables.set(c.table_name, t);
      if (TEXT_TYPES.has(c.udt_name) && !MACHINE_COLUMN.test(c.column_name) && !isNonCardField(c.column_name)) t.text.push(c.column_name);
    }
    for (const k of keys) {
      const type = cols.find((c) => c.table_name === k.table_name && c.column_name === k.column_name)?.udt_name;
      if (type) tables.get(k.table_name)?.pk.push({ name: k.column_name, type });
    }

    const findings: { table: string; column: string; id: string; last4: string }[] = [];
    const scanned: string[] = [];
    const page = Math.max(1, PanScanService.pageSize);
    for (const [table, t] of tables) {
      if (!t.text.length || !t.pk.length) continue;
      scanned.push(...t.text.map((c) => `${table}.${c}`));
      const order = t.pk.map((k) => q(k.name)).join(', ');
      const select = [...t.pk.map((k, i) => `${q(k.name)}::text AS k${i}`), ...t.text.map((c, i) => `${q(c)} AS c${i}`)].join(', ');
      const match = t.text.map((c) => `${q(c)}::text ~ '${PREFILTER}'`).join(' OR ');
      // khoá của dòng cuối trang trước truyền bằng tham số, ép về đúng kiểu của cột khoá để dùng được chỉ mục khoá chính
      const params = t.pk.map((k, i) => `$${i + 1}::${q(k.type)}`).join(', ');
      const sql = (next: boolean) => `SELECT ${select} FROM ${q(table)} WHERE ${next ? `(${order}) > (${params}) AND ` : ''}(${match}) ORDER BY ${order} LIMIT ${page}`;
      let last: string[] | undefined;
      for (;;) {
        const rows: Record<string, unknown>[] = last ? await this.prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql(true), ...last) : await this.prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql(false));
        for (const r of rows) {
          const id = t.pk.map((_, i) => String(r[`k${i}`])).join('/');
          t.text.forEach((column, i) => {
            for (const last4 of pansIn(r[`c${i}`])) findings.push({ table, column, id, last4 });
          });
        }
        const tail = rows[rows.length - 1];
        if (rows.length < page || !tail) break;
        last = t.pk.map((_, i) => String(tail[`k${i}`]));
      }
    }
    await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: u.username, action: 'security.pan_scan', entity: 'database', after: { scanned: scanned.length, findings: findings.length } }));
    return { scannedAt: new Date().toISOString(), scanned, findings, clean: findings.length === 0 };
  }
}

/** 4 số cuối của mọi số thẻ trong một giá trị cột: chuỗi, mảng chuỗi, hay JSON lồng nhau (trường số tài khoản, mã số thuế… bỏ qua như lúc ghi) */
function pansIn(v: unknown, key?: string): string[] {
  if (typeof v === 'string') return key && isNonCardField(key) ? [] : findPans(v).map((h) => h.last4);
  if (Array.isArray(v)) return v.flatMap((x) => pansIn(x, key));
  if (v && typeof v === 'object') return Object.entries(v as Record<string, unknown>).flatMap(([k, x]) => pansIn(x, k));
  return [];
}
