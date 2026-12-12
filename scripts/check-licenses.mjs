#!/usr/bin/env node
/**
 * Phase 32: kiểm tra giấy phép thư viện. Chặn thư viện chỉ có giấy phép copyleft (GPL, AGPL, LGPL, SSPL, EUPL, OSL, CPAL)
 * vì có thể buộc công bố mã nguồn PMS. Giấy phép kép có lựa chọn dễ dãi (vd "MIT OR GPL-3.0") thì dùng nhánh dễ dãi, cho qua.
 *   node scripts/check-licenses.mjs            # mọi thư viện (kể cả dev)
 *   node scripts/check-licenses.mjs --prod     # chỉ thư viện chạy trên máy chủ
 */
import { execFileSync } from 'node:child_process';

const COPYLEFT = /\b(A?GPL|LGPL|SSPL|EUPL|OSL|CPAL|CC-BY-SA|CC-BY-NC)/i;
const PERMISSIVE = /\b(MIT|ISC|Apache-2\.0|BSD|0BSD|Unlicense|CC0|BlueOak|Python-2\.0|Zlib|MIT-0|CC-BY-4\.0|WTFPL)/i;
/** Đã xem tay: giấy phép không khai trong package.json nhưng nguồn ghi rõ */
const REVIEWED = {
  buffers: 'MIT/X11 (README của substack/node-buffers)',
};

const args = ['licenses', 'list', '--json', ...(process.argv.includes('--prod') ? ['--prod'] : [])];
const out = execFileSync('pnpm', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const data = JSON.parse(out);
const bad = [];
const notes = [];
let total = 0;
for (const [license, pkgs] of Object.entries(data)) {
  for (const p of pkgs) {
    total++;
    const id = `${p.name}@${(p.versions ?? []).join(',')}`;
    if (REVIEWED[p.name]) { notes.push(`${id}: ${REVIEWED[p.name]}`); continue; }
    if (license === 'Unknown') { bad.push(`${id}: chưa rõ giấy phép (${p.homepage ?? 'không có trang chủ'})`); continue; }
    const dual = / OR /i.test(license);
    if (COPYLEFT.test(license) && !(dual && PERMISSIVE.test(license))) bad.push(`${id}: ${license}`);
    else if (COPYLEFT.test(license)) notes.push(`${id}: ${license} → dùng nhánh dễ dãi`);
  }
}
console.log(`Đã xét ${total} thư viện.`);
for (const n of notes) console.log(`  ghi chú: ${n}`);
if (bad.length) {
  console.error(`Có ${bad.length} thư viện giấy phép copyleft hoặc chưa rõ:`);
  for (const b of bad) console.error(`  ${b}`);
  process.exit(1);
}
console.log('Không có thư viện copyleft.');
