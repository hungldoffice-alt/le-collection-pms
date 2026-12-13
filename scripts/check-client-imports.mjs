#!/usr/bin/env node
/**
 * Trang máy chủ (không có 'use client') chỉ được lấy THÀNH PHẦN (tên viết hoa kiểu PascalCase) từ tệp 'use client'.
 * Hằng số (VIET_HOA), hàm thường (camelCase) lấy từ tệp client sẽ thành tham chiếu client: đọc thuộc tính hay gọi hàm
 * trên máy chủ làm trang lỗi 500 ("Cannot access X.y on the server") ngay khi có dữ liệu. Đặt hằng / hàm dùng chung
 * vào tệp .ts thường cạnh đó rồi import ở cả hai nơi.
 * Chạy: node scripts/check-client-imports.mjs  (CI)
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const web = join(root, 'apps/web');
const SKIP = new Set(['node_modules', '.next', 'public', 'scripts']);
const files = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    if (SKIP.has(n)) continue;
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.tsx?$/.test(n) && !/\.(test|spec)\.tsx?$/.test(n)) files.push(p);
  }
})(web);

const isClient = (src) => /^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*['"]use client['"]/.test(src);
const resolveLocal = (from, spec) => {
  const base = spec.startsWith('@/') ? join(web, spec.slice(2)) : resolve(dirname(from), spec);
  return [base + '.tsx', base + '.ts', join(base, 'index.tsx'), join(base, 'index.ts')].find((x) => existsSync(x));
};

const bad = [];
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  if (isClient(src)) continue;
  const re = /import\s*\{([^}]*)\}\s*from\s*['"]((?:\.|@\/)[^'"]*)['"]/g;
  let m;
  while ((m = re.exec(src))) {
    if (/^\s*import\s+type\b/.test(src.slice(m.index, m.index + 20))) continue;
    const target = resolveLocal(f, m[2]);
    if (!target || !isClient(readFileSync(target, 'utf8'))) continue;
    const names = m[1].split(',').map((s) => s.trim()).filter((s) => s && !s.startsWith('type '))
      .map((s) => s.split(/\s+as\s+/)[0].trim());
    for (const n of names) if (!/^[A-Z][a-z0-9]/.test(n) || /^[A-Z][A-Z0-9_]+$/.test(n)) bad.push(`${relative(root, f)}: '${n}' lấy từ tệp client ${relative(root, target)}`);
  }
}
if (bad.length) {
  console.error('Trang máy chủ lấy hằng số / hàm thường từ tệp \'use client\' (lỗi 500 khi chạy):');
  for (const b of bad) console.error('  ' + b);
  console.error('Chuyển hằng / hàm sang tệp .ts thường rồi import từ đó.');
  process.exit(1);
}
console.log(`check-client-imports: ${files.length} tệp, trang máy chủ chỉ lấy thành phần từ tệp client.`);
