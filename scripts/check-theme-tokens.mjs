#!/usr/bin/env node
// Giao diện sáng và tối (27/12): kiểm bộ token màu trong apps/web/app/globals.css.
// 1. Bộ tối (.dark) phải đặt lại mọi token màu của bộ sáng (:root, .lc-light), trừ các màu thương hiệu cố định ở KEEP:
//    thêm một token màu mới mà quên bản tối thì trang tối sẽ có một mảng màu của bản sáng.
// 2. Bộ tối chỉ nằm trong @media screen: bản in luôn dùng bộ sáng.
// 3. Các cặp chữ và nền hay dùng đạt 4,5 : 1 ở cả hai bộ (chữ trên nền, chữ trên thẻ, chữ phụ, chữ trên nút, nhãn nền nhạt 10%…).
import { readFileSync } from 'node:fs';

const FILE = 'apps/web/app/globals.css';
const css = readFileSync(FILE, 'utf8');
let bad = 0;
const err = (s) => { bad++; console.error(s); };

/** Nội dung khối { … } bắt đầu ngay sau vị trí `from` (đếm ngoặc lồng nhau) */
function block(from) {
  const open = css.indexOf('{', from);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return { start: open, end: i, text: css.slice(open + 1, i) };
  }
  throw new Error('khối CSS không đóng');
}
const vars = (text) => Object.fromEntries([...text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

const lightAt = css.indexOf(':root, .lc-light {');
if (lightAt < 0) { console.error(`check-theme-tokens: không thấy khối ":root, .lc-light {" trong ${FILE}`); process.exit(1); }
const light = vars(block(lightAt).text);

const darkRules = [...css.matchAll(/(^|[\s,{}])\.dark\s*\{/g)];
if (darkRules.length !== 1) err(`${FILE}: cần đúng một khối ".dark { … }" (thấy ${darkRules.length})`);
const darkAt = darkRules[0].index + darkRules[0][0].indexOf('.dark');
const darkBlock = block(darkAt);
const dark = vars(darkBlock.text);
// Khối .dark phải nằm trong @media screen { … }
const screens = [...css.matchAll(/@media\s+screen\s*\{/g)].map((m) => block(m.index));
if (!screens.some((s) => s.start < darkAt && darkBlock.end < s.end)) err(`${FILE}: khối .dark phải nằm trong "@media screen { … }" để bản in luôn dùng bộ màu sáng`);
for (const [name, where] of [['sáng', css.slice(lightAt, block(lightAt).end)], ['tối', darkBlock.text]]) {
  if (!new RegExp(`color-scheme:\\s*${name === 'sáng' ? 'light' : 'dark'}`).test(where)) err(`${FILE}: bộ ${name} thiếu color-scheme (ô nhập, thanh cuộn của trình duyệt đi theo)`);
}

// Màu thương hiệu cố định, dùng nguyên ở cả hai bộ (mảng màu, vạch, logo), không phải màu chữ hay nền trang
const KEEP = new Set(['--color-brand-gold', '--color-brand-ivory', '--color-brand-ink', '--color-module-fnb-base', '--color-module-spa-base', '--color-module-hk-base']);
for (const k of Object.keys(light)) if (!(k in dark) && !KEEP.has(k)) err(`${FILE}: token ${k} có ở bộ sáng mà chưa có bản tối trong .dark`);
for (const k of Object.keys(dark)) if (!(k in light)) err(`${FILE}: token ${k} chỉ có trong .dark, thiếu bản sáng`);

// ---- độ tương phản ----
const hsl = (v) => {
  const m = /^(-?[\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/.exec(v);
  if (!m) return null;
  const h = ((+m[1] % 360) + 360) % 360, s = +m[2] / 100, l = +m[3] / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), mm = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + mm) * 255, (g + mm) * 255, (b + mm) * 255];
};
const rgb = (v) => { const m = /^([\d.]+)\s+([\d.]+)\s+([\d.]+)$/.exec(v); return m ? [+m[1], +m[2], +m[3]] : null; };
const hex = (v) => { const m = /^#([0-9a-f]{6})$/i.exec(v); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null; };
const lum = (c) => { const f = (u) => { u /= 255; return u <= 0.03928 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const mix = (top, a, base) => top.map((v, i) => v * a + base[i] * (1 - a));

// [chữ, nền] hoặc [chữ, nền nhạt (màu, độ đậm, nền phía dưới)]
const TEXT_ON = [
  ['--foreground', '--background'], ['--foreground', '--card'], ['--card-foreground', '--card'], ['--popover-foreground', '--popover'],
  ['--foreground', '--muted'], ['--foreground', '--secondary'], ['--secondary-foreground', '--secondary'], ['--accent-foreground', '--accent'],
  ['--muted-foreground', '--background'], ['--muted-foreground', '--card'], ['--muted-foreground', '--muted'], ['--muted-foreground', '--secondary'], ['--muted-foreground', '--popover'],
  ['--faint', '--background'], ['--faint', '--card'], ['--faint', '--secondary'],
  ['--primary', '--background'], ['--primary', '--card'], ['--primary', '--accent'], ['--primary-foreground', '--primary'], ['--primary-foreground', '--primary-hover'],
  ['--brand-secondary', '--background'], ['--brand-secondary', '--card'],
  ['--destructive', '--background'], ['--destructive', '--card'], ['--destructive-foreground', '--destructive'],
  ['--success', '--background'], ['--success', '--card'], ['--success-foreground', '--success'],
  ['--warning', '--background'], ['--warning', '--card'], ['--warning-foreground', '--warning'],
  ['--info', '--background'], ['--info', '--card'], ['--info-foreground', '--info'],
  ['--text-primary', '--surface-canvas'], ['--text-primary', '--surface-card'], ['--text-secondary', '--surface-card'], ['--text-muted', '--surface-subtle'],
  ['--color-brand-primary', '--color-brand-primary-soft'], ['--color-module-hotel', '--color-module-hotel-soft'], ['--color-module-fnb', '--color-module-fnb-soft'],
  ['--color-module-spa', '--color-module-spa-soft'], ['--color-module-hk', '--color-module-hk-soft'], ['--color-module-fnb', '--surface-card'], ['--color-module-spa', '--surface-card'], ['--color-module-hk', '--surface-card'],
  ['--status-available', '--surface-card'], ['--status-occupied', '--surface-card'], ['--status-dirty', '--surface-card'], ['--status-error', '--surface-card'],
  ...['clean', 'dirty', 'inspected', 'occupied', 'ooo', 'oos'].map((k) => [`--room-${k}`, '--card']),
  ...['garden', 'lodge', 'coral-deep', 'jardin-text', 'p6', 'p7', 'p8', 'p9', 'p10', 'p11'].map((k) => [`--property-${k}`, '--card']),
  ...['garden', 'lodge', 'coral-deep', 'p6', 'p7', 'p8', 'p9', 'p10', 'p11'].map((k) => ['--property-fg', `--property-${k}`]),
  ['--property-jardin-text', '--property-jardin-soft'], ['--gold-deep', '--gold-soft'],
];
// Nhãn, cảnh báo nền nhạt: chữ màu X trên nền X/10 (Badge, Alert) đặt trên thẻ và trên nền trang
const TINTS = ['--primary', '--destructive', '--success', '--warning', '--info'];

for (const [name, t] of [['sáng', light], ['tối', { ...light, ...dark }]]) {
  const col = (k) => { const v = t[k]; const c = v && (hsl(v) || rgb(v) || hex(v)); if (!c) throw new Error(`bộ ${name}: không đọc được màu ${k} = ${v}`); return c; };
  for (const [fg, bg] of TEXT_ON) {
    const r = ratio(col(fg), col(bg));
    if (r < 4.5) err(`bộ ${name}: chữ ${fg} trên nền ${bg} chỉ đạt ${r.toFixed(2)} : 1 (cần 4,5 : 1)`);
  }
  for (const k of TINTS) for (const base of ['--card', '--background']) {
    const r = ratio(col(k), mix(col(k), 0.1, col(base)));
    if (r < 4.5) err(`bộ ${name}: chữ ${k} trên nền ${k} 10% đặt trên ${base} chỉ đạt ${r.toFixed(2)} : 1 (cần 4,5 : 1)`);
  }
}

if (bad) { console.error(`check-theme-tokens: ${bad} lỗi`); process.exit(1); }
console.log(`check-theme-tokens: ${Object.keys(light).length} token màu có đủ bản sáng và tối, bộ tối chỉ áp trên màn hình, ${TEXT_ON.length + TINTS.length * 2} cặp chữ và nền đạt 4,5 : 1 ở cả hai bộ`);
