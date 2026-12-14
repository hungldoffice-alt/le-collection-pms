// Sinh logo PNG cho file Excel xuất ra (Excel không nhận SVG): bản ngang trong suốt (giấy trắng) của từng cơ sở,
// lấy từ apps/web/public/brand/<key>-ngang-sang.svg, ghi vào apps/api/src/common/export-logos.generated.ts (base64).
// Chạy lại khi đổi logo: node scripts/gen-export-logos.mjs (cần Playwright + Chromium).
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const KEYS = { LE_COLLECTION: 'collection', LE_GARDEN: 'garden', LE_LODGE: 'lodge', LE_BOUTIQUE: 'boutique', LE_JARDIN: 'jardin', LE_HARMONY: 'harmony' };
const H = 150; // px; Excel hiển thị cao 50 px, gấp 3 lần cho nét khi in
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
const out = [];
for (const [id, key] of Object.entries(KEYS)) {
  const svg = readFileSync(new URL(`../apps/web/public/brand/${key}-ngang-sang.svg`, import.meta.url), 'utf8');
  // Cắt sát nét vẽ (bản SVG có lề trong suốt ~16 % mỗi bên) để logo trên Excel rõ ở chiều cao nhỏ
  await page.setViewportSize({ width: 2000, height: 1000 });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace(/<\?xml[^>]*>/, '')}</body></html>`);
  const box = await page.evaluate(() => {
    const el = document.querySelector('svg');
    const b = el.getBBox();
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  });
  const w = Math.round((H * box.w) / box.h);
  await page.evaluate(({ box, w, h }) => {
    const el = document.querySelector('svg');
    el.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`);
    el.setAttribute('width', String(w));
    el.setAttribute('height', String(h));
    el.style.display = 'block';
  }, { box, w, h: H });
  await page.setViewportSize({ width: w, height: H });
  const png = await page.locator('svg').screenshot({ omitBackground: true, type: 'png' });
  out.push(`  ${id}: { w: ${w}, h: ${H}, base64: '${png.toString('base64')}' },`);
}
await browser.close();
writeFileSync(
  new URL('../apps/api/src/common/export-logos.generated.ts', import.meta.url),
  `// TỆP SINH TỰ ĐỘNG bởi scripts/gen-export-logos.mjs, không sửa tay.\n/** Logo ngang trong suốt (PNG base64) của từng cơ sở cho tiêu đề file Excel. */\nexport const EXPORT_LOGOS: Record<string, { w: number; h: number; base64: string }> = {\n${out.join('\n')}\n};\n`,
);
console.log('ok', out.length);
