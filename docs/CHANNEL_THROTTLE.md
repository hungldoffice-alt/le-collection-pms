# Điều tiết kênh OTA theo công suất (Phase 117)

Khi một đêm gần kín, phòng cuối nên bán qua web trực tiếp hoặc kênh hoa hồng thấp. PMS tính đêm nào cần đóng / hạn chế kênh nào, còn thao tác trên kênh vẫn do người phụ trách làm trên OneCMS (**OneCMS chỉ đọc, PMS không đẩy giá / phòng lên kênh**).

## Thiết lập (trang Kinh doanh → Điều tiết kênh OTA, quyền `RM.CHANNEL`)

1. Nhập % hoa hồng từng kênh OTA / đại lý. Bậc: dưới 10% thấp, 10–15% vừa, từ 15% cao.
2. Tạo quy tắc: **công suất từ X%** (50–100) thì **đóng** hoặc **chỉ bán tối thiểu N đêm** cho kênh có hoa hồng từ mức đã chọn, trong N ngày tới (mặc định 90). Quy tắc không sửa được, chỉ ngừng dùng rồi tạo mới.

## Cách chạy

- Quét mỗi 15 phút (`CHANNEL_THROTTLE_SCAN_MS`) và ngay sau khi tạo / ngừng quy tắc. Công suất đêm = đêm phòng đã bán + bán vượt chưa xếp phòng, chia số phòng bán được.
- Đạt ngưỡng: mở lịch đóng cho (kênh, đêm), báo realtime và webhook `channel.throttle` (`CHANNEL_THROTTLE_WEBHOOK_URL`). Người phụ trách đóng trên OneCMS rồi bấm **Đã đóng trên kênh**.
- Công suất xuống dưới ngưỡng trừ khoảng đệm (`CHANNEL_THROTTLE_HYSTERESIS_PCT`, 3 điểm) thì có gợi ý mở lại; mở trên OneCMS rồi bấm **Đã mở lại**.
- Web trực tiếp, đặt tại quầy, vãng lai không bao giờ bị đóng. Lịch đóng không sửa / xoá được (trigger `CHANNEL_CLOSURE_IMMUTABLE`).

## Đặt phòng lọt kênh

Tạo đặt phòng (thường hoặc bán vượt) từ kênh đang đóng / hạn chế đêm đó trả 409 `CHANNEL_CLOSED`. Nếu khách vẫn vào (kênh chưa kịp đóng), lễ tân ghi lý do (≥ 5 ký tự); đặt phòng được đánh dấu `channel_leak` và ghi nhật ký `reservation.channel_leak` để đối chiếu.
