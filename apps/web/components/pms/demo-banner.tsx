import { DEMO_ACCOUNTS } from '@lc/shared';
import { DemoAccountPicker } from './demo-account-picker';

/** Bản demo đào tạo (DEMO_MODE=1 trên máy chủ web): đọc lúc chạy, không đóng vào bản build. */
export const demoMode = () => process.env.DEMO_MODE === '1';
const resetHour = () => Number(process.env.DEMO_RESET_HOUR ?? 3);

/** Dải luôn hiện trên đầu trang bản demo, để không ai nhầm với PMS thật. */
export function DemoBanner() {
  return (
    <div role="status" className="border-b border-warning/50 bg-warning/20 px-4 py-1 text-center text-xs font-medium print:hidden">
      {/* Điện thoại: một dòng ngắn, không chiếm 3 dòng đầu màn hình */}
      <span className="sm:hidden">ĐÀO TẠO · dữ liệu mẫu, làm mới {resetHour()}:00 · <a href="/start" className="underline">Bắt đầu</a></span>
      <span className="hidden sm:inline">MÔI TRƯỜNG ĐÀO TẠO: dữ liệu mẫu, tự làm mới lúc {resetHour()}:00 mỗi đêm, không gửi gì ra ngoài. Cứ thao tác thoải mái, bài tập ở <a href="/start" className="underline">Bắt đầu</a>.</span>
    </div>
  );
}

/** Dưới khung đăng nhập của bản demo: các tài khoản demo theo vị trí. */
export function DemoLoginHint() {
  const pw = process.env.DEMO_PUBLIC_PASSWORD;
  return (
    <div className="mx-auto mt-4 max-w-sm rounded-2xl border bg-card p-4 text-sm">
      <p className="font-semibold">Tài khoản tập theo vị trí</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Bấm vào vị trí để điền tên đăng nhập. {pw ? <>Mật khẩu chung: <span className="font-mono font-semibold text-foreground">{pw}</span></> : 'Mật khẩu chung do người hướng dẫn cấp.'}
      </p>
      <DemoAccountPicker accounts={DEMO_ACCOUNTS} />
    </div>
  );
}
