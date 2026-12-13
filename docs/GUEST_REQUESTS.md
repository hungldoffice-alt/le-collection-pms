# QR dịch vụ phòng và hạn nhận việc (Phase 116)

## QR theo lượt ở

Mỗi phòng của đặt phòng đang ở có một mã QR riêng (32 ký tự ngẫu nhiên). Khách quét mở trang `/stay/<mã>` để gửi yêu cầu (đồ dùng, dọn phòng, spa, sửa chữa) và đánh giá, không cần cài ứng dụng.

| Sự kiện | QR |
|---|---|
| Nhận phòng | cấp cho từng phòng |
| Đổi phòng | thu hồi QR phòng cũ, cấp QR phòng mới |
| Trả phòng, huỷ, không đến | thu hồi tất cả |
| Mở lại trả phòng | cấp mới |

Cấp và thu hồi chạy trong cùng giao dịch với nghiệp vụ, có nhật ký `stay_pass.issue` / `stay_pass.revoke`. Trang khách đang mở bị tải lại ngay khi QR bị thu hồi.

Lễ tân in **Phiếu QR** (song ngữ Việt / Anh) từ trang đặt phòng, hoặc **Cấp lại** khi khách làm mất phiếu (quyền `FO.STAY_PASS`, mã cũ hết hiệu lực).

QR cũ dán cố định trong phòng tắt mặc định. Bật lại bằng `CONCIERGE_ROOM_QR=on` nếu cơ sở chưa kịp chuyển.

## Hạn nhận việc

Mỗi yêu cầu có hạn nhận việc `sla_due_at` = lúc gửi + `GUEST_REQUEST_SLA_MIN` (15 phút). Đặt riêng theo loại bằng `GUEST_REQUEST_SLA_MIN_<KIND>`, ví dụ `GUEST_REQUEST_SLA_MIN_MAINTENANCE=10`.

Mỗi phút (`GUEST_REQUEST_SLA_SCAN_MS`) PMS quét yêu cầu chưa ai nhận đã quá hạn:

- báo realtime `guest.request.escalated` tới quản lý trực (tài khoản có `FO.GUEST.SLA` tại cơ sở; không có thì người có quyền toàn chuỗi; quản trị hệ thống thuần không tính);
- gửi webhook `guest_request.sla_breach` (`GUEST_REQUEST_ESCALATION_WEBHOOK_URL`);
- mỗi yêu cầu chỉ báo một lần (`escalated_at`, `escalated_to`).

Bảng yêu cầu hiện "Sắp quá hạn", "Quá hạn nhận việc", "Đã báo quản lý trực". Tab **Đúng hạn** trên trang Yêu cầu khách (`GET properties/:id/guest-requests/sla`): theo từng loại, số yêu cầu nhận đúng hạn, trễ, đang quá hạn, đã báo quản lý, tỷ lệ đúng hạn và số phút nhận việc trung vị.
