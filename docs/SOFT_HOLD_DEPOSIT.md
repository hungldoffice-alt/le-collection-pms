# Giữ phòng 15 phút kèm cọc VietQR (Phase 166)

Quyền `FO.SOFTHOLD` (mặc định lễ tân, kinh doanh, quản lý). Tạo từ **Hộp thư khách → Phòng trống**, xem ở tab **Phòng đang giữ** (`/guest-inbox?tab=holds`).

## Cách hoạt động

1. Nhân viên chọn hạng phòng, ngày đến, số đêm cho khách đang nhắn. Hệ thống tạo **đặt phòng tạm** (`TENTATIVE`) chiếm đúng một phòng trống của hạng đó, hạn giữ `SOFT_HOLD_MINUTES` phút (mặc định 15, cho phép 5–60).
2. Tiền cọc mặc định là **tiền đêm đầu**; đặt `SOFT_HOLD_DEPOSIT_PCT` (1–100) để lấy theo phần trăm tổng tiền phòng, làm tròn lên 1.000 ₫. Hệ thống tạo yêu cầu thanh toán VietQR (dùng tài khoản nhận tiền của pháp nhân, hoặc `VIETQR_ACCOUNT_NO`) và nhắn khách qua đúng kênh: hạng phòng, ngày, giờ hết hạn giữ, số tiền cọc và liên kết trang thanh toán có mã QR (tiếng Việt hoặc tiếng Anh).
3. Khách chuyển khoản đúng nội dung: webhook SePay nhận tiền như mọi yêu cầu thanh toán, rồi trong cùng giao dịch chuyển đặt phòng sang **Đã xác nhận** và đánh dấu giữ phòng **Đã nhận cọc**. Chuyển thiếu vẫn xác nhận; lễ tân thấy cảnh báo thiếu tiền như mọi đặt phòng.
4. Hết giờ chưa có tiền: máy quét (mỗi `SOFT_HOLD_SWEEP_MS`, mặc định 30 giây) huỷ đặt phòng tạm, nhả phòng, huỷ yêu cầu thanh toán và ghi **Hết giờ, đã nhả**.
5. Khách đổi ý: **Nhả phòng** kèm lý do (xác nhận cấp 2).

## Chặn sai sót

- Mỗi cuộc trò chuyện chỉ một giữ phòng đang chạy (`SOFTHOLD_ACTIVE_EXISTS`); mỗi nhân viên tối đa `SOFT_HOLD_MAX_PER_USER` (5) giữ phòng cùng lúc (`SOFTHOLD_LIMIT`).
- Hết phòng trống trong khoảng ngày thì báo `SOFTHOLD_NO_ROOM`, không bán vượt.
- Tiền về đúng lúc máy quét nhả phòng: hai việc khoá cùng thứ tự (yêu cầu thanh toán → giữ phòng → phòng) nên chỉ một việc thắng. Tiền về sau khi đã nhả thì vẫn ghi vào folio và nhật ký "tiền về sau khi huỷ" để lễ tân hoàn tiền hoặc đặt lại; đặt phòng đã nhả không tự mở lại.
- Máy quét đặt phòng tạm của trang đặt phòng trực tuyến bỏ qua đặt phòng đang giữ mềm, chỉ máy quét giữ phòng mới nhả.

## Biến môi trường

`SOFT_HOLD_MINUTES` (15), `SOFT_HOLD_DEPOSIT_PCT` (0 = đêm đầu), `SOFT_HOLD_MAX_PER_USER` (5), `SOFT_HOLD_SWEEP_MS` (30000).
