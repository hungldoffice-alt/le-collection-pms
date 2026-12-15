import type { CollectionConfig } from 'payload';
import { approvalGuard } from './workflow';

/**
 * Trang thông tin (quyền lợi, chính sách, hỏi đáp, bảo mật, di chuyển, giới thiệu…).
 * Cùng slug với trang mặc định trong lib/pages.ts thì bản CMS thay thế; chỉ bản "Đã duyệt" mới lên web.
 */
export const Pages: CollectionConfig = {
  slug: 'pages',
  labels: { singular: 'Trang', plural: 'Trang thông tin' },
  admin: { group: 'Nội dung', useAsTitle: 'title', defaultColumns: ['title', 'slug', 'status', 'updatedAt'] },
  access: { read: ({ req }) => (req.user ? true : { status: { equals: 'approved' } }) },
  hooks: { beforeChange: [approvalGuard] },
  fields: [
    { name: 'slug', label: 'Đường dẫn', type: 'text', required: true, unique: true, index: true },
    { name: 'title', label: 'Tiêu đề', type: 'text', required: true, localized: true },
    { name: 'intro', label: 'Đoạn mở đầu', type: 'textarea', localized: true },
    {
      name: 'sections', label: 'Các mục', type: 'array',
      fields: [
        { name: 'heading', label: 'Tiêu đề mục', type: 'text', required: true, localized: true },
        { name: 'body', label: 'Nội dung', type: 'textarea', required: true, localized: true, admin: { description: 'Dòng trống tách đoạn; dòng bắt đầu bằng "- " thành danh sách.' } },
      ],
    },
    {
      name: 'status', label: 'Trạng thái', type: 'select', defaultValue: 'draft', required: true,
      options: [{ label: 'Bản nháp', value: 'draft' }, { label: 'Chờ duyệt', value: 'review' }, { label: 'Đã duyệt', value: 'approved' }],
      admin: { position: 'sidebar', description: 'Quy trình duyệt nội dung: người soạn → quản lý thương hiệu duyệt (pháp lý: thêm pháp chế).' },
    },
  ],
};
