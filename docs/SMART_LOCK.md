# Thẻ phòng / khoá cửa (Phase 31)

PMS giữ vòng đời thẻ phòng của khách. Chưa chọn hãng khoá, nên mặc định `SMART_LOCK_PROVIDER=none`: PMS ghi nhận thẻ (bảng `key_credentials`, nhật ký `key.issue` / `key.revoke`) nhưng không gửi lệnh ra khoá.

## Khi nào cấp, khi nào thu hồi

| Nghiệp vụ | Thẻ |
|---|---|
| Nhận phòng | Cấp cho từng phòng, hiệu lực từ lúc nhận đến ngày đi lúc `LOCK_CHECKOUT_TIME` (12:00) + `LOCK_GRACE_MINUTES` (60 phút) |
| Đổi phòng khi đang ở | Thu hồi ngay thẻ phòng cũ, cấp thẻ phòng mới |
| Đổi ngày đi khi đang ở | Thu hồi, cấp lại theo ngày đi mới |
| Mất thẻ | Trang đặt phòng, mục Thẻ phòng, "Thu hồi và cấp lại" (ghi lý do) |
| Trả phòng, huỷ, không đến | Thu hồi tất cả |
| Huỷ trả phòng | Cấp lại |

Mỗi phòng của một đặt phòng chỉ có một thẻ đang hiệu lực (chỉ mục `key_credentials_one_active`).

## Tích hợp hãng khoá sau này

1. Viết lớp cài `SmartLockProvider` (`apps/api/src/smart-lock/provider.ts`): `issue()` trả `externalRef` (mã thẻ bên hệ thống khoá, không phải mã PIN rõ), `revoke()`.
2. Đăng ký tên trong `lockProviderFromEnv()`, đặt `SMART_LOCK_PROVIDER=<tên>` trong `deploy\.env`.
3. Yêu cầu với lớp thật: gọi lại không tạo thẻ thứ hai (idempotent), trả lời dưới 2 giây. Hiện lệnh khoá chạy trong cùng giao dịch với nhận / trả phòng: khoá lỗi thì nghiệp vụ huỷ. Nếu hệ thống khoá hay chậm, chuyển sang hàng đợi (outbox) trước khi bật: ghi lệnh trong giao dịch, gửi sau khi commit, thử lại khi lỗi.
