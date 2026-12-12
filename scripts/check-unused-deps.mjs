#!/usr/bin/env node
/**
 * Phase 72: phụ thuộc khai trong package.json nhưng không được import ở đâu (thư viện thừa làm nặng bản build, tăng bề mặt tấn công).
 * Chỉ xét "dependencies" (không xét devDependencies, công cụ build). Danh sách ALLOW: gói dùng gián tiếp (plugin, runtime ngầm).
 * Chạy: node scripts/check-unused-deps.mjs  (CI)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const PKGS = ['apps/api', 'apps/web', 'apps/mcp', 'packages/shared', 'packages/db'];
// dùng gián tiếp: reflect-metadata nạp bởi Nest, @prisma/client do prisma generate, react-dom do Next, tailwind plugin, socket.io adapter…
const ALLOW = new Set(['reflect-metadata', '@prisma/client', 'prisma', 'react-dom', 'rxjs', 'tailwindcss-animate', 'tailwindcss', 'postcss', 'autoprefixer', '@nestjs/platform-express', '@nestjs/platform-socket.io', 'class-transformer', 'class-validator', 'server-only', 'next', 'react', 'typescript', 'tsx', 'ts-node']);
const SKIP = new Set(['node_modules', '.next', 'dist']);
const problems = [];
for (const pkg of PKGS) {
  let pj;
  try { pj = JSON.parse(readFileSync(join(root, pkg, 'package.json'), 'utf8')); } catch { continue; }
  const deps = Object.keys(pj.dependencies ?? {}).filter((d) => !d.startsWith('@lc/') && !ALLOW.has(d));
  let text = '';
  (function walk(d) {
    for (const n of readdirSync(d)) {
      if (SKIP.has(n)) continue;
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|jsx?|mjs|cjs|json|css)$/.test(n) && n !== 'package.json') text += readFileSync(p, 'utf8') + '\n';
    }
  })(join(root, pkg));
  for (const d of deps) {
    const esc = d.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    if (!new RegExp(`['"\`]${esc}(/[^'"\`]*)?['"\`]`).test(text)) problems.push(`${pkg}: "${d}" khai trong dependencies nhưng không thấy import`);
  }
}
if (problems.length) {
  console.error(`Phụ thuộc thừa: ${problems.length}\n${problems.join('\n')}`);
  process.exit(1);
}
console.error('Phụ thuộc thừa: không có.');
