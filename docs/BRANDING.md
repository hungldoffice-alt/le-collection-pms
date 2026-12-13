# Logo và biểu tượng

Quy chuẩn màu, chữ, tên và số điện thoại: xem `docs/BRAND_GUIDELINE.md`.

- Ảnh logo nằm ở `apps/web/public/brand/` (đã cắt sát, nền màu có sẵn trong ảnh, rộng 640px):
  `collection.png` (công ty), `garden.png`, `boutique.png`, `harmony.png` (nền đen), `lodge.png`.
- Biểu tượng LC vector (không vẽ lại, lấy từ file quy chuẩn 1.0): `components/pms/brand-mark-path.ts`, `public/brand/mark.svg`
  (vàng #C9A24A trên ô teal #0A4C4B), `mark-gold.svg`, `mark-teal.svg`. Component `<BrandMark tone>`.
- Biểu tượng ứng dụng sinh từ vector trên nền Teal #0A4C4B: `app/favicon.ico` (16/32/48), `public/icons/icon-192.png`,
  `icon-512.png`, `maskable-512.png` (vùng an toàn 56%), `apple-touch-icon.png` (180). `manifest.ts` theme_color #0A4C4B.
- Bản đồ logo theo mã cơ sở: `apps/web/components/pms/brand.tsx` (`BRAND_LOGOS`, `propertyLogo`, `BrandLogo`, `BrandMark`).
  Cơ sở chưa có logo (LE_JARDIN, cơ sở thêm sau) dùng logo Le Collection.
- Thêm logo cơ sở mới: cắt ảnh như trên (hoặc SVG từ thư mục `logos/` của quy chuẩn), lưu `public/brand/<ten>.png|svg`, thêm một dòng vào `BRAND_LOGOS` (w, h, màu nền).
- `middleware.ts` cho phép tải `/brand/*` khi chưa đăng nhập (trang đăng nhập, trang khách).
