# Pin và kết nối khoá cửa thông minh (Phase 151)

Trang **Bảo trì → Khoá cửa thông minh** (`/maintenance/locks`). Buồng phòng / kỹ thuật, quản lý, lễ tân xem; khai khoá, nhập tín hiệu, xử lý xong lỗi cần `HK.LOCK` (vai trò buồng phòng, quản lý; chức danh Kỹ thuật).

## Khai khoá

Mỗi phòng một khoá (mã thiết bị của hãng, duy nhất trong cơ sở, `LOCK_DEVICE_TAKEN` nếu trùng), hãng khoá ghi chú tuỳ chọn. Tắt khoá khi tháo.

## Tín hiệu

- **Webhook của hãng**: `POST /api/integrations/lock-telemetry`, header `X-Lock-Token` = `LOCK_TELEMETRY_TOKEN` (ít nhất 24 ký tự; chưa đặt thì từ chối), thân `{ propertyId, readings: [{ deviceId | roomNumber, batteryPct?, at? }] }`.
- **Nhập tay** từng khoá, hoặc **tải CSV** `mã thiết bị hoặc số phòng, % pin, giờ` (dòng tiêu đề bỏ qua).
- Hệ thống chưa nối hãng khoá nào (Phase 31 chưa chọn hãng) nên không chủ động hỏi khoá.

## Quét lỗi

Mỗi `LOCK_SCAN_INTERVAL_MS` (5 phút, một tiến trình nhờ khoá Redis) và ngay sau khi có tín hiệu:

| Tình trạng | Điều kiện | Phiếu kỹ thuật |
|---|---|---|
| Pin yếu | pin < `LOCK_LOW_BATTERY_PCT` (20%) | ưu tiên cao |
| Mất kết nối | không có tín hiệu quá `LOCK_OFFLINE_MINUTES` (30 phút) | thường; **ưu tiên cao** khi khách đến phòng đó trong `LOCK_ARRIVAL_WINDOW_HOURS` (4 giờ) |

- Giờ khách đến = giờ đến dự kiến trên đặt phòng, nếu không có thì `LOCK_CHECKIN_TIME` (14:00) ngày đến.
- Một lỗi mở mỗi khoá và loại; lỗi đang mở mà khách sắp đến thì nâng ưu tiên cho cả phiếu. Phiếu ưu tiên cao lên đầu danh sách bảo trì, phát realtime `lock.fault` và đọc ra loa nếu cơ sở bật loa.
- Trigger `room_lock_faults_guard`: không xoá, lỗi đã xử lý không sửa, không hạ ưu tiên.

## Xếp phòng

Phòng có lỗi **mất kết nối** chưa xử lý không được hệ thống tự xếp: đặt phòng web, danh sách chờ, sao chép đặt phòng, mời nâng hạng. Lễ tân vẫn xếp tay được (ví dụ mở bằng chìa cơ). Pin yếu không chặn xếp phòng.

**Xử lý xong lỗi**: cần `HK.LOCK`, ghi chú ≥ 5 ký tự, và khoá phải có tín hiệu lại / pin đủ (`LOCK_STILL_FAULTY`). Lỗi đã xử lý thì `LOCK_FAULT_CLEARED`.

## Biến môi trường

`LOCK_TELEMETRY_TOKEN` (trống = tắt webhook), `LOCK_LOW_BATTERY_PCT` (20), `LOCK_OFFLINE_MINUTES` (30), `LOCK_ARRIVAL_WINDOW_HOURS` (4), `LOCK_CHECKIN_TIME` (14:00), `LOCK_SCAN_INTERVAL_MS` (300000, 0 = tắt).
