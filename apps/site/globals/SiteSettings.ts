import type { GlobalConfig } from 'payload';

/** Thông tin chung: số điện thoại, email, pháp nhân. Mặc định theo quy chuẩn thương hiệu. */
export const SiteSettings: GlobalConfig = {
  slug: 'site-settings',
  access: { read: () => true },
  fields: [
    { name: 'phone', type: 'text', defaultValue: '+84 792 932 666' },
    { name: 'email', type: 'text', defaultValue: 'booking@lecollection.vn' },
    { name: 'zalo', type: 'text', defaultValue: 'https://zalo.me/84792932666' },
    { name: 'whatsapp', type: 'text', defaultValue: 'https://wa.me/84792932666' },
    { name: 'companyName', type: 'text', defaultValue: 'CÔNG TY TNHH LE COLLECTION' },
    { name: 'taxCode', type: 'text', defaultValue: '1702335369' },
    { name: 'officeAddress', type: 'text', localized: true },
    { name: 'tagline', type: 'text', localized: true },
  ],
};
