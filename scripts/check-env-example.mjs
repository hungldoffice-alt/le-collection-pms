#!/usr/bin/env node
/**
 * Phase 100: mọi biến môi trường mã nguồn đọc (process.env.X, process.env['X'], envNum('X', …)) phải có trong deploy/.env.example
 * (dòng KEY=… hoặc ghi chú # KEY=…), để người triển khai biết đủ các khoá cần đặt. Biến của hệ thống / công cụ (NODE_ENV, CI…) bỏ qua.
 * Biến tạo động theo mẫu (vd CARD_MDR_BP_<SCHEME>) ghi trong .env.example dạng ghi chú có chữ <…>.
 * Chạy: node scripts/check-env-example.mjs  (CI). Tham số --unused: liệt kê khoá có trong .env.example mà mã không đọc (chỉ để xem).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const DIRS = ['apps/api/src', 'apps/web/app', 'apps/web/components', 'apps/web/lib', 'apps/web/middleware.ts', 'apps/web/next.config.mjs', 'apps/web/next.config.js', 'apps/mcp/src', 'packages/shared/src', 'packages/db/src'];
const SKIP = new Set(['node_modules', '.next', 'dist']);
/** biến do hệ điều hành, Node, Next, Jest, CI đặt; không phải cấu hình triển khai */
const SYSTEM = new Set(['NODE_ENV', 'CI', 'TZ', 'HOSTNAME', 'HOME', 'PATH', 'NEXT_RUNTIME', 'NEXT_PHASE', 'JEST_WORKER_ID', 'VITEST', 'npm_package_version', 'GITHUB_SHA', 'LOAD_TEST']);

const used = new Map();
function walk(p) {
  let st;
  try { st = statSync(p); } catch { return; }
  if (st.isDirectory()) {
    for (const n of readdirSync(p)) if (!SKIP.has(n)) walk(join(p, n));
    return;
  }
  if (!/\.(tsx?|jsx?|mjs)$/.test(p) || /\.(test|spec)\.[tj]sx?$/.test(p)) return;
  const src = readFileSync(p, 'utf8');
  const re = /process\.env\.([A-Z][A-Z0-9_]*)|process\.env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]|\benvNum\(\s*['"]([A-Z][A-Z0-9_]*)['"]/g;
  let m;
  while ((m = re.exec(src))) {
    const k = m[1] ?? m[2] ?? m[3];
    if (SYSTEM.has(k)) continue;
    if (!used.has(k)) used.set(k, new Set());
    used.get(k).add(relative(root, p));
  }
}
for (const d of DIRS) walk(join(root, d));

const example = readFileSync(join(root, 'deploy/.env.example'), 'utf8');
const documented = new Set([...example.matchAll(/^\s*#?\s*([A-Z][A-Z0-9_]*)\s*=/gm)].map((m) => m[1]));
const missing = [...used.keys()].filter((k) => !documented.has(k)).sort();

if (process.argv.includes('--unused')) {
  const unused = [...documented].filter((k) => !used.has(k)).sort();
  console.warn(`Khoá trong .env.example mà mã không đọc trực tiếp (có thể do docker compose / script dùng): ${unused.join(', ') || 'không có'}`);
}
if (missing.length) {
  console.error(`deploy/.env.example thiếu ${missing.length} biến mà mã nguồn đọc:`);
  for (const k of missing) console.error(`  ${k}  (${[...used.get(k)].slice(0, 3).join(', ')})`);
  console.error('Thêm dòng KEY= (hoặc # KEY= kèm giải thích, mặc định) vào deploy/.env.example.');
  process.exit(1);
}
console.warn(`OK: ${used.size} biến môi trường mã nguồn đọc đều có trong deploy/.env.example`);
