# Đối soát phòng thực tế với PMS: phát hiện ở chui (Phase 123)

So hoạt động thực tế của phòng với trạng thái trên PMS. Phòng **trống / huỷ / không đến / đã trả** mà có dấu hiệu có người ở thì ghi dấu hiệu; dấu hiệu mạnh báo ngay cảnh báo bảo mật `CRITICAL_UNBILLED_OCCUPANCY` (trang **Bảo mật**, realtime, webhook `INTEGRITY_WEBHOOK_URL` hoặc `ALERT_WEBHOOK_URL`).

## Nguồn dấu hiệu

| Dấu hiệu | Nguồn | Mức |
|---|---|---|
| `LOCK_GUEST` Thẻ khách mở cửa | Lượt mở khoá (API / tệp CSV / nhập tay) | Mạnh |
| `LOCK_STAFF_NIGHT` Thẻ nhân viên / thẻ tổng mở cửa ban đêm | Lượt mở khoá, khung `INTEGRITY_NIGHT_HOURS` (22-6) | Mạnh |
| `HK_FOUND_USED` Buồng phòng thấy đã có người ở | Nút trên thẻ phòng (`HK.STATUS`), mô tả ≥ 10 ký tự | Mạnh |
| `KEY_NOT_REVOKED` Thẻ còn hiệu lực của đặt phòng đã huỷ / không đến / đã trả | Quét sau Night Audit | Mạnh |
| `UTILITY_SPIKE` Điện / nước phòng trống tăng vọt | Chỉ số công tơ riêng phòng (mã công tơ = số phòng), so bình quân 14 ngày, `ROOM_UTILITY_SPIKE_PCT` 50, `ROOM_UTILITY_MIN_USAGE` 1 | Yếu |
| `HK_DIRTY_VACANT` Phòng trống đã sạch bị chuyển bẩn (≥ 60 phút sau khi dọn) | Nhật ký trạng thái phòng | Yếu |

Mức của phòng trong một đêm: có dấu hiệu mạnh, hoặc từ hai loại dấu hiệu yếu khác nhau → CRITICAL (tạo một cảnh báo cho phòng / đêm, gắn mọi dấu hiệu). Một dấu hiệu yếu → chỉ cần giải trình.

"Có khách ở" = đặt phòng đang ở trên đêm đó hoặc đêm trước, hoặc vừa trả phòng trong `INTEGRITY_GRACE_MIN` (30) phút.

## Hệ thống khoá

Chưa chọn hãng khoá (xem `SMART_LOCK.md`), nên chưa có API đẩy tự động. Quản lý (`SEC.LOCK.IMPORT`) xuất lượt mở khoá từ phần mềm khoá ra CSV rồi nhập ở trang **Đối soát phòng thực tế** (cột: phòng, giờ dd/mm/yyyy hh:mm, loại thẻ khách / nhân viên / tổng, mã thẻ). Khi có hãng, adapter gọi `POST properties/:pid/lock-events` với `source: API`. Lượt mở khoá trùng (cùng phòng, giờ, loại, mã thẻ hoặc cùng mã sự kiện) chỉ ghi một lần. Lượt mở khoá không sửa, không xoá.

## Quét hằng đêm

Sau Night Audit (ngày vừa chốt) và nút **Quét lại** (`SEC.INTEGRITY`): thẻ chưa thu hồi, điện / nước, phòng sạch bị chuyển bẩn. Không báo trùng.

## Giải trình

Quản lý (`SEC.INTEGRITY`) ghi giải trình ≥ 10 ký tự (vd "kỹ thuật vào sửa điều hoà, phiếu WO-…"). **Người báo không tự giải trình** dấu hiệu của mình. Giải trình hết các dấu hiệu của một cảnh báo thì cảnh báo được đóng. Dấu hiệu không xoá; đã giải trình thì không sửa.
