# Đặt phòng "Chờ xác nhận" (TENTATIVE)

Trước đây đặt phòng do nhân viên tạo luôn là **Đã xác nhận** (`CONFIRMED`). `TENTATIVE` chỉ dùng cho giữ phòng online 10 phút (`/book`) và giữ phòng chờ cọc 15 phút (hộp thư khách), cả hai dùng `hold_expires_at`.

## Quy tắc

| Việc | Quy tắc |
|---|---|
| Tạo | `POST /reservations` với `tentative: true`, `optionUntil` (ISO, tuỳ chọn), `tentativeReason` (tuỳ chọn, mặc định "Chờ khách xác nhận"). Khách vãng lai không chờ xác nhận được. |
| Hạn giữ mặc định | bây giờ + `TENTATIVE_OPTION_HOURS` (24), không muộn hơn 18:00 ngày đến (giờ VN); đến hôm nay sau 17:00 thì đến 23:59. Tối đa 23:59 ngày đến. |
| Tồn phòng | Giữ `room_nights` thật như đặt đã xác nhận: không bán trùng, OTA thấy hết phòng. Báo cáo sản lượng kênh (distribution) chỉ đếm CONFIRMED trở lên như cũ. |
| Xác nhận | `POST /reservations/:id/confirm` (quyền `FO.RES.EDIT`, hỏi lại `fo.res_confirm`). Kiểm lại hạn mức tín dụng đối tác trả sau. Ghi `confirmed_at/by`, nhật ký `reservation.confirm`. |
| Nhận tiền | Mọi khoản thu dương trên folio (cọc tay, VietQR) tự xác nhận (`folio.payTx` → `confirmTentativeOnPaymentTx`). |
| Đổi hạn | `POST /reservations/:id/option` `{ optionUntil, reason? }`, nhật ký `reservation.option_change`. |
| Quá hạn | **Chỉ cảnh báo** (HungLD chọn 13/12/2026): báo đỏ trên trang đặt phòng và danh sách Chờ xác nhận. `TENTATIVE_AUTO_RELEASE=true` thì bộ quét (`TENTATIVE_SWEEP_MS`) huỷ, trả phòng (đã có tiền thì xác nhận). |
| Nhận phòng | Bị chặn (409 `RES_TENTATIVE`) cho đến khi xác nhận. |
| Huỷ | Dùng nút Huỷ đặt phòng như cũ. |
| Night Audit | Cảnh báo `TENTATIVE_ARRIVAL` (không chặn): chờ xác nhận đến hôm nay / ngày mai hoặc đã quá hạn giữ. Không đánh no-show, không tự huỷ. |

Giữ phòng online / chờ cọc 15 phút (`hold_expires_at` khác null) không đổi gì; nút Xác nhận và Đổi hạn không áp cho loại này.

Đặt phòng từ OTA, hợp đồng đại lý, sự kiện, bán vượt vẫn tạo `CONFIRMED`. Trên màn hình Đặt phòng mới, nguồn loại OTA / Đại lý mặc định Đã xác nhận, nguồn khác mặc định Chờ xác nhận; lễ tân đổi được.
