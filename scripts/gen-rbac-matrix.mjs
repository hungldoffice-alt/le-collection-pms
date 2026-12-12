#!/usr/bin/env node
/**
 * Phase 40: in bảng mã quyền × vai trò (Markdown) từ packages/shared (cần build shared trước: npx tsc -p packages/shared).
 * Dán kết quả vào mục 3 của docs/RBAC_PERMISSION_MATRIX.md mỗi khi đổi danh sách quyền.
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { PERMISSIONS } = require('../packages/shared/dist/index.js');
const roles = [['MANAGER', 'MG'], ['FRONT_OFFICE', 'FO'], ['ACCOUNTANT', 'AC'], ['HOUSEKEEPING', 'HK'], ['SPA', 'SPA'], ['FNB', 'FNB'], ['SALES', 'SA'], ['STOREKEEPER', 'ST'], ['HR', 'HR']];
let out = `| Mã quyền | Ý nghĩa | ${roles.map(([, a]) => a).join(' | ')} |\n|---|---|${roles.map(() => ':-:').join('|')}|\n`;
for (const p of PERMISSIONS) out += `| \`${p.code}\` | ${p.label.replace(/\|/g, '/')} | ${roles.map(([r]) => (p.roles.includes(r) ? '✓' : '')).join(' | ')} |\n`;
process.stdout.write(out);
