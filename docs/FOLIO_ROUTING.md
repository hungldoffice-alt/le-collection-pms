# Định tuyến folio cho đặt phòng

Bản sửa 4 sau đánh giá tài liệu kiến trúc (13/12/2026). Trước đây chỉ đoàn có folio tổng mới tự chuyển phát sinh; đặt phòng lẻ
(công ty trả tiền phòng, khách tự trả dịch vụ) phải "Chuyển dòng" bằng tay mỗi ngày.

## Cách dùng

Trang đặt phòng, mục **Định tuyến folio** (cũng có trong ngăn Folio): **Thêm quy tắc**, chọn folio đích (có sẵn hoặc mở folio mới),
chọn loại khoản (Tiền phòng = đêm phòng, giường phụ, nhận sớm, trả muộn; ăn uống; minibar; spa…) hoặc **Mọi khoản**, lưu.
Muốn đổi thì **Kết thúc** quy tắc cũ rồi đặt quy tắc mới.

Quyền: `CH.TRANSFER` (như chuyển dòng). Xem danh sách: lễ tân, kế toán, quản lý. Hộp xác nhận `ch.route`, `ch.route_end`.

## Thứ tự chọn folio (`apps/api/src/folio/routing.ts`)

1. Folio tổng của đoàn (sự kiện đã chốt, folio tổng còn mở, quy tắc chuyển của đoàn khớp bộ phận).
2. Folio "OTA thu hộ" cho tiền phòng khi OTA đã thu của khách.
3. Quy tắc của đặt phòng, mới nhất trước, khi folio đích còn mở. Folio đích đã đóng thì khoản về folio khách.
4. Folio chính của khách.

Áp cho khoản ghi tự động: đêm phòng và giường phụ ở Kiểm toán đêm, minibar và bồi thường khi kiểm phòng trước khi trả, ăn uống ghi
phòng, spa, giặt là, dịch vụ đặt kèm. Ghi phát sinh tay vẫn ghi vào folio người dùng chọn. Phụ thu nâng hạng do khách tự nhận vẫn
về folio khách. Quy tắc không chuyển khoản đã ghi trước đó.

## Kiểm soát

- Bảng `folio_routing_rules` (migration `20270304010000_folio_routing_rules`). Trigger CSDL: không xoá, không sửa nội dung, chỉ
  kết thúc một lần; folio đích phải thuộc cùng đặt phòng. Ràng buộc: phải có bộ phận hoặc "mọi khoản".
- Mỗi bộ phận chỉ có một quy tắc đang chạy (API báo 409 khi trùng).
- Nhật ký: `folio.routing_rule.create`, `folio.routing_rule.end` (và `folio.open` khi mở folio mới từ quy tắc).
- Test: `apps/api/test/folio-routing.spec.ts`.
