import type { CollectionConfig } from 'payload';
import { STATUS_FIELD, publicRead } from './workflow';

/** Vị trí tuyển dụng. Ứng viên gửi hồ sơ qua email (không nhận CV trên web để khỏi lưu dữ liệu cá nhân ở CMS). */
export const Jobs: CollectionConfig = {
  slug: 'jobs',
  admin: { useAsTitle: 'title', defaultColumns: ['title', 'property', 'closesAt', 'status'] },
  access: { read: publicRead },
  fields: [
    { name: 'title', type: 'text', required: true, localized: true },
    { name: 'property', type: 'relationship', relationTo: 'properties' },
    { name: 'summary', type: 'textarea', required: true, localized: true },
    { name: 'closesAt', type: 'date' },
    { name: 'applyEmail', type: 'email', defaultValue: 'booking@lecollection.vn' },
    STATUS_FIELD,
  ],
};
