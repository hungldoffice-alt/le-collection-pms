# Trung tâm danh tiếng và khôi phục khách đánh giá thấp (Phase 142)

Trang **Lễ tân → Trung tâm danh tiếng** (`/reviews/hub`). Xem: quản lý, kinh doanh, lễ tân, tài khoản chỉ xem. Liên hệ khách và đóng việc: quyền `SM.REVIEW.RECOVERY` (quản lý, lễ tân, kinh doanh). Gắn đặt phòng, sửa chủ đề, tải CSV: `SM.REVIEW`.

## Nguồn đánh giá

- Google, Booking.com, Agoda, Expedia, Tripadvisor, Traveloka, Airbnb: **ghi tay** hoặc **tải CSV** (cột `source, externalId, rating, reviewedAt, title, body, reviewerName, reservationRef`; tối đa 500 dòng; trùng mã đánh giá trên kênh thì bỏ qua). Không tự lấy từ Google hay OTA, không tự trả lời lên kênh.
- Khảo sát sau lưu trú (Phase 30): khách gửi khảo sát thì có ngay một dòng nguồn "Khảo sát sau lưu trú" (thang 5) gắn đặt phòng.

## Chủ đề vận hành

Vệ sinh, Phục vụ, Cơ sở vật chất, Ăn uống, Spa. Người ghi chọn chủ đề; không chọn thì máy phân theo từ khoá tiếng Việt (cụm từ so sau khi bỏ dấu; vài từ một âm tiết như "bẩn", "dơ", "hôi" so trên chữ có dấu để không nhầm với "bạn / bàn", "hỏi / hơi") và tiếng Anh. Sửa được sau.

## Việc khôi phục 30 phút

- Điểm thang 5 **dưới 4,0** hoặc thang 10 **dưới 7,5** (so trên điểm gốc của kênh; `REPUTATION_RECOVERY_BELOW_5`, `REPUTATION_RECOVERY_BELOW_10`): mở việc ở trạng thái **Chưa liên hệ**, hạn = lúc ghi + `REPUTATION_RECOVERY_MINUTES` (30).
- Báo ngay cho quản lý cơ sở: realtime `review.recovery` tới cơ sở và webhook (`REPUTATION_WEBHOOK_URL`, không có thì `ALERT_WEBHOOK_URL`).
- Gắn đặt phòng: mã đặt phòng PMS hoặc mã booking của kênh cùng cơ sở.
- **Đã liên hệ khách**: cách liên hệ (gọi, Zalo, email, gặp, tin nhắn trên kênh) và nội dung → trạng thái Đã liên hệ.
- **Xử lý xong**: ghi cách đã xử lý từ 10 ký tự; khảo sát gắn kèm cũng được đánh dấu đã xử lý.
- Quét nền mỗi `REPUTATION_SCAN_MS` (5 phút): việc quá hạn mà chưa liên hệ được báo một lần cho quản trị chuỗi (vai trò quản trị) và cơ sở, ghi nhật ký `review.recovery_overdue`.

## Số liệu

Theo cơ sở và khoảng 30 / 90 / 365 ngày: số đánh giá, điểm trung bình (quy về thang 5), theo kênh, theo chủ đề (số lần nhắc, điểm trung bình, số điểm thấp), hàng việc khôi phục. Người xem nhiều cơ sở có thêm bảng so sánh cả chuỗi.

## API

`POST properties/:pid/reviews {…, topics?, reservationRef?}` · `POST properties/:pid/reviews/import {rows}` · `GET properties/:pid/reputation-hub?days=` · `GET reputation-hub?days=` · `POST reviews/:id/outreach {channel, note}` · `POST reviews/:id/resolve {note}` · `PATCH reviews/:id/tags {reservationRef?, topics?}`.
