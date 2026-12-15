import type { CollectionConfig } from 'payload';
import { STATUS_FIELD, publicRead, approvalGuard } from './workflow';

/** Ưu đãi đặt trực tiếp. Chỉ ghi ưu đãi có thật, mã giá tương ứng phải có trong PMS; giá do PMS tính. */
export const Offers: CollectionConfig = {
  slug: 'offers',
  labels: { singular: 'Ưu đãi', plural: 'Ưu đãi' },
  admin: { group: 'Nội dung', useAsTitle: 'title', defaultColumns: ['title', 'property', 'validUntil', 'status'] },
  access: { read: publicRead },
  hooks: { beforeChange: [approvalGuard] },
  defaultSort: 'order',
  fields: [
    { name: 'slug', label: 'Đường dẫn', type: 'text', required: true, unique: true },
    { name: 'title', label: 'Tiêu đề', type: 'text', required: true, localized: true },
    { name: 'summary', label: 'Tóm tắt', type: 'textarea', required: true, localized: true },
    { name: 'conditions', label: 'Điều kiện', type: 'textarea', localized: true, admin: { description: 'Điều kiện áp dụng, hiển thị nguyên văn.' } },
    { name: 'property', label: 'Cơ sở', type: 'relationship', relationTo: 'properties', admin: { description: 'Để trống = áp dụng mọi cơ sở.' } },
    { name: 'pmsRateCode', label: 'Mã giá PMS', type: 'text', admin: { description: 'Mã giá / mã khuyến mãi trong PMS (để đối chiếu).' } },
    { name: 'validUntil', label: 'Áp dụng đến', type: 'date' },
    { name: 'image', label: 'Ảnh', type: 'upload', relationTo: 'media' },
    { name: 'order', label: 'Thứ tự', type: 'number', defaultValue: 0 },
    STATUS_FIELD,
  ],
};
