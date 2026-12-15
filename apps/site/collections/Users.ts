import type { CollectionConfig } from 'payload';

/** Tài khoản quản trị nội dung (marketing). Tách khỏi tài khoản PMS. */
export const Users: CollectionConfig = {
  slug: 'users',
  labels: { singular: 'Tài khoản quản trị', plural: 'Tài khoản quản trị' },
  admin: { group: 'Hệ thống', useAsTitle: 'email' },
  auth: { maxLoginAttempts: 5, lockTime: 15 * 60 * 1000 },
  fields: [{ name: 'name', label: 'Họ tên', type: 'text' }],
};
