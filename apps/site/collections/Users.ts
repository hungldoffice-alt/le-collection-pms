import type { CollectionConfig } from 'payload';

/** Tài khoản quản trị nội dung (marketing). Tách khỏi tài khoản PMS. */
export const Users: CollectionConfig = {
  slug: 'users',
  admin: { useAsTitle: 'email' },
  auth: { maxLoginAttempts: 5, lockTime: 15 * 60 * 1000 },
  fields: [{ name: 'name', type: 'text' }],
};
