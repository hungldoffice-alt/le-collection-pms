import type { MetadataRoute } from 'next';

/** Cài PMS như ứng dụng trên điện thoại, máy tính bảng (PWA): "Thêm vào màn hình chính", mở toàn màn hình. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Le Collection PMS',
    short_name: 'Le Collection',
    description: 'Quản lý chuỗi khách sạn, nhà hàng, spa Le Collection',
    lang: 'vi',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#FAF9F6',
    theme_color: '#084C4C',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Quầy lễ tân', url: '/front-desk' },
      { name: 'Buồng phòng', url: '/hk' },
      { name: 'Nhà hàng', url: '/fnb' },
    ],
  };
}
