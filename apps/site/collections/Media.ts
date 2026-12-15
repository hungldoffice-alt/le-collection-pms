import type { CollectionConfig } from 'payload';

/** Ảnh website. Không cắt ảnh trên máy chủ (không cài sharp): tải lên ảnh đã nén sẵn, rộng tối đa 2000 px. */
export const Media: CollectionConfig = {
  slug: 'media',
  labels: { singular: 'Ảnh', plural: 'Thư viện ảnh' },
  admin: { group: 'Nội dung' },
  access: { read: () => true },
  upload: { staticDir: 'media', mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'] },
  fields: [{ name: 'alt', label: 'Mô tả ảnh', type: 'text', localized: true, required: true }],
};
