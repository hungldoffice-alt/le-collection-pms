#!/usr/bin/env node
// Sơ đồ menu duyệt 21/12: mỗi trang một tên duy nhất. Kiểm trong apps/web/lib/modules.ts (NAV_MODULES):
// tên ≤ 24 ký tự, có nhóm (daily/report/setup/more), không trang nào nằm hai chỗ; và trang /x/page.tsx (hoặc tệp nó dựng)
// phải có tiêu đề đúng tên menu: title="Tên", <h1>Tên, hoặc navLabel('/x'). Trang chủ phân hệ (/ws/*) và mục có ?tab bỏ qua.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const WEB = 'apps/web';
const src = readFileSync(join(WEB, 'lib/modules.ts'), 'utf8');
const block = src.slice(src.indexOf('export const NAV_MODULES'), src.indexOf('\n];\n', src.indexOf('export const NAV_MODULES')));
const MAX = Number(/NAV_LABEL_MAX = (\d+)/.exec(src)?.[1] ?? 24);
const items = [...block.matchAll(/\{ href: '([^']+)', label: '([^']+)'(?:, group: '([a-z]+)')?/g)].map((m) => ({ href: m[1], label: m[2], group: m[3] }));

let bad = 0;
const err = (s) => { bad++; console.error(s); };
const seen = new Map();
for (const i of items) {
  if ([...i.label].length > MAX) err(`${i.href}: tên "${i.label}" dài ${[...i.label].length} ký tự (tối đa ${MAX})`);
  if (!['daily', 'report', 'setup', 'more'].includes(i.group)) err(`${i.href}: thiếu nhóm (group: daily | report | setup | more)`);
  if (seen.has(i.href)) err(`${i.href}: nằm hai chỗ trong menu ("${seen.get(i.href)}" và "${i.label}")`);
  seen.set(i.href, i.label);
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Tệp của trang: page.tsx và các tệp .tsx cùng thư mục (trang thường dựng tiêu đề ở tệp client bên cạnh) */
function files(href) {
  const dir = join(WEB, 'app', href);
  if (!existsSync(join(dir, 'page.tsx'))) return null;
  return readdirSync(dir).filter((f) => f.endsWith('.tsx')).map((f) => readFileSync(join(dir, f), 'utf8'));
}
for (const i of items) {
  if (i.href.startsWith('/ws/') || i.href.includes('?')) continue;
  const fs = files(i.href);
  if (!fs) { err(`${i.href}: không thấy ${WEB}/app${i.href}/page.tsx`); continue; }
  const L = esc(i.label);
  const re = new RegExp(`title=(?:"${L}"|'${L}'|\\{'${L}'\\}|\\{\`${L}[\`$ ·])|<h1[^>]*>\\s*${L}\\s*(?:<|\\{)|navLabel\\('${esc(i.href)}'\\)`);
  if (!fs.some((t) => re.test(t))) err(`${i.href}: tiêu đề trang khác tên menu "${i.label}" (dùng title="${i.label}" hoặc navLabel('${i.href}'))`);
}
if (bad) { console.error(`check-nav-titles: ${bad} lỗi`); process.exit(1); }
console.log(`check-nav-titles: ${items.length} mục menu, tên ≤ ${MAX} ký tự, không trùng, tiêu đề trang khớp tên menu`);
