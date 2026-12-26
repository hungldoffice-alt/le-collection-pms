import { AdminCode } from '@/components/pms/access';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { api, ApiError } from '@/lib/server-api';
import { WebsiteAdmin } from './client';
import { NoAccess } from '@/components/pms/no-access';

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
    if (e instanceof ApiError && e.status === 403) return <NoAccess what="quản lý website" who="quản lý và kinh doanh" code="SM.WEBSITE" />;
    throw e;
  }
  return (
    <div className="space-y-4">
      <PageHeader
        title="Website (nội dung)"
        description={st.canApprove
          ? 'Sửa nội dung lecollection.vn ngay tại đây. Bạn được duyệt đăng: chuyển bài sang "Đã duyệt" để hiện trên website.'
          : 'Sửa nội dung lecollection.vn ngay tại đây. Bài bạn soạn hiện trên website sau khi quản lý chuyển sang "Đã duyệt".'}
      />
      {st.configured && st.siteUrl
        ? <WebsiteAdmin siteUrl={st.siteUrl} />
        : <p className="max-w-2xl rounded-xl border p-5 text-sm">Chưa kết nối website. Nhờ quản trị hệ thống khai địa chỉ trang quản trị website và khoá đăng nhập chung trong cấu hình máy chủ rồi khởi động lại.<AdminCode>WEBSITE_SSO_SECRET (giống nhau cho api và site), WEBSITE_ADMIN_URL trong deploy/.env</AdminCode></p>}
    </div>
  );
}
