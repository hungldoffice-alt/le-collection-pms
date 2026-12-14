/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  // Kiểm toán 14/12/2026: PMS không dùng next/image; tắt hẳn bộ tối ưu ảnh /_next/image (lỗ hổng RCE GHSA-2xp9-vwfh-vxw4,
  // GHSA-2464-fhr4-w9xw trên Next 14 chưa có bản vá). Đường /_next/image trả 404.
  images: { unoptimized: true },
  experimental: {
    // Next 15: bộ thu gọn mã phía máy chủ gộp sai một phép tính BigInt (lỗi "Cannot mix BigInt" khi build). Mã máy chủ không cần thu gọn.
    serverMinification: false,
  },
};
