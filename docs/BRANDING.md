# Logo và biểu tượng

Quy chuẩn màu, chữ, tên và số điện thoại: xem `docs/BRAND_GUIDELINE.md`.

- Ảnh logo nằm ở `apps/web/public/brand/`, bản dọc cắt từ file Quy chuẩn thương hiệu 1.0 (trang "Hệ thống logo"), 640 × 558, nền màu đơn vị có sẵn trong ảnh:
  `collection.png` (Teal), `garden.png`, `lodge.png` (Xanh rừng), `boutique.png` (San hô), `harmony.png` (Kem), `boutique-line.png`
  (logo dòng Le Boutique bỏ dòng phụ "Hotel Phú Quốc", tạm cho Villa Jardin). Chủ đầu tư chốt "lấy tạm trong file" (13/12/2026); có bộ SVG trong thư mục `logos/` thì thay.
- Biểu tượng LC vector (không vẽ lại, lấy từ file quy chuẩn 1.0): `components/pms/brand-mark-path.ts`, `public/brand/mark.svg`
  (vàng #C9A24A trên ô teal #0A4C4B), `mark-gold.svg`, `mark-teal.svg`. Component `<BrandMark tone>`.
- Biểu tượng ứng dụng sinh từ vector trên nền Teal #0A4C4B: `app/favicon.ico` (16/32/48), `public/icons/icon-192.png`,
  `icon-512.png`, `maskable-512.png` (vùng an toàn 56%), `apple-touch-icon.png` (180). `manifest.ts` theme_color #0A4C4B.
- Bản đồ logo theo mã cơ sở: `apps/web/components/pms/brand.tsx` (`BRAND_LOGOS`, `propertyLogo`, `BrandLogo`, `BrandMark`).
  LE_JARDIN dùng `boutique-line.png` (`shared`: nơi hiển thị in thêm tên cơ sở). Cơ sở thêm sau chưa có logo dùng logo Le Collection.
  Dải tiêu đề chữ trắng (trang khảo sát) dùng `headerBg`: nền logo nếu chữ trắng đủ tương phản, không thì Teal (Kem, San hô).
- Thêm logo cơ sở mới: cắt ảnh như trên (hoặc SVG từ thư mục `logos/` của quy chuẩn), lưu `public/brand/<ten>.png|svg`, thêm một dòng vào `BRAND_LOGOS` (w, h, màu nền).
- `middleware.ts` cho phép tải `/brand/*` khi chưa đăng nhập (trang đăng nhập, trang khách).
