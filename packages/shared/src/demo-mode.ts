/**
 * Bản demo đào tạo (15/12/2026): một bản PMS thứ hai với CSDL riêng, dữ liệu mẫu, tài khoản demo theo vị trí.
 * Khi DEMO_MODE=1, API bỏ mọi biến môi trường dẫn ra bên ngoài trước khi khởi động, để thao tác tập không gửi
 * email, tin Zalo/WhatsApp, hoá đơn điện tử thật, cảnh báo webhook, hay nhận tiền vào tài khoản ngân hàng thật.
 */
export const DEMO_OUTBOUND_ENV: RegExp[] = [
  /_WEBHOOK_URL$/,
  /^SMTP_/,
  /^VNPT_/,
  /^ZALO_/,
  /^ZNS_/,
  /^WHATSAPP_/,
  /^SEPAY_/,
  /^CASSO_/,
  /^VIETQR_ACCOUNT_/,
  /^AI_API_KEY$/,
  /^SMART_LOCK_PROVIDER$/,
  /^LOCK_TELEMETRY_TOKEN$/,
  /^REPORT_EMAIL_TO$/,
  /^MORNING_BRIEFING_TO$/,
  /^OFFSITE_/,
];

export const isDemoMode = (env: Record<string, string | undefined>) => env.DEMO_MODE === '1';

/** Xoá các biến dẫn ra ngoài khỏi env (sửa tại chỗ). Trả về tên các biến đã xoá (không trả giá trị). */
export function stripOutboundEnv(env: Record<string, string | undefined>): string[] {
  if (!isDemoMode(env)) return [];
  const removed = Object.keys(env).filter((k) => env[k] !== undefined && env[k] !== '' && DEMO_OUTBOUND_ENV.some((re) => re.test(k)));
  for (const k of removed) delete env[k];
  return removed.sort();
}

/** Tài khoản demo theo vị trí (bản demo tạo sẵn; mật khẩu chung DEMO_PASSWORD do quản trị đặt). */
export const DEMO_ACCOUNTS: { username: string; label: string }[] = [
  { username: 'demo.letan', label: 'Lễ tân (Le Boutique)' },
  { username: 'demo.letan2', label: 'Lễ tân (Le Garden)' },
  { username: 'demo.buongphong', label: 'Buồng phòng' },
  { username: 'demo.nhahang', label: 'Nhà hàng, bar' },
  { username: 'demo.spa', label: 'Lễ tân spa' },
  { username: 'demo.ketoan', label: 'Kế toán' },
  { username: 'demo.ketoantruong', label: 'Kế toán trưởng' },
  { username: 'demo.nhansu', label: 'Nhân sự' },
  { username: 'demo.kho', label: 'Thủ kho' },
  { username: 'demo.kinhdoanh', label: 'Kinh doanh' },
  { username: 'demo.quanly', label: 'Quản lý cơ sở' },
  { username: 'demo.dieuhanh', label: 'Ban điều hành' },
];
