import { fmtDateTime } from '@lc/shared';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import { api } from '@/lib/server-api';
import { DisableMfa, EnableMfa } from './security-client';

type Status = { enabled: boolean; enabledAt: string | null; recoveryLeft: number; required: boolean };

/** Phase 64: bảo mật đăng nhập của tôi: xác thực 2 lớp bằng ứng dụng trên điện thoại */
export default async function MySecurityPage({ searchParams }: { searchParams: { required?: string } }) {
  const s = await api<Status>('/auth/mfa');
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Link href="/me" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />Của tôi</Link>
      <PageHeader title="Bảo mật đăng nhập" description="Xác thực 2 lớp: ngoài mật khẩu, mỗi lần đăng nhập nhập thêm mã 6 số đổi mỗi 30 giây trên điện thoại của bạn. Lộ mật khẩu người khác vẫn không vào được." />
      {searchParams.required && !s.enabled && <Alert variant="warning">Tài khoản quản lý / kế toán phải bật xác thực 2 lớp trước khi làm việc tiếp.</Alert>}
      {s.enabled ? (
        <div className="space-y-3">
          <p className="text-sm">Đang bật từ {s.enabledAt ? fmtDateTime(s.enabledAt) : ''}. Còn {s.recoveryLeft} mã khôi phục.{s.recoveryLeft <= 2 && ' Sắp hết mã khôi phục: tắt rồi bật lại để lấy bộ mới.'}</p>
          <DisableMfa required={s.required} />
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm">{s.required ? 'Vai trò của bạn bắt buộc bật.' : 'Chưa bật. Nên bật nếu bạn duyệt tiền, xem báo cáo tài chính hoặc quản trị.'}</p>
          <EnableMfa />
        </div>
      )}
      <p className="text-xs text-muted-foreground">Mất điện thoại và hết mã khôi phục: nhờ quản trị đặt lại xác thực 2 lớp cho tài khoản.</p>
    </div>
  );
}
