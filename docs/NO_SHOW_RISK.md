# Rủi ro không đến, trần bán vượt, thứ tự chuyển khách (Phase 118)

## Điểm rủi ro (không học máy, cùng dữ liệu ra cùng điểm)

| Yếu tố | Điểm |
|---|---|
| Bảo đảm: trả đủ / cọc / công nợ đại lý / chưa có | 0 / 5 / 10 / 35 |
| Kênh: vãng lai / trực tiếp, đại lý / web, khác / OTA | 0 / 5 / 15 / 20 |
| Đặt trước: ≤ 2 / 3–14 / 15–60 / > 60 ngày | 0 / 5 / 10 / 15 |
| Mỗi lần không đến trước đây (không tính lần miễn do bất khả kháng) | +20, tối đa 40 |
| Khách đã xác nhận lại | −30 |

Bậc: từ `NOSHOW_MEDIUM_SCORE` (25) là Vừa, từ `NOSHOW_HIGH_SCORE` (50) là Cao. Trang **Khách có thể không đến** và ô rủi ro trên trang đặt phòng hiện điểm và lý do.

## Xác nhận lại trước 48 giờ

Mỗi giờ (`NOSHOW_SCAN_MS`), khách bậc Cao đến trong `NOSHOW_RECONFIRM_DAYS` (2) ngày được đưa vào danh sách cần xác nhận lại, báo realtime, và gửi mẫu tin **Xin xác nhận lại** nếu quản lý đã bật mẫu (mặc định tắt). Lễ tân ghi **Đã xác nhận**, **Khách huỷ** hoặc **Không liên lạc được** (ghi chú cách đã liên lạc), quyền `FO.RES.RECONFIRM`. Kết quả không sửa được; đổi ngày đến là một lượt mới.

## Trần bán vượt

Số khách dự kiến không đến theo hạng / đêm = tổng xác suất theo bậc (`NOSHOW_PROB_LOW_PCT` / `MEDIUM` / `HIGH`: 2 / 10 / 30%), làm tròn xuống. Giới hạn hiệu lực = min(giới hạn quản lý đặt, dự báo).

- Đặt giới hạn > 0 cần kế hoạch chuyển khách (409 `WALK_PLAN_REQUIRED`) và không vượt dự báo đêm nào (409 `OVERBOOK_ABOVE_NOSHOW_FORECAST`).
- `OVERBOOK_NOSHOW_CAP=off` trở lại cách cũ (chỉ giới hạn tay).

## Kế hoạch chuyển khách theo cụm

Mỗi cơ sở có `cluster` (vd cùng đảo). Quản lý (`RM.WALK.PLAN`) xếp thứ tự cơ sở chị em cùng cụm ở trang **Bán vượt**; khác cụm → 409 `WALK_CLUSTER_MISMATCH`. Khi chuyển khách, hộp chọn hiện phòng trống từng cơ sở theo thứ tự: chuyển ra ngoài kế hoạch → 409 `WALK_NOT_IN_PLAN`; bỏ qua cơ sở xếp trên còn phòng phải ghi lý do ≥ 10 ký tự (409 `WALK_PRIORITY_SKIPPED`). Chuyển ra khách sạn ngoài chuỗi vẫn được (khi các cơ sở trong kế hoạch đều hết phòng, hoặc có lý do).
