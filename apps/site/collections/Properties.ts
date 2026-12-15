import type { CollectionConfig } from 'payload';
import { approverWrite } from './workflow';

/** 5 cơ sở. `pmsCode` khớp mã cơ sở trong PMS để nối đặt phòng. */
export const Properties: CollectionConfig = {
  slug: 'properties',
  labels: { singular: 'Cơ sở', plural: 'Cơ sở' },
  admin: { group: 'Cơ sở và dịch vụ', useAsTitle: 'name', defaultColumns: ['name', 'category', 'order'] },
  access: { read: () => true, create: approverWrite, update: approverWrite, delete: approverWrite },
  defaultSort: 'order',
  fields: [
    { name: 'slug', label: 'Đường dẫn', type: 'text', required: true, unique: true, admin: { description: 'Đường dẫn, ví dụ le-garden' } },
    { name: 'pmsCode', label: 'Mã PMS', type: 'text', required: true, admin: { description: 'Mã cơ sở trong PMS, ví dụ LE_GARDEN' } },
    { name: 'name', label: 'Tên đầy đủ', type: 'text', required: true },
    { name: 'shortName', label: 'Tên ngắn', type: 'text', required: true },
    { name: 'category', label: 'Loại hình', type: 'select', required: true, options: [{ label: 'Khách sạn boutique', value: 'boutique' }, { label: 'Khu nghỉ dưỡng', value: 'resort' }, { label: 'Spa & chăm sóc sức khoẻ', value: 'wellness' }] },
    { name: 'tag', label: 'Nhãn', type: 'text', localized: true },
    { name: 'address', label: 'Địa chỉ', type: 'text', localized: true, required: true },
    { name: 'description', label: 'Giới thiệu', type: 'textarea', localized: true },
    { name: 'highlights', label: 'Điểm nổi bật', type: 'array', maxRows: 3, fields: [{ name: 'icon', label: 'Biểu tượng', type: 'text' }, { name: 'text', label: 'Nội dung', type: 'text', localized: true }] },
    { name: 'heroImage', label: 'Ảnh chính', type: 'upload', relationTo: 'media' },
    { name: 'imagePath', label: 'Đường dẫn ảnh tạm', type: 'text', admin: { description: 'Ảnh tạm trong /public khi chưa tải ảnh lên' } },
    { name: 'imageFit', label: 'Cách hiển thị ảnh', type: 'select', options: [{ label: 'Phủ kín khung', value: 'cover' }, { label: 'Hiện trọn ảnh', value: 'contain' }], defaultValue: 'cover' },
    { name: 'brandColor', label: 'Màu thương hiệu', type: 'text' },
    { name: 'priceFrom', label: 'Giá từ (VND)', type: 'number', admin: { description: 'Giá "từ" hiển thị (VND). Giá thật lấy từ PMS khi đặt.' } },
    { name: 'priceUnit', label: 'Đơn vị giá', type: 'select', options: [{ label: 'Mỗi đêm', value: 'night' }, { label: 'Mỗi liệu trình', value: 'treatment' }], defaultValue: 'night' },
    { name: 'order', label: 'Thứ tự', type: 'number', defaultValue: 0 },
  ],
};
