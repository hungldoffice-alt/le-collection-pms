import 'reflect-metadata';
import '../src/bigint';
import { readFileSync } from 'fs';
import { join } from 'path';
process.env.DATABASE_URL = readFileSync(join(__dirname, '.test-db-url'), 'utf8');
// Mỗi lần chạy test dùng tiền tố Redis riêng; tắt tác vụ dọn hold chạy nền (test gọi trực tiếp).
process.env.REDIS_PREFIX = `lc-test:${process.env.DATABASE_URL.match(/lcpms_test_\d+/)?.[0] ?? 'x'}:`;
// Số tiền trong các bài test viết theo mức 8%: giữ mức này dù chạy test sau 31/12/2026. Việc tự chuyển sang 10% được
// kiểm riêng ở architecture-sync.spec.ts và vat-switch.spec.ts (hai tệp này bỏ biến để dùng ngày hết hạn thật).
process.env.VAT_REDUCTION_UNTIL ??= '2099-12-31';
process.env.HOLD_SWEEP_INTERVAL_MS = '0';
process.env.EINVOICE_INTERVAL_MS = '0';
process.env.MESSAGING_INTERVAL_MS = '0';
process.env.REPORT_EMAIL_INTERVAL_MS = '0';
process.env.SMTP_URL = 'json';
process.env.PUBLIC_WEB_URL = 'https://stay.lecollection.test';
