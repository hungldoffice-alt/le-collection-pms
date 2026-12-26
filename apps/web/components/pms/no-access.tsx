import type { Me } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState } from './layout';

/**
 * Câu báo khi tài khoản mở thẳng một trang mình không được dùng (QĐ-08).
 * Nhân viên đọc câu tiếng Việt nói rõ việc gì và ai làm được; mã quyền kỹ thuật chỉ hiện cho quản trị hệ thống, là người cấp quyền.
 */
export async function NoAccess({ what, who, code }: { what: string; who?: string; code?: string }) {
  const me = await api<Me>('/auth/me').catch(() => null);
  const admin = !!me?.roles.some((r) => r.role === 'ADMIN');
  const lines = [who ? `Việc này dành cho ${who}.` : '', 'Nếu công việc của bạn cần đến, nhờ quản lý trực tiếp hoặc bộ phận CNTT cấp quyền.', admin && code ? `Mã quyền: ${code}` : ''];
  return (
    <div data-testid="no-access">
      <EmptyState heading title={`Tài khoản của bạn chưa được cấp quyền ${what}`} description={lines.filter(Boolean).join(' ')} />
    </div>
  );
}
