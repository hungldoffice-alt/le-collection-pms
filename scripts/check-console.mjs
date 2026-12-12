#!/usr/bin/env node
/**
 * Phase 72: không để console.log / console.debug / debugger trong mã chạy thật (API, web, MCP, shared).
 * Ghi log dùng Logger của Nest (API) hoặc console.error / console.warn có chủ đích. Bỏ qua test, script, seed.
 * Chạy: node scripts/check-console.mjs  (CI)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const DIRS = ['apps/api/src', 'apps/web/app', 'apps/web/components', 'apps/web/lib', 'apps/mcp/src', 'packages/shared/src'];
const SKIP = new Set(['node_modules', '.next', 'dist', 'scripts']);
const problems = [];
function walk(d) {
  let names;
  try { names = readdirSync(d); } catch { return; }
  for (const n of names) {
    if (SKIP.has(n)) continue;
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx?|jsx?|mjs)$/.test(n) && !/\.(test|spec)\.[tj]sx?$/.test(n)) check(p);
  }
}
function check(f) {
  const lines = readFileSync(f, 'utf8').split('\n');
  lines.forEach((l, i) => {
    const code = l.replace(/\/\/.*$/, '');
    if (/\bconsole\.(log|debug|trace)\s*\(/.test(code)) problems.push(`${relative(root, f)}:${i + 1}: console.${/console\.(\w+)/.exec(code)[1]} còn sót`);
    if (/^\s*debugger\s*;?\s*$/.test(code)) problems.push(`${relative(root, f)}:${i + 1}: debugger còn sót`);
  });
}
for (const d of DIRS) walk(join(root, d));
if (problems.length) {
  console.error(`Kiểm tra mã sót gỡ lỗi: ${problems.length} chỗ\n${problems.join('\n')}`);
  process.exit(1);
}
console.error('Kiểm tra mã sót gỡ lỗi: không có console.log / debugger.');
