// Chép bộ đọc mã QR (zxing-wasm) và bộ đọc chữ MRZ (tesseract.js: worker, lõi WASM, dữ liệu chữ tiếng Anh) vào public/scan
// để trình duyệt tải từ chính máy chủ PMS, không phụ thuộc CDN bên ngoài (chạy được khi mạng ngoài chậm hoặc mất).
// Chạy trước next build / next dev. Thư mục public/scan không đưa vào git (sinh lại từ node_modules).
import { createRequire } from 'node:module';
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = join(dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(join(web, 'package.json'));
const out = join(web, 'public', 'scan');

const pkgDir = (name, from = req) => dirname(from.resolve(`${name}/package.json`));
const tess = pkgDir('tesseract.js');
const core = pkgDir('tesseract.js-core', createRequire(join(tess, 'package.json')));

const files = [
  [req.resolve('zxing-wasm/reader/zxing_reader.wasm'), 'zxing_reader.wasm'],
  [join(tess, 'dist', 'worker.min.js'), 'worker.min.js'],
  // createWorker mặc định dùng LSTM: chỉ cần 3 bản lõi -lstm (thường, SIMD, relaxed SIMD); worker tự chọn theo trình duyệt
  ...['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'].map((f) => [join(core, f), join('core', f)]),
  [join(pkgDir('@tesseract.js-data/eng'), '4.0.0_best_int', 'eng.traineddata.gz'), join('lang', 'eng.traineddata.gz')],
];

let copied = 0;
for (const [src, rel] of files) {
  if (!existsSync(src)) {
    console.error(`copy-scan-assets: thiếu ${src}`);
    process.exit(1);
  }
  const dst = join(out, rel);
  mkdirSync(dirname(dst), { recursive: true });
  if (existsSync(dst) && statSync(dst).size === statSync(src).size) continue;
  copyFileSync(src, dst);
  copied++;
}
console.log(`copy-scan-assets: ${copied} tệp mới, ${files.length - copied} tệp đã có (public/scan)`);
