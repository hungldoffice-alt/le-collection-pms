import { withPayload } from '@payloadcms/next/withPayload';

/** Website lecollection.vn — Next.js + Payload CMS (nội dung), đặt phòng đi qua PMS. */
export default withPayload({
  reactStrictMode: true,
  // Không dùng bộ tối ưu ảnh /_next/image (cùng chính sách với apps/web, không cài sharp)
  images: { unoptimized: true },
  poweredByHeader: false,
});
