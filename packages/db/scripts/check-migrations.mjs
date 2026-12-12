#!/usr/bin/env node
/**
 * Phase 24: cổng an toàn migration cho CI.
 * 1. Migration mới không được chứa lệnh phá dữ liệu (DROP TABLE/COLUMN/TYPE, TRUNCATE, DELETE FROM, đổi kiểu cột, đổi tên)
 *    trừ khi file ghi rõ dòng `-- allow-destructive: <lý do>` (người duyệt PR phải đọc lý do).
 * 2. Migration đã có trên nhánh gốc không được sửa (máy đã chạy rồi sẽ lệch). Cần BASE_REF (vd origin/main).
 * 4. Phase 79 (migration từ 20270131 trở đi): không khoá bảng lâu khi cập nhật không dừng máy:
 *    - ALTER TABLE bảng lớn phải có `SET lock_timeout` (hết giờ thì migration lỗi, chạy lại, không treo cả hệ thống);
 *    - CREATE INDEX trên bảng lớn phải CONCURRENTLY (tạo riêng ngoài giờ theo docs/ZERO_DOWNTIME_MIGRATIONS.md);
 *    - ADD COLUMN ... NOT NULL phải có DEFAULT (mở rộng rồi thu hẹp: thêm cột cho phép null, điền dữ liệu, rồi mới đặt NOT NULL).
 *    Bỏ qua có lý do: `-- allow-blocking: <lý do>`.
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

// Phase 79: kiểm tra khoá bảng cho migration mới
const LOCK_LINT_FROM = '20270131';
const LARGE = ['audit_logs', 'gl_lines', 'gl_entries', 'folio_lines', 'folios', 'payments', 'room_nights', 'reservations', 'reservation_rooms', 'reservation_night_rates', 'stock_moves', 'webhook_deliveries', 'user_sessions', 'attendances', 'guests'];
const large = (t) => LARGE.includes(t.replace(/"/g, '').replace(/^public\./, ''));
for (const m of migrations.filter((x) => x >= LOCK_LINT_FROM)) {
  const raw = readFileSync(join(dir, m, 'migration.sql'), 'utf8');
  if (/--\s*allow-blocking:\s*\S/i.test(raw)) continue;
  const sql = stripBodies(stripComments(raw));
  const hasTimeout = /\bSET\s+(LOCAL\s+)?lock_timeout\b/i.test(sql);
  for (const x of sql.matchAll(/\bALTER\s+TABLE\s+(?:ONLY\s+)?("?[\w.]+"?)/gi)) if (large(x[1]) && !hasTimeout) errors.push(`${m}: ALTER TABLE ${x[1]} (bảng lớn) cần "SET lock_timeout = '3s';" ở đầu migration.`);
  for (const x of sql.matchAll(/\bCREATE\s+(UNIQUE\s+)?INDEX\s+(CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?"?\w+"?\s+ON\s+(?:ONLY\s+)?("?[\w.]+"?)/gi)) if (large(x[3]) && !x[2]) errors.push(`${m}: CREATE INDEX trên ${x[3]} (bảng lớn) phải CONCURRENTLY, tạo riêng theo docs/ZERO_DOWNTIME_MIGRATIONS.md.`);
  for (const stmt of sql.split(';')) if (/\bALTER\s+TABLE\b/i.test(stmt)) for (const c of stmt.split(/,\s*(?=ADD\s+COLUMN)/i)) if (/\bADD\s+COLUMN\b/i.test(c) && /\bNOT\s+NULL\b/i.test(c) && !/\bDEFAULT\b/i.test(c)) errors.push(`${m}: thêm cột NOT NULL không có DEFAULT (${c.trim().slice(0, 80)}…): thêm cột cho phép null, điền dữ liệu, rồi mới đặt NOT NULL.`);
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
