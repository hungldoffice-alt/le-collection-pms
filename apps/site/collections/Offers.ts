import type { CollectionConfig } from 'payload';
import { STATUS_FIELD, publicRead } from './workflow';

/** Ưu đãi đặt trực tiếp. Chỉ ghi ưu đãi có thật, mã giá tương ứng phải có trong PMS; giá do PMS tính. */
export const Offers: CollectionConfig = {
  slug: 'offers',
  admin: { useAsTitle: 'title', defaultColumns: ['title', 'property', 'validUntil', 'status'] },
  access: { read: publicRead },
  defaultSort: 'order',
  fields: [
    { name: 'slug', type: 'text', required: true, unique: true },
    { name: 'title', type: 'text', required: true, localized: true },
    { name: 'summary', type: 'textarea', required: true, localized: true },
    { name: 'conditions', type: 'textarea', localized: true, admin: { description: 'Điều kiện áp dụng, hiển thị nguyên văn.' } },
    { name: 'property', type: 'relationship', relationTo: 'properties', admin: { description: 'Để trống = áp dụng mọi cơ sở.' } },
    { name: 'pmsRateCode', type: 'text', admin: { description: 'Mã giá / mã khuyến mãi trong PMS (để đối chiếu).' } },
    { name: 'validUntil', type: 'date' },
    { name: 'image', type: 'upload', relationTo: 'media' },
    { name: 'order', type: 'number', defaultValue: 0 },
    STATUS_FIELD,
  ],
};
