/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  // Kiểm toán 14/12/2026: PMS không dùng next/image; tắt hẳn bộ tối ưu ảnh /_next/image (lỗ hổng RCE GHSA-2xp9-vwfh-vxw4,
  // GHSA-2464-fhr4-w9xw trên Next 14 chưa có bản vá). Đường /_next/image trả 404.
  images: { unoptimized: true },
};
