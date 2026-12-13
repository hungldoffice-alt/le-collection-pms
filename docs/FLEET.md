# Đội xe: công tơ mét và nhiên liệu (Phase 114)

## Công tơ mét

Xe có bật **Theo dõi công tơ** (mặc định bật; tắt cho xe thuê ngoài) phải ghi công tơ đầu và cuối mỗi chuyến:

- Việc đưa đón: khi bấm **Hoàn tất**, nhập công tơ đầu, cuối (ô điền sẵn số cuối của chuyến trước).
- Chuyến khác (chở hàng ra cảng, đi chợ, việc nội bộ): ghi ở **Đưa đón → Đội xe, công tơ, nhiên liệu** (quyền `FLEET.TRIP`).

| Kiểm | Kết quả |
|---|---|
| Thiếu công tơ | 409 `ODOMETER_REQUIRED` |
| Cuối không lớn hơn đầu | 409 `ODOMETER_ORDER` |
| Đầu chuyến nhỏ hơn cuối chuyến trước | 409 `ODOMETER_BACKWARDS` |
| Một chuyến quá `FLEET_MAX_TRIP_KM` (400 km) | 409 `TRIP_TOO_LONG` (gõ nhầm) |
| Hở giữa cuối chuyến trước và đầu chuyến này quá `FLEET_ODOMETER_GAP_KM` (5 km) | ghi, đánh dấu "chạy ngoài sổ" |
| Lệch km chuẩn của tuyến quá `FLEET_ROUTE_TOLERANCE_PCT` (15%) | ghi, đánh dấu |

Tuyến chuẩn (mã, km chuẩn) khai ở trang Đội xe. Việc đưa đón tự lấy tuyến có mã trùng điểm đón / tiễn (`AIRPORT`, `PIER`), hoặc tuyến chọn khi hoàn tất.

## Nhiên liệu

Ghi mỗi lần đổ (quyền `FLEET.FUEL`): công tơ, số lít, tiền, có đổ đầy bình không. Tiêu hao lít / 100 km tính giữa hai lần đổ đầy (cộng cả các lần đổ thêm ở giữa). Định mức của xe (`fuel_baseline_l100`) khai trên xe. Vượt định mức quá `FLEET_FUEL_VARIANCE_PCT` (12%) thì lần đổ bị gắn cờ, báo realtime và gửi webhook `fleet.fuel_variance` (`FLEET_WEBHOOK_URL`).

## Không sửa, chỉ huỷ

Chuyến và lần đổ nhiên liệu không sửa / xoá được (trigger CSDL). Ghi sai thì **Huỷ** kèm lý do ít nhất 10 ký tự, rồi ghi lại. Báo cáo theo xe (`GET properties/:id/fleet/report`): km, số chuyến, chuyến đánh dấu, lít / 100 km so định mức.

## Không làm

Không đọc GPS, thẻ nhiên liệu hay công tơ tự động; số liệu nhập tay.
