import type { GlobalConfig } from 'payload';
import { approverWrite } from '../collections/workflow';

/** Thông tin chung: số điện thoại, email, pháp nhân. Mặc định theo quy chuẩn thương hiệu. */
export const SiteSettings: GlobalConfig = {
  slug: 'site-settings',
  label: 'Cài đặt chung',
  admin: { group: 'Hệ thống' },
  access: { read: () => true, update: approverWrite },
  fields: [
    { name: 'phone', label: 'Số điện thoại', type: 'text', defaultValue: '+84 792 932 666' },
    { name: 'email', label: 'Email', type: 'text', defaultValue: 'booking@lecollection.vn' },
    { name: 'zalo', label: 'Zalo', type: 'text', defaultValue: 'https://zalo.me/84792932666' },
    { name: 'whatsapp', label: 'WhatsApp', type: 'text', defaultValue: 'https://wa.me/84792932666' },
    { name: 'companyName', label: 'Tên công ty', type: 'text', defaultValue: 'CÔNG TY TNHH LE COLLECTION' },
    { name: 'taxCode', label: 'Mã số thuế', type: 'text', defaultValue: '1702335369' },
    { name: 'officeAddress', label: 'Địa chỉ văn phòng', type: 'text', localized: true },
    { name: 'tagline', label: 'Khẩu hiệu', type: 'text', localized: true },
  ],
};
