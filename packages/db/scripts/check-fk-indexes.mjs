#!/usr/bin/env node
/**
 * Phase 72: liệt kê khoá ngoại chưa có chỉ mục bắt đầu bằng cột khoá (xoá / sửa bảng cha phải quét cả bảng con, join chậm).
 * Chỉ báo cáo, không làm hỏng CI: bảng cấu hình nhỏ (vài chục dòng) không cần chỉ mục.
 * Chạy: DATABASE_URL=… node packages/db/scripts/check-fk-indexes.mjs
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const rows = await prisma.$queryRawUnsafe(`
  select c.conrelid::regclass::text as tbl, string_agg(a.attname, ',') as cols,
         coalesce((select n_live_tup from pg_stat_user_tables s where s.relid = c.conrelid), 0)::int as rows
  from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
  where c.contype = 'f' and not exists (
    select 1 from pg_index i where i.indrelid = c.conrelid
      and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] @> c.conkey
      and c.conkey @> (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1])
  group by c.conrelid, c.conname order by 3 desc, 1`);
await prisma.$disconnect();
if (!rows.length) console.error('Khoá ngoại: mọi khoá ngoại đều có chỉ mục.');
else {
  console.error(`Khoá ngoại chưa có chỉ mục: ${rows.length} (bảng nhiều dòng nên thêm @@index trong schema.prisma)`);
  for (const r of rows) console.error(`  ${r.tbl}(${r.cols})  ~${r.rows} dòng`);
}
