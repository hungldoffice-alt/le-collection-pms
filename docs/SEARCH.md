# Tìm kiếm

## Ô tìm nhanh (Ctrl K / ⌘K, nút kính lúp trên thanh trên cùng)

- Chưa gõ: **Gần đây** (6 mục mở gần nhất, lưu trên trình duyệt, khoá `lc_recent_search`), **Tạo mới**, vài màn hình hay dùng.
- Gõ 1 ký tự: chỉ lọc màn hình, nhắc gõ thêm. Từ 2 ký tự: tìm đặt phòng (mã, mã OTA, tên khách, số phòng) và hồ sơ khách.
- Đang chọn một cơ sở: tìm trong cơ sở đó. Xem **Toàn chuỗi**: tìm ở mọi cơ sở có phòng được giao (tối đa 8), mỗi dòng có chấm màu cơ sở.
- Kết quả đặt phòng hiện tên khách, trạng thái, mã, ngày ở, số phòng, cơ sở, số dư; chữ khớp được tô vàng.
- Nút trên dòng: **Nhận phòng** (đã xác nhận, ngày đến ≤ ngày kinh doanh, có quyền FO.CHECKIN), **Trả phòng** (đang ở, FO.CHECKOUT; còn số dư thì mở folio để thu trước), **Folio**, **Mở**. Nhận/trả phòng luôn hỏi lại (docs/CONFIRM.md).
- Tab **Tất cả / Đặt phòng / Khách / Màn hình** (phím Tab để đổi), **Xem tất cả đặt phòng khớp…** mở trang Đặt phòng với từ khoá.
- Điện thoại: mở toàn màn hình, dòng cao 48px.

## Trang Đặt phòng

Ô tìm lớn ở đầu trang, tự tìm sau khi ngừng gõ 0,3 giây (không cần bấm Lọc), giữ các bộ lọc khác. Esc hoặc × để xoá.

## Không dấu

Tên khách tìm không dấu, không phân biệt hoa thường: "nguyen van hung" ra "Nguyễn Văn Hùng" (extension `unaccent` của Postgres, migration `20270105010000_unaccent`; thiếu extension thì API ghi cảnh báo và tìm có dấu như cũ). Ký tự `%` `_` người dùng gõ được tìm đúng chữ, không còn khớp tất cả.
