#!/usr/bin/env node
/**
 * Phase 24: cổng an toàn migration cho CI.
 * 1. Migration mới không được chứa lệnh phá dữ liệu (DROP TABLE/COLUMN/TYPE, TRUNCATE, DELETE FROM, đổi kiểu cột, đổi tên)
 *    trừ khi file ghi rõ dòng `-- allow-destructive: <lý do>` (người duyệt PR phải đọc lý do).
 * 2. Migration đã có trên nhánh gốc không được sửa (máy đã chạy rồi sẽ lệch). Cần BASE_REF (vd origin/main).
 * 3. Schema.prisma khớp với chuỗi migration (prisma migrate diff), khi có SHADOW_DATABASE_URL.
 * Chạy: node packages/db/scripts/check-migrations.mjs
 */
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const db = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(db, 'prisma/migrations');
const errors = [];

// Lệnh phá dữ liệu; DROP CONSTRAINT / INDEX / TRIGGER / FUNCTION không mất dữ liệu nên cho phép
const DESTRUCTIVE = [
  /\bDROP\s+TABLE\b/i,
  /\bDROP\s+COLUMN\b/i,
  /\bDROP\s+TYPE\b/i,
  /\bDROP\s+SCHEMA\b/i,
  /\bTRUNCATE\b/i,
  /^\s*DELETE\s+FROM\b/im,
  /\bALTER\s+COLUMN\s+"?\w+"?\s+(SET\s+DATA\s+)?TYPE\b/i,
  /\bRENAME\s+(COLUMN|TO)\b/i,
];
const stripComments = (sql) => sql.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
// Thân hàm plpgsql ($$ ... $$) có thể chứa DELETE hợp lệ (trigger): không xét
const stripBodies = (sql) => sql.replace(/\$(\w*)\$[\s\S]*?\$\1\$/g, '');

const migrations = readdirSync(dir).filter((d) => existsSync(join(dir, d, 'migration.sql'))).sort();
for (const m of migrations) {
  const raw = readFileSync(join(dir, m, 'migration.sql'), 'utf8');
  if (/--\s*allow-destructive:\s*\S/i.test(raw)) continue;
  const sql = stripBodies(stripComments(raw));
  for (const re of DESTRUCTIVE) if (re.test(sql)) errors.push(`${m}: có lệnh phá dữ liệu (${re.source}). Nếu cố ý, thêm dòng "-- allow-destructive: <lý do>" và sao lưu trước khi deploy.`);
}

const base = process.env.BASE_REF;
if (base) {
  const changed = execSync(`git diff --name-status ${base}...HEAD -- ${dir}`, { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
  for (const line of changed) {
    const [st, file] = line.split(/\s+/);
    if (st !== 'A' && file.endsWith('migration.sql')) errors.push(`${file}: migration đã có trên ${base} bị sửa (${st}). Tạo migration mới thay vì sửa migration cũ.`);
  }
}

// Khác biệt đã biết, không phải lệch thật (Prisma so chuỗi biểu thức mặc định)
const KNOWN_DIFF = [/ALTER TABLE "rooms" ALTER COLUMN "qr_token" SET DEFAULT substr\(md5/];
const shadow = process.env.SHADOW_DATABASE_URL;
if (shadow) {
  const out = execSync(`npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "${shadow}" --script`, { cwd: db, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const lines = out.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('--') && !KNOWN_DIFF.some((re) => re.test(l)));
  if (lines.length) errors.push(`schema.prisma lệch so với migration (thiếu migration?):\n  ${lines.join('\n  ')}`);
}

if (errors.length) {
  console.error(`Kiểm tra migration: ${errors.length} lỗi\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`Kiểm tra migration: ${migrations.length} migration, không có lệnh phá dữ liệu${base ? ', không sửa migration cũ' : ''}${shadow ? ', schema khớp' : ''}.`);
