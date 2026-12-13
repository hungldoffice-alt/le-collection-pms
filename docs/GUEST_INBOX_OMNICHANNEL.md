# Hộp thư khách hợp nhất (Phase 165)

Trang **Lễ tân → Hộp thư khách (Zalo, WhatsApp, chat)** (`/guest-inbox`), quyền `FO.INBOX` (mặc định lễ tân, kinh doanh, quản lý).

Tin khách nhắn qua **Zalo OA**, **WhatsApp Business** và **khung chat trên trang đặt phòng** (`/book`) về chung một hộp thư theo cơ sở. Mỗi cuộc trò chuyện gắn được với hồ sơ khách (tự gắn khi số điện thoại hoặc email khớp đúng một khách), xem được đặt phòng sắp tới, phòng trống và tạo giữ phòng 15 phút ngay trong cuộc trò chuyện.

## Kênh và cấu hình

| Kênh | Biến môi trường | Xác thực webhook | Nhắn tự do |
|---|---|---|---|
| Zalo OA | `ZALO_APP_ID`, `ZALO_OA_SECRET_KEY` (gửi tin dùng cấu hình ZNS sẵn có `ZALO_APP_SECRET`, `ZALO_REFRESH_TOKEN`) | `X-ZEvent-Signature` = sha256(appId + nội dung gốc + timestamp + OA secret key), bỏ tin lệch giờ quá 10 phút | 48 giờ sau tin cuối của khách |
| WhatsApp | `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` (gửi tin dùng `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` sẵn có) | `X-Hub-Signature-256` HMAC-SHA256 bằng app secret; GET xác minh bằng verify token | 24 giờ |
| Chat trên web | không cần | mã phiên ngẫu nhiên lưu ở trình duyệt khách; giới hạn `WEBCHAT_START_LIMIT` (5) phiên và `WEBCHAT_SEND_LIMIT` (20) tin mỗi IP | 7 ngày |

Chưa đặt biến của kênh nào thì webhook kênh đó trả 503 (chưa cấu hình), không nhận tin giả. Địa chỉ webhook khai với Zalo / Meta:

- `https://<máy chủ>/api/webhooks/zalo-oa`
- `https://<máy chủ>/api/webhooks/whatsapp`

Tin trùng (cùng mã tin của kênh) chỉ ghi một lần.

## Làm việc với hộp thư

- Bộ lọc: **Chờ trả lời**, **Chờ khách**, **Đã xong**, **Của tôi**. Trang tự làm mới mỗi 30 giây khi đang mở.
- Trả lời đi đúng kênh khách nhắn. Quá khung giờ của kênh thì hệ thống chặn trước khi gửi (`INBOX_WINDOW_CLOSED`): gọi điện hoặc chờ khách nhắn lại. Gửi lỗi từ phía kênh thì tin ghi trạng thái lỗi để nhân viên thấy.
- **Ghi chú nội bộ** không gửi cho khách.
- **Nhận về mình** gán cuộc trò chuyện cho người đang trực (**Bỏ nhận** để trả lại).
- **Gắn / Gỡ hồ sơ** khách: hệ thống gợi ý các hồ sơ khớp số điện thoại, email hoặc tên; chưa khớp hồ sơ nào thì hồ sơ mới được tạo khi khách đặt phòng.
- **Xem phòng trống**: chọn ngày đến, số đêm để xem hạng phòng còn trống và giá, rồi **Giữ phòng 15 phút** (Phase 166).

## Ngừng nhận tin

Khách nhắn một từ ngừng (STOP, HỦY, DỪNG, "dừng gửi", "unsubscribe"…, không phân biệt dấu) thì hồ sơ khách gắn với cuộc trò chuyện được đánh dấu **không nhận tin quảng bá** (`guests.marketing_opt_out_at`). Nhân viên cũng bấm được **Khách ngừng nhận tin**. Mã mời quay lại (Phase 168) bỏ qua các khách này; tin giao dịch (xác nhận đặt phòng, nhắc cọc) vẫn gửi.

## Dữ liệu cá nhân

Ẩn danh khách xoá nội dung tin nhắn của khách, số điện thoại, email, tên hiển thị ở mọi cuộc trò chuyện đã gắn với khách và huỷ mã mời quay lại chưa dùng.

## Giới hạn

- Không gửi tin mẫu (ZNS / template WhatsApp) từ hộp thư; tin mẫu vẫn đi qua hộp thư đi sẵn có.
- Ảnh, tệp, tin thoại khách gửi chỉ ghi một dòng mô tả (ví dụ "[Khách gửi ảnh]"), không tải về máy chủ.
