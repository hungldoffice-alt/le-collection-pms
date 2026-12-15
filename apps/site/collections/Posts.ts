import type { CollectionConfig } from 'payload';
import { STATUS_FIELD, publicRead, approvalGuard } from './workflow';

/** Cẩm nang Phú Quốc (bài viết). */
export const Posts: CollectionConfig = {
  slug: 'posts',
  labels: { singular: 'Bài viết', plural: 'Cẩm nang' },
  admin: { group: 'Nội dung', useAsTitle: 'title', defaultColumns: ['title', 'publishedAt', 'status'] },
  access: { read: publicRead },
  hooks: { beforeChange: [approvalGuard] },
  defaultSort: '-publishedAt',
  fields: [
    { name: 'slug', label: 'Đường dẫn', type: 'text', required: true, unique: true, index: true },
    { name: 'title', label: 'Tiêu đề', type: 'text', required: true, localized: true },
    { name: 'excerpt', label: 'Tóm tắt', type: 'textarea', localized: true },
    { name: 'body', label: 'Nội dung', type: 'textarea', required: true, localized: true, admin: { description: 'Dòng trống tách đoạn; dòng bắt đầu bằng "- " thành danh sách.' } },
    { name: 'cover', label: 'Ảnh bìa', type: 'upload', relationTo: 'media' },
    { name: 'publishedAt', label: 'Ngày đăng', type: 'date', required: true, defaultValue: () => new Date().toISOString() },
    STATUS_FIELD,
  ],
};
