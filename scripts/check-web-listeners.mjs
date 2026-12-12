#!/usr/bin/env node
/**
 * Phase 36: chặn rò sự kiện trên web lễ tân (mở cả ca 8 tiếng).
 * 1. WebSocket chỉ mở qua apps/web/lib/realtime.ts (useRealtime gỡ đúng từng hàm khi rời màn hình).
 * 2. Mỗi addEventListener('x', …) trong một file phải có removeEventListener('x', …) trong cùng file.
 * 3. Mỗi file có setInterval phải có clearInterval.
 * Chạy: node scripts/check-web-listeners.mjs  (CI chạy cùng kiểm tra bí mật)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const web = join(root, 'apps/web');
const SKIP = new Set(['node_modules', '.next', 'public', 'scripts']);
const files = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    if (SKIP.has(n)) continue;
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx?|jsx?)$/.test(n)) files.push(p);
  }
})(web);

const problems = [];
for (const f of files) {
  const rel = relative(root, f);
  const s = readFileSync(f, 'utf8');
  if (rel !== 'apps/web/lib/realtime.ts' && /from 'socket\.io-client'/.test(s)) problems.push(`${rel}: mở WebSocket trực tiếp, dùng useRealtime() trong lib/realtime.ts`);
  const added = [...s.matchAll(/addEventListener\(\s*'([^']+)'/g)].map((m) => m[1]);
  const removed = new Set([...s.matchAll(/removeEventListener\(\s*'([^']+)'/g)].map((m) => m[1]));
  for (const ev of new Set(added)) if (!removed.has(ev)) problems.push(`${rel}: addEventListener('${ev}') không có removeEventListener('${ev}')`);
  if (/\bsetInterval\(/.test(s) && !/\bclearInterval\(/.test(s)) problems.push(`${rel}: setInterval không có clearInterval`);
}
if (problems.length) {
  console.error('Rò sự kiện trên web:\n' + problems.map((p) => '  - ' + p).join('\n'));
  process.exit(1);
}
console.log(`check-web-listeners: ${files.length} tệp, không rò WebSocket / sự kiện / interval.`);
