import { execSync } from 'child_process';
import { join } from 'path';
import { writeFileSync } from 'fs';

/**
 * Mỗi lần chạy test tạo một CSDL mới (lcpms_test_<thời gian>) rồi áp migration và dữ liệu nền.
 * Không xoá hay reset CSDL nào. TEST_DATABASE_ADMIN_URL trỏ tới máy chủ PostgreSQL dùng cho kiểm thử.
 */
export default function () {
  const admin = process.env.TEST_DATABASE_ADMIN_URL ?? 'postgresql://postgres@127.0.0.1:5432/postgres';
  const name = `lcpms_test_${Date.now()}`;
  execSync(`psql "${admin}" -c "CREATE DATABASE ${name}"`, { stdio: 'pipe' });
  const url = admin.replace(/\/[^/?]+(\?|$)/, `/${name}$1`) + (admin.includes('?') ? '&' : '?') + 'schema=public';
  const env = { ...process.env, DATABASE_URL: url, SEED_ADMIN_PASSWORD: 'Admin@Test2026' };
  const cwd = join(__dirname, '../../../packages/db');
  execSync('npx prisma migrate deploy', { cwd, env, stdio: 'pipe' });
  execSync('npx tsx prisma/seed.ts', { cwd, env, stdio: 'pipe' });
  writeFileSync(join(__dirname, '.test-db-url'), url);
  writeFileSync(join(__dirname, '.test-day-offset'), '30');
}
