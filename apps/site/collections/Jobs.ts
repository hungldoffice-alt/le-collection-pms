import type { CollectionConfig } from 'payload';
import { STATUS_FIELD, publicRead, approvalGuard } from './workflow';

/** Vị trí tuyển dụng. Ứng viên gửi hồ sơ qua email (không nhận CV trên web để khỏi lưu dữ liệu cá nhân ở CMS). */
export const Jobs: CollectionConfig = {
  slug: 'jobs',
  labels: { singular: 'Tin tuyển dụng', plural: 'Tuyển dụng' },
  admin: { group: 'Nội dung', useAsTitle: 'title', defaultColumns: ['title', 'property', 'closesAt', 'status'] },
  access: { read: publicRead },
  hooks: { beforeChange: [approvalGuard] },
  fields: [
    { name: 'title', label: 'Vị trí', type: 'text', required: true, localized: true },
    { name: 'property', label: 'Cơ sở', type: 'relationship', relationTo: 'properties' },
    { name: 'summary', label: 'Mô tả công việc', type: 'textarea', required: true, localized: true },
    { name: 'closesAt', label: 'Hạn nộp hồ sơ', type: 'date' },
    { name: 'applyEmail', label: 'Email nhận hồ sơ', type: 'email', defaultValue: 'booking@lecollection.vn' },
    STATUS_FIELD,
  ],
};
