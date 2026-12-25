# Logo và biểu tượng

Quy chuẩn màu, chữ, tên và số điện thoại: xem `docs/BRAND_GUIDELINE.md` (bản 2.0, 13/12/2026).

- Logo SVG chính thức của quy chuẩn 2.0 (thư mục `logos/<đơn vị>/svg/`), đã bỏ phần siêu dữ liệu, chép vào `apps/web/public/brand/`
  với tên `<ten>-<dung|ngang>[-sang].svg`: `dung` = bản dọc (thẻ, trang khách, trang đăng nhập), `ngang` = bản ngang; không có `-sang`
  là bản có nền màu đơn vị, có `-sang` là bản trong suốt cho nền sáng và giấy trắng (bản in).
  - `collection` (ba sắc trên nền Teal / ba sắc trong suốt), `garden`, `lodge` (vàng sáng trên Xanh rừng / Xanh rừng trong suốt),
    `boutique`, `jardin` (trắng trên San hô / San hô trong suốt), `harmony` (San hô trên Kem / San hô trong suốt).
  - Ảnh PNG và `mark*.svg` của bản 1.0 vẫn để lại vì hồ sơ công ty (`organizations.logo_path`) có thể đang trỏ tới.
- Biểu tượng LC vector (không vẽ lại, lấy từ file SVG quy chuẩn 2.0): `components/pms/brand-mark-path.ts` (vòng và đôi cánh, chia
  cánh trái / phải ở x = 417,5). Component `<BrandMark tone>`: `tri` (ba sắc trên nền sáng), `tri-on-teal` (mặc định), `gold-on-teal`,
  `white-on-teal`, `teal`, `gold`, `white`, `gold-on-black`. `<UnitMark propertyId>`: biểu tượng màu đơn vị (bộ chọn cơ sở trên thanh trên).
- Bản nổi khối, không ô nền (anh HungLD yêu cầu 26/12/2026): `<BrandMark tone="tri" depth>`, chỉ dùng cho logo thanh trên của PMS. Vẫn ba màu quy chuẩn,
  mỗi phần chuyển sắc sáng tối, có bóng đổ. Mọi chỗ khác (bản in, trang khách, đăng nhập, ô chọn cơ sở) dùng bản phẳng.
- Biểu tượng thẻ trình duyệt cùng kiểu nổi khối, nền trong suốt: `public/icons/icon.svg` (tự đổi sang bộ màu nền tối của quy chuẩn khi trình duyệt
  ở giao diện tối) và `app/favicon.ico` (16/32/48, cho trình duyệt không đọc SVG).
- Biểu tượng ứng dụng đã cài (máy tính, màn hình chính điện thoại) giữ biểu tượng ba sắc trên nền Teal #0A4C4B, vì thanh tác vụ và màn hình chính có thể
  sáng hoặc tối: `public/icons/icon-192.png`, `icon-512.png`, `maskable-512.png` (biểu tượng cao 50%, trong vùng an toàn), `apple-touch-icon.png` (180). `manifest.ts` theme_color #0A4C4B.
- Bản đồ logo theo mã cơ sở: `apps/web/components/pms/brand.tsx` (`BRAND_LOGOS`, `propertyLogo`, `BrandLogo variant`, `BrandMark`, `UnitMark`).
  `BrandLogo variant`: `solid` (dọc có nền, mặc định), `horizontal`, `light`, `lightHorizontal`. Bản in (`PrintLetterhead`) dùng `light` (logo đứng trong suốt, cao 18 mm khi in, bằng khối chữ bên cạnh), theo yêu cầu 14/12/2026.
  Cơ sở thêm sau chưa có logo dùng logo Le Collection (nơi hiển thị in thêm tên cơ sở).
  Dải tiêu đề chữ trắng (trang khảo sát, trang dịch vụ tại phòng) dùng `headerBg`: nền logo nếu chữ trắng đủ tương phản, không thì Teal (Kem, San hô).
- Thêm logo cơ sở mới: chép 4 file SVG vào `public/brand/<ten>-<dung|ngang>[-sang].svg`, thêm một dòng `LOGO(...)` vào `BRAND_LOGOS`
  (màu nền, kích thước viewBox bản dọc và bản ngang).
- `middleware.ts` cho phép tải `/brand/*` khi chưa đăng nhập (trang đăng nhập, trang khách).
