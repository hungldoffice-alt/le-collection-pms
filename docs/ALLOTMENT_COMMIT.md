# Quỹ phòng theo hợp đồng: allotment, mua đứt, cam kết

Màn hình: Kinh doanh > Đại lý, hợp đồng > tab "Phòng giữ cho đối tác" (toàn cơ sở) và "Quỹ phòng" trên từng hợp đồng.

## Ba loại

| Loại | Mã | Qua hạn nhả phòng (cut-off) | Đối tác trả gì |
|---|---|---|---|
| Giữ mềm (allotment) | `SOFT` | phần chưa bán tự nhả | không trả |
| Cam kết sản lượng (commit) | `COMMIT` | phần chưa bán tự nhả | số phòng-đêm dưới mức bảo đảm |
| Mua đứt (hard block) | `HARD` | không nhả | mọi phòng-đêm không dùng |

- COMMIT: bảo đảm = làm tròn lên (quỹ × `commitBp`), tính theo tháng (`MONTH`) hoặc cả hợp đồng (`CONTRACT`). Tiền = số thiếu × giá hợp đồng bình quân theo quỹ × `penaltyBp`.
- HARD: từng đêm × giá hợp đồng của đêm đó (có giá mùa) × `penaltyBp`.
- Phần đã nhả theo cut-off của hợp đồng cam kết vẫn nằm trong quỹ dùng để tính mức bảo đảm.

## Đặt và bớt quỹ phòng

- Chọn được các thứ trong tuần. Không sửa được đêm đã qua. Không giữ quá số phòng còn trống của hạng phòng.
- HARD, COMMIT: bớt phòng, rút ngắn hoặc ngừng hợp đồng chỉ quản lý làm được, bắt buộc có lý do.
- Ngừng hợp đồng: các đêm từ ngày ngừng không tính tiền; các đêm trước đó vẫn chốt được. Hợp đồng hết hạn tự tắt cũng vẫn chốt được.

## Bán thẳng lấn phòng đang giữ

Tạo đặt phòng làm số phòng trống nhỏ hơn số đang giữ cho đối tác và đoàn thì bị chặn (giới hạn `HELD`). Người có quyền `FO.RES.RESTRICTION` duyệt được kèm lý do.

## Chốt kỳ sang công nợ

- Quyền `AR.ALLOTMENT` (kế toán, quản lý). Chốt được khi mọi đêm của kỳ đã qua.
- Quyết toán theo hợp đồng cuối kỳ, có VAT và hoá đơn (anh HungLD chốt 26/12/2026).
- Ghi một folio riêng: bộ phận `ROOM_UNUSED` (TK 5113, giá hợp đồng đã gồm VAT, không tách phí phục vụ), thanh toán bằng công nợ đối tác, sinh hoá đơn công nợ.
- Thuế suất theo ngày cuối kỳ (`taxDate`), không theo ngày bấm chốt: kỳ tháng 12/2026 chốt đầu tháng 01/2027 vẫn 8%.
- Folio đóng có `closedAt` nên vào danh sách chờ của màn Hoá đơn điện tử, người mua là đối tác theo MST; không bấm thì hệ thống tự xuất sau `EINVOICE_AUTO_DELAY_MIN` phút.
- Đối tác phải có MST và địa chỉ. Đối tác nước ngoài (`isForeign`): không bắt buộc, không tự xuất, kế toán lập hoá đơn riêng.
- Biên bản không sửa, không xoá. Huỷ (lý do từ 10 ký tự) đảo cả phí và công nợ vào ngày kinh doanh hiện tại, sau đó chốt lại được.
- Đã xuất hoá đơn điện tử: lập hoá đơn điều chỉnh giảm về 0 trước, rồi mới huỷ chốt được.
- Có biên bản còn hiệu lực thì khoá điều khoản của hợp đồng.

| Mã lỗi | Khi nào |
|---|---|
| `ALLOTMENT_PERIOD_OPEN` | kỳ chưa hết |
| `ALLOTMENT_SETTLED` | kỳ đã chốt |
| `ALLOTMENT_AMOUNT_CHANGED` | số tiền tính lại khác số người dùng đang xem |
| `ALLOTMENT_BUYER_INFO` | đối tác chưa có MST hoặc địa chỉ |
| `ALLOTMENT_INVOICED` | huỷ chốt khi đã lập hoá đơn điện tử |
| `ALLOTMENT_TERMS_LOCKED` | đổi điều khoản khi đã có biên bản chốt |

## Giới hạn hiện tại

- Chặn lấn phòng áp dụng khi TẠO đặt phòng; đổi phòng và đổi ngày chưa kiểm.
- Khách đối tác huỷ hoặc không đến tính là không dùng: kiểm tra để không thu trùng với phí không đến.
- Khách được chuyển sang hạng khác thì tính vào hạng thực ở.
- Đối tác bị khoá tín dụng hoặc vượt hạn mức thì chưa chốt được cho tới khi xử lý xong.
