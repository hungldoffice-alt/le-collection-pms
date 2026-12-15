import type { Access, Field } from 'payload';

/** Quy trình duyệt nội dung: nháp → chờ duyệt → đã duyệt. Khách chỉ thấy bản đã duyệt. */
export const STATUS_FIELD: Field = {
  name: 'status', label: 'Trạng thái', type: 'select', defaultValue: 'draft', required: true,
  options: [{ label: 'Bản nháp', value: 'draft' }, { label: 'Chờ duyệt', value: 'review' }, { label: 'Đã duyệt', value: 'approved' }],
  admin: { position: 'sidebar' },
};
export const publicRead: Access = ({ req }) => (req.user ? true : { status: { equals: 'approved' } });
