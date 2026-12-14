import type { CollectionConfig } from 'payload';

/** 5 cơ sở. `pmsCode` khớp mã cơ sở trong PMS để nối đặt phòng. */
export const Properties: CollectionConfig = {
  slug: 'properties',
  admin: { useAsTitle: 'name', defaultColumns: ['name', 'category', 'order'] },
  access: { read: () => true },
  defaultSort: 'order',
  fields: [
    { name: 'slug', type: 'text', required: true, unique: true, admin: { description: 'Đường dẫn, ví dụ le-garden' } },
    { name: 'pmsCode', type: 'text', required: true, admin: { description: 'Mã cơ sở trong PMS, ví dụ LE_GARDEN' } },
    { name: 'name', type: 'text', required: true },
    { name: 'shortName', type: 'text', required: true },
    { name: 'category', type: 'select', required: true, options: ['boutique', 'resort', 'wellness'] },
    { name: 'tag', type: 'text', localized: true },
    { name: 'address', type: 'text', localized: true, required: true },
    { name: 'description', type: 'textarea', localized: true },
    { name: 'highlights', type: 'array', maxRows: 3, fields: [{ name: 'icon', type: 'text' }, { name: 'text', type: 'text', localized: true }] },
    { name: 'heroImage', type: 'upload', relationTo: 'media' },
    { name: 'imagePath', type: 'text', admin: { description: 'Ảnh tạm trong /public khi chưa tải ảnh lên' } },
    { name: 'imageFit', type: 'select', options: ['cover', 'contain'], defaultValue: 'cover' },
    { name: 'brandColor', type: 'text' },
    { name: 'priceFrom', type: 'number', admin: { description: 'Giá "từ" hiển thị (VND). Giá thật lấy từ PMS khi đặt.' } },
    { name: 'priceUnit', type: 'select', options: ['night', 'treatment'], defaultValue: 'night' },
    { name: 'order', type: 'number', defaultValue: 0 },
  ],
};
