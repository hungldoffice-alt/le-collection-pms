import type { CollectionConfig } from 'payload';
import { STATUS_FIELD, publicRead } from './workflow';

/** Cẩm nang Phú Quốc (bài viết). */
export const Posts: CollectionConfig = {
  slug: 'posts',
  admin: { useAsTitle: 'title', defaultColumns: ['title', 'publishedAt', 'status'] },
  access: { read: publicRead },
  defaultSort: '-publishedAt',
  fields: [
    { name: 'slug', type: 'text', required: true, unique: true, index: true },
    { name: 'title', type: 'text', required: true, localized: true },
    { name: 'excerpt', type: 'textarea', localized: true },
    { name: 'body', type: 'textarea', required: true, localized: true, admin: { description: 'Dòng trống tách đoạn; dòng bắt đầu bằng "- " thành danh sách.' } },
    { name: 'cover', type: 'upload', relationTo: 'media' },
    { name: 'publishedAt', type: 'date', required: true, defaultValue: () => new Date().toISOString() },
    STATUS_FIELD,
  ],
};
