#!/usr/bin/env node
// Phase 84: bản in giao khách (folio, folio tạm tính, phiếu đăng ký, phiếu thu cọc) và khung in chung không được gõ cứng chữ tiếng Việt:
// nhãn phải lấy từ từ điển packages/shared/src/print-i18n.ts (vi / en). Bỏ qua chú thích và dòng có "i18n-ok" (thông báo cho nhân viên).
import { readFileSync } from 'node:fs';

const FILES = [
  'apps/web/components/pms/print-document.tsx',
  'apps/web/app/reservations/[id]/proforma/page.tsx',
  'apps/web/app/reservations/[id]/folio/page.tsx',
  'apps/web/app/reservations/[id]/registration-card/page.tsx',
  'apps/web/app/reservations/group-registration/page.tsx',
  'apps/web/app/reservations/[id]/deposit-receipt/page.tsx',
  'apps/web/app/reservations/[id]/stay-pass/page.tsx',
  'apps/web/app/reservations/[id]/confirmation/page.tsx',
];
// chữ có dấu chỉ tiếng Việt dùng (không gồm é, à… có trong tiếng Anh vay mượn hiếm gặp: vẫn bắt vì bản in không có từ tiếng Pháp)
const VI = /[ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/;

let bad = 0;
for (const f of FILES) {
  const src = readFileSync(f, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')) // khối chú thích, giữ số dòng
    .split('\n');
  src.forEach((line, i) => {
    if (line.includes('i18n-ok')) return;
    const code = line.replace(/(^|[^:])\/\/.*$/, '$1'); // chú thích cuối dòng (không cắt http://)
    if (VI.test(code)) {
      bad++;
      console.error(`${f}:${i + 1}: chữ tiếng Việt gõ cứng trong bản in cho khách, dùng printLabel() từ @lc/shared: ${code.trim().slice(0, 120)}`);
    }
  });
}
if (bad) {
  console.error(`\n${bad} chỗ cần chuyển sang từ điển bản in (packages/shared/src/print-i18n.ts).`);
  process.exit(1);
}
console.log(`check-print-i18n: ${FILES.length} tệp bản in cho khách không gõ cứng tiếng Việt`);
