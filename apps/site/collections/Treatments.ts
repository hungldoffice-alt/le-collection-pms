import type { CollectionConfig } from 'payload';
import { approverWrite } from './workflow';

/** Liệu trình Le Harmony Spa & Wellness. */
export const Treatments: CollectionConfig = {
  slug: 'treatments',
  labels: { singular: 'Liệu trình spa', plural: 'Liệu trình spa' },
  admin: { group: 'Cơ sở và dịch vụ', useAsTitle: 'name' },
  access: { read: () => true, create: approverWrite, update: approverWrite, delete: approverWrite },
  defaultSort: 'order',
  fields: [
    { name: 'slug', label: 'Đường dẫn', type: 'text', required: true, unique: true },
    { name: 'name', label: 'Tên liệu trình', type: 'text', required: true },
    { name: 'minutes', label: 'Thời lượng (phút)', type: 'number', required: true },
    { name: 'summary', label: 'Mô tả', type: 'textarea', localized: true },
    { name: 'price', label: 'Giá (VND)', type: 'number' },
    { name: 'order', label: 'Thứ tự', type: 'number', defaultValue: 0 },
  ],
};
