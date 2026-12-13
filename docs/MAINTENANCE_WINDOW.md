# Lịch bảo trì và chế độ chỉ xem (Phase 145)

Trang **Hệ thống → Lịch bảo trì hệ thống** (`/admin/maintenance`), quyền `SYS.MAINTENANCE` (mặc định không vai trò nào có; quản trị hệ thống luôn được). Tài khoản gắn một cơ sở không lên lịch được vì bảo trì ảnh hưởng cả chuỗi. Spec ghi `SUPER_ADMIN`: hệ thống không có vai trò này, dùng ADMIN.

## Luồng

| Giai đoạn | Khi nào | Mọi người thấy |
|---|---|---|
| Đã lên lịch | còn hơn 30 phút | không có gì |
| Sắp bảo trì | từ 30 phút trước (`MAINTENANCE_NOTICE_MINUTES`) | băng vàng đếm ngược dưới thanh trên của mọi trang |
| Đang bảo trì | từ giờ bắt đầu đến khi hết giờ / bấm kết thúc | băng đỏ "chỉ xem được"; thao tác lưu trả `503 MAINTENANCE_READ_ONLY` |
| Đã kết thúc / đã huỷ | — | băng tắt, bản ghi bị khoá |

- Lên lịch: giờ bắt đầu cách hiện tại ít nhất 30 phút, thời lượng 5 phút đến 12 giờ, nội dung báo 10–300 ký tự, không trùng giờ lịch khác (`MAINTENANCE_OVERLAP`).
- **Khẩn cấp**: bắt đầu ngay, bắt buộc ghi lý do (≥ 10 ký tự), không có giai đoạn đếm ngược.
- Kết thúc sớm (chỉ khi đang bảo trì), gia hạn 5–240 phút (sắp / đang bảo trì, tổng không quá 12 giờ, không đè lịch sau), huỷ có lý do (chỉ khi chưa bắt đầu). Mọi thao tác ghi nhật ký `maintenance.*` (lên lịch là nhạy cảm).
- Trigger `maintenance_windows_guard`: không xoá; lịch đã kết thúc / huỷ không sửa được; người tạo, thời điểm tạo, nội dung báo không sửa được (`MAINTENANCE_LOCKED`). CHECK: tối đa 12 giờ, không vừa kết thúc vừa huỷ.

## Chế độ chỉ xem

- `AuthGuard` chặn mọi phương thức khác GET / HEAD / OPTIONS khi có lịch đang diễn ra, kể cả đường dẫn công khai (webhook, cổng thanh toán gọi lại thì nhận 503 và thường tự gửi lại).
- Vẫn cho phép: đăng nhập, đăng xuất, làm mới phiên, vé realtime, xác thực MFA, đánh dấu đã xem ghi chú phát hành, chính các lệnh `system/maintenance` (để kết thúc sớm), `health`.
- Mọi trang xem (sơ đồ phòng, khách đang ở, liên hệ khẩn cấp, báo cáo) chạy bình thường.
- Mỗi tiến trình API nhớ trạng thái `MAINTENANCE_CACHE_MS` (5 giây); tiến trình nhận lệnh lên lịch / kết thúc xoá bộ nhớ ngay.
- **Việc chạy nền vẫn chạy** (night audit tự động, đồng bộ, quét cảnh báo): nên chọn giờ bảo trì ngoài giờ chốt ngày. Nếu cần dừng hẳn ghi dữ liệu (khôi phục cơ sở dữ liệu), dùng thêm chế độ phong toả khẩn cấp (Phase 76) hoặc dừng tiến trình worker.

## Thông báo

- Băng trên web hỏi lại trạng thái mỗi phút (tab ẩn thì không hỏi) và khi hết giờ đếm; đếm từng giây ở trình duyệt.
- Mỗi phút tiến trình chạy nền kiểm tra: tới T-30 phát sự kiện realtime `system.maintenance` (COUNTDOWN) một lần, tới giờ bắt đầu phát ACTIVE một lần; lên lịch, gia hạn, kết thúc, huỷ cũng phát.

## API

`GET system/maintenance/status` (mọi vai trò) · `GET system/maintenance` · `POST system/maintenance {startsAt, durationMinutes, message, urgent?, urgentReason?}` · `POST system/maintenance/:id/end` · `POST system/maintenance/:id/extend {minutes}` · `POST system/maintenance/:id/cancel {reason}`.
