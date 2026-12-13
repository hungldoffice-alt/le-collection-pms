# Xưởng giặt ba luồng (Phase 154)

Trang **Xưởng giặt** (`/laundry`), bốn tab: Đồ khách, Khách sỉ, Đồ vải nội bộ, Khiếu nại. Quyền: `HK.VALET` (lễ tân, buồng phòng, quản lý; chức danh giám sát buồng phòng, concierge) nhận và giao đồ khách; `IV.LAUNDRY` (kho, buồng phòng, quản lý) vận hành xưởng và khách sỉ; `IV.LAUNDRY.CLAIM` (quản lý, kế toán) quyết khiếu nại.

Mỗi phiếu giặt thuộc đúng một luồng và một mẻ giặt chỉ chạy một luồng (`LAUNDRY_STREAM_MIXED`), để đồ khách không lẫn với đồ khách sỉ hay đồ vải.

## 1. Đồ giặt của khách (từng món)

- Chỉ nhận cho khách đang ở (`VALET_NOT_IN_HOUSE`). Mỗi món có mã thẻ `<số phiếu>-NN`, dịch vụ (giặt nước, giặt khô, là), tình trạng lúc nhận, đơn giá.
- Món có vết bẩn, hỏng, phai, thiếu chi tiết **phải có ảnh trước khi giặt** (`VALET_PHOTO_REQUIRED`). Ảnh vào kho tệp nhóm `LAUNDRY` (riêng tư, niêm phong). Đã vào giặt thì không thay ảnh (`LAUNDRY_LOCKED`).
- Hạn trả: nhận trước `LAUNDRY_VALET_CUTOFF` (10:00) trả trong ngày lúc `LAUNDRY_VALET_DUE_TIME` (18:00), sau đó trả hôm sau; giặt nhanh trả sau `LAUNDRY_VALET_EXPRESS_HOURS` (4 giờ), phụ thu `LAUNDRY_EXPRESS_SURCHARGE_BP` (50%). Trang hiện đồng hồ đếm ngược; quá hạn thì báo xưởng và cơ sở của khách (quét mỗi `LAUNDRY_SLA_SCAN_MS`).
- Giao cho khách: từng món ghi lên folio của khách (bộ phận Giặt là, theo định tuyến folio), mã nguồn `LDRY:<món>`. Khách không còn folio mở thì không giao được (`VALET_NO_FOLIO`).

## 2. Khách sỉ bên ngoài

- Danh mục khách sỉ theo xưởng: mã, tên, mã số thuế, hạn khiếu nại (1–90 ngày, mặc định `LAUNDRY_CLAIM_DAYS` = 7).
- Phiếu ghi số lượng nhận từng dòng. Khi giao: ghi số giao, số hỏng từng dòng, tên người nhận và **ký trên màn hình** (`B2B_SIGNOFF_REQUIRED`). Biên bản giao (số dòng, chữ ký) được băm SHA-256 lưu trên phiếu.
- Dòng thiếu hoặc hỏng tự mở khiếu nại (nguồn AUTO). Khách mở khiếu nại tay trong hạn (`LAUNDRY_CLAIM_LATE`).
- Bảng kê tháng theo khách sỉ (số giao × đơn giá, trừ bồi thường đã chấp nhận) có ở API `GET properties/:id/laundry/clients/:clientId/statement?month=YYYY-MM`.

## 3. Đồ vải nội bộ chuỗi

Phiếu giao nhận đồ vải giữa các cơ sở (Phase 130) tự sinh phiếu giặt luồng này khi xưởng xác nhận nhận chuyến, và đóng phiếu khi cơ sở nhận về (số sạch, số hỏng theo từng loại). Huỷ làm trên phiếu giao nhận đồ vải.

## Khiếu nại

Mở → quản lý chấp nhận (ghi số tiền) hoặc từ chối, có lý do → kế toán ghi đã bồi thường (số chứng từ). Trigger CSDL: không xoá, đã từ chối / đã bồi thường thì khoá, chấp nhận chỉ chuyển sang đã bồi thường.

## Khoá dữ liệu

Trigger `laundry_orders_guard`, `laundry_order_items_guard`, `laundry_claims_guard`: không xoá; phiếu đã giao / huỷ thì khoá; không sửa số phiếu, luồng, xưởng, giờ nhận, mã thẻ, mô tả, tình trạng lúc nhận. Huỷ phiếu cần lý do (sau khi đã vào giặt chỉ quản lý huỷ).
