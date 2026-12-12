/**
 * Kiểm tra giao diện theo từng chức danh (bộ "kiêm nhiệm" gọn): tạo tài khoản thử cho mỗi chức danh, đăng nhập bằng trình duyệt,
 * ghi trang chủ được chuyển tới, menu nhìn thấy, rồi mở từng mục menu và vài trang không được phép để bắt lỗi 500 / trang trắng.
 * Chỉ chạy trên cơ sở dữ liệu thử (KHÔNG chạy trên máy thật): tạo tài khoản mới.
 *
 *   ADMIN_USER=admin ADMIN_PASSWORD=... WEB=http://localhost:3000 API=http://localhost:4000/api node scripts/ui-access-check.mjs out-dir
 */
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const WEB = process.env.WEB ?? 'http://localhost:3000';
const API = process.env.API ?? 'http://localhost:4000/api';
const OUT = process.argv[2] ?? 'ui-access-report';
const P = process.env.PROPERTY ?? 'LE_GARDEN';
const PW = 'UiKiemTra@2026';
mkdirSync(OUT, { recursive: true });

const j = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return t; } };
const admin = (await j(await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: process.env.ADMIN_USER ?? 'admin', password: process.env.ADMIN_PASSWORD }) }))).accessToken;
if (!admin) throw new Error('Không đăng nhập được admin');
const call = async (path, method = 'GET', body) => j(await fetch(API + path, { method, headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }));

const positions = await call('/positions');
const lean = ['GD-CHUOI', 'KTT', 'KTV-TH', 'NS-HC', 'KD-DP', 'QL-CS', 'LT-DN', 'BP-KT', 'NH-DN', 'SPA-DN'];
const CHAIN = new Set(['GD-CHUOI', 'KTT', 'KTV-TH', 'NS-HC', 'KD-DP']);
// Trang nhạy cảm để thử mở trực tiếp bằng đường dẫn: phải chặn gọn, không lỗi 500
const PROBES = ['/admin/users', '/admin/positions', '/accounting', '/payroll', '/night-audit', '/reservations/new', '/fnb', '/spa', '/hk', '/hr', '/revenue', '/me', '/me/access'];

const browser = await chromium.launch();
const rows = [];
for (const code of lean) {
  const pos = positions.find((p) => p.code === code);
  if (!pos) { rows.push({ code, error: 'Không có chức danh' }); continue; }
  const username = `ui.${code.toLowerCase()}`;
  const created = await call('/users', 'POST', { username, fullName: `Thử ${pos.name}`, password: PW, positions: [{ positionId: pos.id, propertyId: CHAIN.has(code) ? null : P }] });
  if (created?.statusCode && created.statusCode !== 409) { rows.push({ code, error: `Tạo tài khoản lỗi: ${created.message}` }); continue; }

  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`JS: ${e.message.slice(0, 160)}`));
  await page.goto(`${WEB}/login`);
  await page.fill('#username', username);
  await page.fill('#password', PW);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 }).catch(() => null), page.click('button[type=submit]')]);
  await page.waitForLoadState('networkidle').catch(() => null);
  const home = new URL(page.url()).pathname;
  await page.screenshot({ path: join(OUT, `${code}-home.png`) });
  const menu = await page.$$eval('aside nav a[href]', (as) => as.map((a) => ({ href: a.getAttribute('href'), label: a.textContent?.trim() ?? '' })));
  const visits = [];
  const seen = new Set();
  for (const href of [...menu.map((m) => m.href), ...PROBES]) {
    const path = href.split('?')[0];
    if (seen.has(path) || !path.startsWith('/')) continue;
    seen.add(path);
    const before = errors.length;
    const resp = await page.goto(WEB + href, { waitUntil: 'networkidle' }).catch((e) => ({ status: () => 0, err: e.message }));
    const text = (await page.textContent('main').catch(() => null)) ?? (await page.textContent('body').catch(() => '')) ?? '';
    const status = resp?.status?.() ?? 0;
    const broken = status >= 500 || /Application error|Đã có lỗi xảy ra|Internal Server Error/i.test(text);
    const denied = /không có quyền|403|Forbidden|chưa được (gán|cấp)/i.test(text);
    visits.push({ href: path, inMenu: menu.some((m) => m.href.split('?')[0] === path), status, broken, denied, landed: new URL(page.url()).pathname, jsErrors: errors.slice(before) });
  }
  rows.push({ code, name: pos.name, scope: CHAIN.has(code) ? 'Toàn chuỗi' : P, home, menu, visits, errors });
  await ctx.close();
}
await browser.close();
writeFileSync(join(OUT, 'report.json'), JSON.stringify(rows, null, 2));

// Báo cáo ngắn
const md = ['# Kiểm tra giao diện theo chức danh', '', `Web ${WEB}, cơ sở thử ${P}, ${new Date().toISOString()}`, ''];
for (const r of rows) {
  if (r.error) { md.push(`## ${r.code}: ${r.error}`, ''); continue; }
  const bad = r.visits.filter((v) => v.broken || v.jsErrors.length);
  const probe = r.visits.filter((v) => !v.inMenu);
  md.push(`## ${r.code} · ${r.name} (${r.scope})`, '', `- Trang chủ sau đăng nhập: \`${r.home}\``, `- Menu (${r.menu.length}): ${r.menu.map((m) => m.label).join(', ') || 'không có'}`);
  md.push(`- Mở thử ngoài menu: ${probe.map((v) => `\`${v.href}\` ${v.broken ? 'LỖI' : v.denied ? 'chặn' : v.landed !== v.href ? `→ ${v.landed}` : 'mở được'}`).join(', ')}`);
  md.push(bad.length ? `- **Lỗi**: ${bad.map((v) => `\`${v.href}\` (${v.status}${v.jsErrors.length ? ', ' + v.jsErrors[0] : ''})`).join('; ')}` : '- Không có trang lỗi', '');
}
writeFileSync(join(OUT, 'report.md'), md.join('\n'));
console.log(md.join('\n'));
