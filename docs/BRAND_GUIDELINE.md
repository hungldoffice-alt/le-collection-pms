# Quy chuẩn thương hiệu trên PMS (Le Collection 1.0, 12/2026)

Nguồn: tài liệu "Quy chuẩn thương hiệu Le Collection" phiên bản 1.0 (12/2026), bản PDF lưu trong thư mục dự án. Mục "ĐÃ CHỐT" làm theo đúng; mục "ĐỀ XUẤT" dùng ở mức tối thiểu và ghi rõ dưới đây để đổi lại được dễ.

Dữ liệu thương hiệu dùng chung nằm ở `packages/shared/src/brand.ts` (`BRAND_COLORS`, `BRAND_PHONE`, `UNIT_BRANDS`, `COMPANY_BRAND`, `brandPhone`, `contrastRatio`). Web, API và seed đều đọc từ đây; không gõ lại tên, địa chỉ, số điện thoại ở chỗ khác.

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

## Chữ

- **Montserrat** (đã chốt) cho toàn bộ giao diện và bản in: SemiBold 600 tên và tiêu đề, Medium 500 giãn chữ 9% cho nhãn, Regular 400 nội dung và bảng, Bold 700 số điện thoại. Phông đóng gói sẵn trong bản build (`@fontsource-variable/montserrat`, giấy phép OFL), không tải từ Google khi build hay khi mở trang; trình duyệt chỉ tải phần chữ cần (latin, tiếng Việt). Máy chưa tải xong thì tạm hiện Arial.
- **Cormorant Garamond** (đề xuất) chỉ dùng qua lớp `font-serif` cho tiêu đề cảm xúc trên trang khách: lời cảm ơn khi khai nhận phòng trước, tiêu đề khảo sát, số phòng trên trang dịch vụ tại phòng, tiêu đề nâng hạng phòng. Luôn chữ số thẳng hàng (`lining-nums`). Không tải sẵn. Bỏ đề xuất: xoá `font-serif` ở bốn chỗ đó.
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

- Biểu tượng LC (giọt nước / chiếc lá) là đường vector lấy trực tiếp từ file quy chuẩn, không vẽ lại: `apps/web/components/pms/brand-mark-path.ts`, `public/brand/mark.svg` (vàng trên teal), `mark-gold.svg`, `mark-teal.svg`. `<BrandMark tone>` có các bản màu theo quy chuẩn.
- Icon ứng dụng (favicon, PWA, apple-touch) sinh lại từ vector trên nền Teal #0A4C4B.
- Logo đầy đủ của công ty và từng đơn vị vẫn là ảnh PNG cũ (`public/brand/*.png`) vì PMS chưa có thư mục `logos/` (SVG 6 màu) nêu trong quy chuẩn. Khi có file, thay ảnh và sửa `BRAND_LOGOS` trong `components/pms/brand.tsx`.
- Ấn phẩm khách lưu trú dùng logo đơn vị (trang khai nhận phòng trước, trang dịch vụ tại phòng, khảo sát). Villa Jardin chưa có logo đầy đủ: dùng logo Le Collection kèm tên.

## Còn mở trong quy chuẩn

Logo vector gốc Le Collection và Le Boutique, logo đầy đủ Villa Jardin, khẩu hiệu, tên miền và email chung.
