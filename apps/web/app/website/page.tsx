import { EmptyState, PageHeader } from '@/components/pms/layout';
import { api, ApiError } from '@/lib/server-api';
import { OpenWebsiteAdmin } from './client';

type Status = { configured: boolean; siteUrl: string | null; canApprove: boolean };

/**
 * Module Website: quản trị nội dung lecollection.vn (trang, ưu đãi, tin, tuyển dụng, cơ sở, hạng phòng, liệu trình) bằng chính tài khoản PMS.
 * Không có mật khẩu riêng cho website; quyền duyệt đăng theo SM.WEBSITE.APPROVE.
 */
export default async function WebsitePage() {
  let st: Status;
  try {
    st = await api<Status>('/website/status');
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) return <EmptyState title="Chỉ quản lý và kinh doanh được cấp quyền Website (SM.WEBSITE) mới vào được trang này" />;
    throw e;
  }
  return (
    <div className="space-y-6">
      <PageHeader title="Website (nội dung)" description="Sửa nội dung lecollection.vn bằng tài khoản PMS, không cần mật khẩu riêng." />
      <div className="max-w-2xl space-y-4 rounded-xl border p-5 text-sm">
        {st.configured ? (
          <>
            <p>Trang quản trị mở trong thẻ mới, đã đăng nhập sẵn bằng tài khoản của bạn.</p>
            <OpenWebsiteAdmin />
            {st.siteUrl && <p className="text-muted-foreground">Website: <a className="underline" href={st.siteUrl} target="_blank" rel="noreferrer">{st.siteUrl}</a></p>}
          </>
        ) : (
          <p>Chưa kết nối website. Quản trị hệ thống đặt WEBSITE_SSO_SECRET (giống nhau cho api và site) và WEBSITE_ADMIN_URL trong deploy/.env rồi khởi động lại.</p>
        )}
        <div className="space-y-1 border-t pt-4">
          <p className="font-medium">Quyền của bạn</p>
          <p className="text-muted-foreground">
            {st.canApprove
              ? 'Được duyệt đăng: chuyển nội dung sang "Đã duyệt" để hiện trên website, sửa cơ sở, hạng phòng, liệu trình và cài đặt chung.'
              : 'Soạn và gửi duyệt: nội dung chỉ hiện trên website khi quản lý có quyền duyệt chuyển sang "Đã duyệt".'}
          </p>
        </div>
      </div>
    </div>
  );
}
