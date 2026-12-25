# Quy chuẩn thương hiệu trên PMS (Le Collection 2.0, 13/12/2026)

Nguồn: tài liệu "Quy chuẩn thương hiệu Le Collection" phiên bản 2.0 (13/12/2026), mọi mục đều ĐÃ CHỐT. Bản 2.0 thay bản 1.0 ở logo công ty
(logo ba sắc), bộ logo SVG sáu đơn vị, bảng màu phụ và phông chữ (chỉ Montserrat). Màu chính, màu đơn vị, tên, địa chỉ, số điện thoại không đổi.
Bản PDF và bộ logo gốc lưu ở nhánh chuyển tệp `claude/project-thread-ww0wt1`, thư mục `design/brand-v2/` (không gộp nhánh này).

Dữ liệu thương hiệu dùng chung nằm ở `packages/shared/src/brand.ts` (`BRAND_COLORS`, `TRI_COLOR_MARK`, `BRAND_SECONDARY`, `BRAND_PHONE`, `UNIT_BRANDS`, `COMPANY_BRAND`, `brandPhone`, `contrastRatio`). Web, API và seed đều đọc từ đây; không gõ lại tên, địa chỉ, số điện thoại ở chỗ khác.

## Màu (đã chốt)

| Màu | Hex | Trên PMS |
|---|---|---|
| Teal | #0A4C4B | `primary`: nút chính, liên kết, thanh trên, icon ứng dụng, viền đầu bản in (60%) |
| Ngà | #F4EEDF | `secondary` / `muted`: nền phụ, ô nhập; nền trang là ngà pha trắng #FAF7EF (25%) |
| Vàng phẳng | #C9A24A | `gold`: điểm nhấn hiếm (VIP, ưu tiên, dải dưới thanh trên, gạch dưới đầu bản in). Không làm nền lớn (10%) |
| Mực | #1E2A2A | `foreground`: chữ nội dung (5%) |

- Chữ vàng trên teal chỉ đạt 4,1:1, nên chỉ dùng cho chữ lớn. Chữ nhấn màu vàng trên nền sáng dùng vàng trầm #8A6A1F (`brand-secondary`, `gold-deep`).
- Vàng chuyển sắc #C89028 → #F0E888 chỉ dành cho logo trên màn hình và in nhũ; PMS không dùng.
- Thang `lagoon-*` và `sand-*` cũ giữ tên để các màn hình cũ không vỡ, giá trị đã đổi: `lagoon-700` = Teal, `sand-200` = Ngà.
- Màu trạng thái (thành công, cảnh báo, lỗi, thông tin) và màu phân hệ (khách sạn, nhà hàng, spa) là màu chức năng, không thuộc quy chuẩn thương hiệu, giữ nguyên.

## Màu đơn vị (đã chốt)

| Đơn vị | Nền | Chữ / logo | Trên PMS (`property-*`) |
|---|---|---|---|
| Le Garden, Le Lodge | Xanh rừng #163626 | Vàng #E2BE6A | `garden`, `lodge` = #163626 (hai đơn vị cùng màu, phân biệt bằng tên) |
| Le Boutique, Villa Jardin | San hô #F2795B | Trắng | `boutique`, `jardin` = #F2795B; chữ nhỏ dùng san hô đậm #A8442C (`property-coral-deep`) vì trắng trên san hô chỉ 2,7:1 |
| Le Harmony | Kem #F7EFE3 | San hô #F2795B / #A8442C | `harmony` = #D9603F (màu nhấn) |

Màu đơn vị dùng cho chấm màu, chip lọc, viền trái thẻ, ô có khách trên lịch phòng (`propertyStyle(id)`, `<PropertyTag>`). Dải dưới thanh trên của ứng dụng là Teal 6 phần + Vàng 1 phần.

## Logo ba sắc (2.0)

| Phần | Trên nền sáng | Trên nền Teal |
|---|---|---|
| Vòng (chữ C) | Teal #0A4C4B | Ngà #F4EEDF |
| Cánh trái | Xanh rừng #163626 | Vàng sáng #E2BE6A |
| Cánh phải | San hô đậm #D9603F | San hô sáng #F2795B |

`TRI_COLOR_MARK.light` / `.dark`. Bản chuyển sắc chỉ dùng trên màn hình quảng bá, PMS không dùng.

## Bảng màu phụ (2.0)

Cát #E8DCC6, Biển #4F8F8C, Rêu #6F7F4E, Hoàng hôn #E59A62, Đá #8C8578 (`BRAND_SECONDARY`, Tailwind `accent2-sand|sea|moss|sunset|stone`).
Tối đa 20% bề mặt, chỉ cho biểu đồ nhiều chuỗi và ô thông tin. Biểu đồ một chuỗi theo cơ sở vẫn dùng màu đơn vị (màu theo đối tượng).
Không dùng màu phụ cho trạng thái (thành công, cảnh báo, lỗi).

## Khung vòm, hoạ tiết cùng tông (2.0)

Collection #0A4C4B / #11605E, Garden và Lodge #163626 / #244C38, Boutique #F2795B / #F48A6F, Harmony #F7EFE3 / #EEDCC6.
PMS dùng khung vòm Teal / #11605E quanh logo ở trang đăng nhập. Quy chuẩn chưa kèm file hoạ tiết SVG nên chưa dùng hoạ tiết.

## Chữ

- **Montserrat** (đã chốt) cho toàn bộ giao diện và bản in: SemiBold 600 tên và tiêu đề, Medium 500 giãn chữ 9% cho nhãn, Regular 400 nội dung và bảng, Bold 700 số điện thoại. Phông đóng gói sẵn trong bản build (`@fontsource-variable/montserrat`, giấy phép OFL), không tải từ Google khi build hay khi mở trang; trình duyệt chỉ tải phần chữ cần (latin, tiếng Việt). Máy chưa tải xong thì tạm hiện Arial.
- Quy chuẩn 2.0 chỉ dùng Montserrat: đã bỏ Cormorant Garamond (lớp `font-serif`, gói `@fontsource-variable/cormorant-garamond`). Bốn tiêu đề trên trang khách trước đây dùng chữ có chân nay dùng `font-display`.
- **Noto Sans KR** đứng sau Montserrat trong danh sách font để chữ Hàn hiện đúng (Le Harmony) nếu máy có cài.

## Tên, địa chỉ, điện thoại (đã chốt)

- Tên đầy đủ / tên ngắn: Le Garden Resort & Spa Phú Quốc (Le Garden), Le Lodge & Glamping Cây Sao (Le Lodge), Le Boutique Hotel Phú Quốc (Le Boutique), Le Boutique Villa Jardin (Villa Jardin), Le Harmony Spa & Wellness (Le Harmony). Luôn có "&", "Le" + dấu cách.
- Migration `20270225010000_brand_guideline_names_addresses` ghi lại tên, tên ngắn, địa chỉ của 5 cơ sở theo quy chuẩn. Tên pháp lý trên hoá đơn (hồ sơ công ty, mẫu hoá đơn) không đổi.
- Một số điện thoại cho cả chuỗi: **+84 792 932 666** (trong nước 0792 932 666). Số 0972 932 666 là số SAI. Không dùng chữ "HOTLINE".
  - Bản in luôn in số chuẩn (`brandPhone`): nếu hồ sơ công ty để trống hoặc ghi số sai thì in +84 792 932 666.
  - Tin nhắn gửi khách (biến `{{hotline}}`) cũng qua `brandPhone(GUEST_HOTLINE)`.
  - Migration trên sửa `company_profile.phone` khi đang trống hoặc là số sai.
- Công ty: CÔNG TY TNHH LE COLLECTION, MST 1702335369.

## Logo

- Logo công ty là logo ba sắc. Thanh trên của ứng dụng dùng biểu tượng ba sắc trên nền sáng, bản nổi khối không ô nền (`<BrandMark tone="tri" depth>`, anh HungLD yêu cầu 26/12/2026; ngoại lệ so với quy tắc không dùng logo chuyển sắc, chỉ áp cho thanh trên và thẻ trình duyệt). Bản in và trang khách giữ logo phẳng.
- Sáu đơn vị có logo SVG chính thức (bản dọc, bản ngang; có nền màu đơn vị và trong suốt), xem `docs/BRANDING.md`. Villa Jardin đã có logo riêng.
- Biểu tượng LC (giọt nước / chiếc lá) là đường vector lấy trực tiếp từ file SVG của quy chuẩn, không vẽ lại: `apps/web/components/pms/brand-mark-path.ts`.
- Icon thẻ trình duyệt (`icon.svg`, `favicon.ico`) là biểu tượng nổi khối, nền trong suốt. Icon ứng dụng đã cài (PWA, apple-touch) giữ biểu tượng ba sắc trên nền Teal #0A4C4B.
- Ấn phẩm khách lưu trú dùng logo đơn vị (trang khai nhận phòng trước, trang dịch vụ tại phòng, khảo sát). Bản in dùng logo đứng trong suốt (đổi từ logo ngang ngày 14/12/2026).

## Còn mở

Tên miền lecollection.vn đã chốt nhưng PMS chưa chạy https trên tên miền này. Màu đồng phục Kem #EEE7DA không dùng trên PMS.
