# Tỉ trọng doanh thu theo kênh (Phase 140)

Trang **Doanh thu → Tỉ trọng doanh thu theo kênh** (`/revenue/channel-mix`), quyền `RM.CHANNEL` (quản lý, kinh doanh).

## Cách tính

- Doanh thu phòng = giá từng đêm (đã gồm phí phục vụ, VAT; có giá theo đêm thì lấy giá đêm) của các đêm phòng có khách, phòng mở bán, đặt phòng đã xác nhận / đang ở / đã trả phòng. Không tính phòng nội bộ, khách mời, đặt huỷ, không đến.
- Hai cửa sổ tính từ ngày kinh doanh: **30 ngày đã qua** và **60 ngày tới (đã đặt)**.
- Nhóm kênh:
  - đại lý loại OTA → OTA (tên đại lý); đại lý doanh nghiệp → Doanh nghiệp; đại lý TA, TO → Đại lý, lữ hành;
  - nguồn đặt loại OTA → OTA; nguồn `CORPORATE` hoặc phân khúc "Corporate…" → Doanh nghiệp; nguồn trực tiếp, khách vãng lai → Trực tiếp; còn lại theo loại nguồn.

## Cảnh báo

- Một kênh OTA chiếm **quá** `CHANNEL_OTA_MAX_PCT` (40%) doanh thu phòng của cửa sổ, hoặc Trực tiếp + Doanh nghiệp **dưới** `CHANNEL_DIRECT_MIN_PCT` (25%).
- Cửa sổ ít hơn `CHANNEL_MIX_MIN_ROOM_NIGHTS` (30) đêm phòng thì chưa xét (cảnh báo cũ của cửa sổ đó giữ nguyên).
- Quét nền mỗi `CHANNEL_MIX_INTERVAL_MS` (6 giờ; 0 = tắt) hoặc bấm "Tính lại ngay": lưu ảnh chụp mỗi ngày (`channel_mix_snapshots`), mở cảnh báo mới (`channel_concentration_alerts`, một cảnh báo mở cho mỗi cửa sổ + loại + kênh), báo realtime `channel.concentration` và webhook (`CHANNEL_MIX_WEBHOOK_URL`, không có thì `ALERT_WEBHOOK_URL`); hết vượt thì tự đóng.
- Quản lý doanh thu **ghi nhận** cảnh báo kèm kế hoạch xử lý từ 10 ký tự.

## Không làm

- Không lấy số liệu từ OTA, OneCMS (chỉ đọc đặt phòng trong PMS), không đóng / mở kênh tự động. Đóng kênh theo công suất vẫn ở Phase 117.

## API

`GET properties/:pid/channel-mix` · `POST properties/:pid/channel-mix/run` · `POST channel-concentration-alerts/:id/ack {note}`.
