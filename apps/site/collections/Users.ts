import type { Access, CollectionConfig } from 'payload';
import { canApprove } from './workflow';

/** Chỉ người duyệt (và tài khoản quản trị tạo tại chỗ) được thêm, sửa, xoá tài khoản trang quản trị. */
const approverOnly: Access = ({ req }) => canApprove(req.user);

/**
 * Tài khoản trang quản trị. Nhân viên vào từ module Website của PMS (đăng nhập chung, không mật khẩu riêng):
 * mỗi lần vào, hồ sơ được tạo hoặc cập nhật theo tài khoản PMS (pmsUserId) và quyền duyệt SM.WEBSITE.APPROVE.
 * Tài khoản tạo tại chỗ (không có pmsUserId) là tài khoản dự phòng của chủ, có quyền duyệt.
 */
export const Users: CollectionConfig = {
  slug: 'users',
  labels: { singular: 'Tài khoản quản trị', plural: 'Tài khoản quản trị' },
  admin: { group: 'Hệ thống', useAsTitle: 'email', defaultColumns: ['name', 'email', 'pmsUsername', 'canApprove'] },
  auth: { maxLoginAttempts: 5, lockTime: 15 * 60 * 1000 },
  access: { create: approverOnly, update: ({ req, id }) => canApprove(req.user) || (!!req.user && req.user.id === id), delete: approverOnly },
  fields: [
    { name: 'name', label: 'Họ tên', type: 'text' },
    { name: 'pmsUserId', label: 'Mã tài khoản PMS', type: 'text', unique: true, index: true, admin: { readOnly: true, position: 'sidebar', description: 'Có giá trị khi vào từ module Website của PMS' } },
    { name: 'pmsUsername', label: 'Tên đăng nhập PMS', type: 'text', admin: { readOnly: true, position: 'sidebar' } },
    { name: 'canApprove', label: 'Được duyệt đăng', type: 'checkbox', defaultValue: false, admin: { readOnly: true, position: 'sidebar', description: 'Theo quyền SM.WEBSITE.APPROVE trong PMS, cập nhật mỗi lần vào' } },
  ],
};
