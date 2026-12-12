#!/usr/bin/env node
/**
 * Yêu cầu 12/12/2026: mọi ngày hiển thị dd/mm/yyyy. Chặn trong CI những cách hiển thị ngày theo ngôn ngữ trình duyệt:
 * - <input type="date"> trực tiếp (máy tiếng Anh hiện mm/dd/yyyy): dùng DateInput hoặc <Input type="date"> (đã bọc DateInput)
 * - toLocaleDateString(...) và toLocaleString(..., { day / dateStyle / chỉ timeZone }): dùng fmtDate / fmtDateTime của @lc/shared
 * Chạy: node scripts/check-date-format.mjs
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');

const roots = ['apps/web/app', 'apps/web/components', 'apps/web/lib', 'apps/api/src'];
const allow = new Set(['apps/web/components/pms/date-input.tsx']);
const rules = [
  { re: /<input[^>]*\stype="date"/, msg: 'input type="date" của trình duyệt: dùng <DateInput> (components/pms/date-input)' },
  { re: /\.toLocaleDateString\(/, msg: 'toLocaleDateString: dùng fmtDate của @lc/shared' },
  { re: /\.toLocaleString\([^)]*\{[^}]*(day:|dateStyle|timeZone: 'Asia\/Ho_Chi_Minh' \})/, msg: 'toLocaleString có ngày: dùng fmtDateTime của @lc/shared' },
];
const errors = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) {
      if (f !== 'node_modules' && f !== '.next' && f !== 'dist') walk(p);
    } else if (/\.(tsx?|mjs)$/.test(f) && !f.endsWith('.test.ts') && !allow.has(relative(repo, p))) {
      readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
        for (const r of rules) if (r.re.test(line)) errors.push(`${relative(repo, p)}:${i + 1}: ${r.msg}`);
      });
    }
  }
};
roots.forEach((r) => walk(join(repo, r)));
if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`check-date-format: ${errors.length} chỗ hiển thị ngày không theo dd/mm/yyyy`);
  process.exit(1);
}
console.log('check-date-format: mọi ngày hiển thị theo dd/mm/yyyy.');
