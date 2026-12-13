# Sổ đồ thất lạc có chuỗi giao nhận (Phase 149)

Trang **Dịch vụ, thất lạc → tab Đồ thất lạc** (`/guest-services?tab=lost`). Lễ tân, buồng phòng, quản lý có quyền `HK.LOSTFOUND` ghi sổ và xem; đồ giá trị cao cần thêm `HK.LOSTFOUND.SAFE` (mặc định vai trò lễ tân và quản lý, chức danh trưởng lễ tân / giám sát lễ tân; chức danh GSA và vai trò buồng phòng không có).

## Ghi sổ

- Mỗi món có số sổ, nơi nhặt, số phòng (nếu có), mô tả, nhóm đồ, ước giá, người nhặt (tài khoản đang đăng nhập), nơi cất, giờ tìm thấy (không quá hiện tại).
- Có số phòng thì hệ thống tự tìm đặt phòng liên quan: khách đang ở phòng đó, nếu không có thì đặt phòng trả phòng gần nhất trước giờ nhặt. Sổ hiện mã đặt phòng, tên khách, ngày ở để lễ tân liên hệ.
- **Đồ giá trị cao**: tiền mặt / ngoại tệ, trang sức / đồng hồ, điện tử, giấy tờ tuỳ thân / thẻ ngân hàng, hoặc ước giá từ `LOST_HIGH_VALUE_VND` (mặc định 2.000.000 ₫). Đã là giá trị cao thì không hạ xuống đồ thường.
- Tìm nhanh toàn chuỗi theo mô tả, số sổ, tên khách, số phòng (các cơ sở tài khoản được xem).

## Chuỗi giao nhận

Mọi bước ghi một dòng sự kiện chỉ thêm (`lost_item_events`, trigger `APPEND_ONLY`): tìm thấy, thêm ảnh, chuyển nơi cất, niêm phong, mở niêm phong, khách hỏi / nhận là của mình, ghi chú, trả, gửi, thanh lý.

- Ảnh theo bước (lúc tìm thấy, túi niêm phong, biên bản trả, biên nhận chuyển phát, biên bản thanh lý / giao nộp) lưu vào kho tệp nhóm `LOST_FOUND` (riêng tư, không hiện ở thư viện ảnh), mã SHA-256 ghi vào sự kiện.
- Trigger `lost_items_guard`: không xoá; món đã trả / gửi / thanh lý không sửa được; không sửa số sổ, cơ sở, giờ tìm thấy, mô tả, người nhặt.

## Đồ giá trị cao

1. Chụp ảnh lúc tìm thấy (bắt buộc trước khi niêm phong, `LOST_PHOTO_REQUIRED`).
2. Niêm phong cất két: số niêm phong (3–30 ký tự) + vị trí két. Chưa niêm phong sau `LOST_SEAL_HOURS` (12 giờ) thì sổ hiện cảnh báo.
3. Mở niêm phong phải có lý do, hỏi xác nhận lại, nhật ký nhạy cảm.

## Trả khách, gửi đi, thanh lý

| Cách đóng | Đồ thường | Đồ giá trị cao thêm |
|---|---|---|
| Trả khách | tên người nhận | loại giấy tờ + **4 ký tự cuối** số giấy tờ đã đối chiếu (không lưu cả số), ảnh biên bản có chữ ký |
| Gửi chuyển phát | hãng + mã vận đơn (6–40 ký tự) | ảnh biên nhận chuyển phát |
| Thanh lý (chỉ quản lý) | giữ đủ `LOST_HOLD_DAYS` (90 ngày), từ thiện / huỷ / giao nộp | chỉ **giao nộp công an / UBND cấp xã**, số biên bản + ảnh biên bản |

Thiếu điều kiện thì API trả `LOST_RELEASE_INCOMPLETE` / `LOST_DISPOSAL_INVALID`; CSDL có CHECK cùng điều kiện nên không ghi tắt được. Lệnh đóng cũ `POST lost-items/:id/close` vẫn nhận nhưng đi qua cùng kiểm tra.

## Biến môi trường

`LOST_HIGH_VALUE_VND` (2000000), `LOST_HOLD_DAYS` (90, 7–365), `LOST_SEAL_HOURS` (12).
