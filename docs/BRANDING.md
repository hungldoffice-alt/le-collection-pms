# Logo và biểu tượng

- Ảnh logo nằm ở `apps/web/public/brand/` (đã cắt sát, nền màu thương hiệu sẵn trong ảnh, rộng 640px):
  `collection.png` (công ty), `garden.png`, `boutique.png`, `harmony.png` (nền đen), `lodge.png`, `mark.png` (chỉ biểu tượng chiếc lá).
- Biểu tượng ứng dụng sinh từ `mark.png` trên nền xanh #084C4C: `app/favicon.ico` (16/32/48), `public/icons/icon-192.png`,
  `icon-512.png`, `maskable-512.png` (vùng an toàn 56%), `apple-touch-icon.png` (180). `manifest.ts` theme_color #084C4C.
- Bản đồ logo theo mã cơ sở: `apps/web/components/pms/brand.tsx` (`BRAND_LOGOS`, `propertyLogo`, `BrandLogo`, `BrandMark`).
  Cơ sở chưa có logo (LE_JARDIN, cơ sở thêm sau) dùng logo Le Collection.
- Thêm logo cơ sở mới: cắt ảnh như trên, lưu `public/brand/<ten>.png`, thêm một dòng vào `BRAND_LOGOS` (w, h, màu nền).
- `middleware.ts` cho phép tải `/brand/*` khi chưa đăng nhập (trang đăng nhập, trang khách).
