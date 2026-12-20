import { fmtDateTime } from '@lc/shared';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import { api } from '@/lib/server-api';
import { SessionList, type SessionRow } from '@/components/pms/session-list';
import { DisableMfa, EnableMfa } from './security-client';
import { revokeMyOtherSessions, revokeMySession } from './actions';

type Status = { enabled: boolean; enabledAt: string | null; recoveryLeft: number; required: boolean };

/** Phase 64: bảo mật đăng nhập của tôi: xác thực 2 lớp bằng ứng dụng trên điện thoại */
export default async function MySecurityPage(props: { searchParams: Promise<{ required?: string }> }) {
  const searchParams = await props.searchParams;
  const [s, sessions, me] = await Promise.all([api<Status>('/auth/mfa'), api<SessionRow[]>('/auth/me/sessions'), api<{ username: string }>('/auth/me')]);
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Link href="/me" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Của tôi</Link>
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
      <section className="space-y-2" aria-labelledby="sessions-h">
        <h2 id="sessions-h" className="font-medium">Thiết bị đang đăng nhập</h2>
        <p className="text-sm text-muted-foreground">Thấy máy lạ hoặc quên đăng xuất ở máy dùng chung: thu hồi máy đó, các máy khác vẫn làm việc bình thường. Nghi lộ mật khẩu thì đổi mật khẩu.</p>
        <SessionList rows={sessions} owner={me.username} revoke={revokeMySession} revokeOthers={revokeMyOtherSessions} />
      </section>
    </div>
  );
}
