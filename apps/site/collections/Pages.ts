import type { CollectionConfig } from 'payload';

/**
 * Trang thông tin (quyền lợi, chính sách, hỏi đáp, bảo mật, di chuyển, giới thiệu…).
 * Cùng slug với trang mặc định trong lib/pages.ts thì bản CMS thay thế; chỉ bản "Đã duyệt" mới lên web.
 */
export const Pages: CollectionConfig = {
  slug: 'pages',
  admin: { useAsTitle: 'title', defaultColumns: ['title', 'slug', 'status', 'updatedAt'] },
  access: { read: ({ req }) => (req.user ? true : { status: { equals: 'approved' } }) },
  fields: [
    { name: 'slug', type: 'text', required: true, unique: true, index: true },
    { name: 'title', type: 'text', required: true, localized: true },
    { name: 'intro', type: 'textarea', localized: true },
    {
      name: 'sections', type: 'array',
      fields: [
        { name: 'heading', type: 'text', required: true, localized: true },
        { name: 'body', type: 'textarea', required: true, localized: true, admin: { description: 'Dòng trống tách đoạn; dòng bắt đầu bằng "- " thành danh sách.' } },
      ],
    },
    {
      name: 'status', type: 'select', defaultValue: 'draft', required: true,
      options: [{ label: 'Bản nháp', value: 'draft' }, { label: 'Chờ duyệt', value: 'review' }, { label: 'Đã duyệt', value: 'approved' }],
      admin: { position: 'sidebar', description: 'Quy trình duyệt nội dung: người soạn → quản lý thương hiệu duyệt (pháp lý: thêm pháp chế).' },
    },
  ],
};
