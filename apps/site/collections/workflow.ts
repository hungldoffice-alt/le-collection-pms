import { APIError, type Access, type CollectionBeforeChangeHook, type Field } from 'payload';

/** Quy trình duyệt nội dung: nháp → chờ duyệt → đã duyệt. Khách chỉ thấy bản đã duyệt. */
export const STATUS_FIELD: Field = {
  name: 'status', label: 'Trạng thái', type: 'select', defaultValue: 'draft', required: true,
  options: [{ label: 'Bản nháp', value: 'draft' }, { label: 'Chờ duyệt', value: 'review' }, { label: 'Đã duyệt', value: 'approved' }],
  admin: { position: 'sidebar' },
};
export const publicRead: Access = ({ req }) => (req.user ? true : { status: { equals: 'approved' } });

type CmsUser = { id?: string | number; pmsUserId?: string | null; canApprove?: boolean | null } | null | undefined;

/** Người duyệt: tài khoản PMS có SM.WEBSITE.APPROVE, hoặc tài khoản tạo tại chỗ (không gắn PMS, tài khoản dự phòng của chủ). */
export const canApprove = (u: CmsUser): boolean => !!u && (!u.pmsUserId || !!u.canApprove);
/** Nội dung hiện thẳng lên web (cơ sở, hạng phòng, liệu trình, cài đặt chung): chỉ người duyệt được sửa. */
export const approverWrite: Access = ({ req }) => canApprove(req.user as CmsUser);

/**
 * Người soạn (chỉ có SM.WEBSITE) không tự đăng: không được chuyển sang "Đã duyệt" và không sửa bài đang đăng.
 * Gọi từ máy chủ (seed, không có req.user) thì không chặn.
 */
export const approvalGuard: CollectionBeforeChangeHook = ({ data, originalDoc, req }) => {
  const u = req.user as CmsUser;
  if (!u || canApprove(u)) return data;
  if (originalDoc?.status === 'approved') throw new APIError('Bài đang đăng trên website: chỉ người có quyền duyệt mới sửa được.', 403, null, true);
  if (data?.status === 'approved') throw new APIError('Chỉ người có quyền duyệt (SM.WEBSITE.APPROVE) mới chuyển sang "Đã duyệt".', 403, null, true);
  return data;
};
