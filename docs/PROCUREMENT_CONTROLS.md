# Kiểm soát mua hàng (Phase 113, 115)

## Ngân sách theo bộ phận (Phase 113)

Kế toán hoặc quản lý (quyền `FIN.BUDGET`) đặt ngân sách mua hàng ở **Kho, mua hàng → Ngân sách**: chọn cơ sở, bộ phận, tháng hoặc quý, số tiền. Mỗi (cơ sở, bộ phận, kỳ) có một dòng; sửa là ghi đè, có nhật ký trước / sau.

Bộ phận dùng mã USALI có sẵn trong PMS cộng hai xưởng:

| Đặc tả | PMS |
|---|---|
| HOUSEKEEPING | `ROOMS` (Phòng, buồng phòng) |
| FNB | `FB` |
| SPA | `SPA` |
| ENGINEERING | `POM` (Bảo trì) |
| LAUNDRY | `LAUNDRY` (Xưởng giặt) |
| WATER_PLANT | `WATER` (Xưởng nước) |

Các bộ phận khác (`MINIBAR`, `EWW`, `AG`, `SM`) cũng đặt được ngân sách.

**Còn lại = ngân sách − đã ghi sổ − đã cam kết**, tất cả theo giá chưa VAT:

- Đã ghi sổ: phiếu nhập mua đã ghi trong kỳ, cộng hoá đơn mua không qua kho, không gắn đơn mua.
- Đã cam kết: phần chưa nhận của đơn mua còn mở, cộng yêu cầu mua đã duyệt chưa lên đơn. Cam kết lập ở kỳ trước mà chưa nhận hàng vẫn tính vào kỳ này (khi nhận hàng sẽ ghi sổ vào kỳ nhận).
- Bộ phận của đơn mua là bộ phận của yêu cầu gốc; đơn không qua yêu cầu thì theo bộ phận của kho nhận.

Có cả ngân sách tháng và quý thì kiểm cả hai, vượt kỳ nào cũng là vượt. Bộ phận chưa có ngân sách cho kỳ đó thì không kiểm (như trước).

### Khi nào bị giữ lại

| Bước | Kiểm | Vượt thì |
|---|---|---|
| Lập yêu cầu mua | giá ước tính (giá dự kiến của dòng, không có thì giá nhập gần nhất) | yêu cầu sang **Vượt ngân sách, chờ duyệt vượt** (`BUDGET_OVERRIDE_REQUIRED`) |
| Duyệt yêu cầu | kiểm lại (số liệu có thể đã đổi) | như trên |
| Lập đơn mua từ yêu cầu | chỉ phần đơn cao hơn giá ước tính của yêu cầu | 409, cần quyền duyệt vượt và lý do |
| Lập đơn mua không qua yêu cầu | toàn bộ đơn | 409, cần quyền duyệt vượt và lý do |

Ban giám đốc (quyền `FIN.BUDGET.OVERRIDE`, mặc định quản lý) bấm **Duyệt vượt ngân sách** trên yêu cầu, ghi lý do ít nhất 10 ký tự. Không tự duyệt yêu cầu mình lập. Sau khi duyệt vượt, yêu cầu về "Đã duyệt". Mỗi lần kiểm lưu ảnh chụp số liệu (`budget_check`) trên yêu cầu.

## Quy tắc 3 báo giá (Phase 115)

Người có quyền `PC.QUOTE` (kế toán, quản lý) ghi báo giá của từng nhà cung cấp trên yêu cầu mua. Báo giá không sửa được, chỉ rút (có lý do); mỗi nhà cung cấp một báo giá còn hiệu lực.

Đơn mua có giá trị trước VAT từ `RFQ_THRESHOLD_VND` (mặc định 20.000.000 ₫):

| Mã lỗi | Nghĩa |
|---|---|
| `RFQ_REQUIRED` | chưa đủ `RFQ_MIN_QUOTES` (3) báo giá và không có ngoại lệ một nguồn |
| `RFQ_SUPPLIER_NOT_QUOTED` | nhà cung cấp trên đơn không có báo giá |
| `RFQ_ORDER_ABOVE_QUOTE` | đơn cao hơn báo giá của chính nhà cung cấp đó |
| `RFQ_JUSTIFICATION_REQUIRED` | không chọn báo giá thấp nhất mà không ghi lý do |

Chống chia nhỏ: đơn dưới ngưỡng nhưng cộng các đơn cùng nhà cung cấp, cùng cơ sở trong `RFQ_SPLIT_WINDOW_DAYS` (7) ngày mà vượt ngưỡng thì cũng phải đủ báo giá.

### Ngoại lệ một nguồn

Khi chỉ có một nhà cung cấp (hàng độc quyền, bảo hành hãng, khẩn cấp), người có `PC.SOLE_SOURCE` đề nghị ngoại lệ: nhà cung cấp, trần tiền, lý do ít nhất 20 ký tự. Chỉ quản trị hệ thống (`PC.SOLE_SOURCE.APPROVE`, đặc tả gọi là SUPER_ADMIN) duyệt hoặc từ chối, không tự duyệt. Mỗi ngoại lệ dùng cho một đơn, đơn vượt trần bị từ chối (`SOLE_SOURCE_LIMIT`). Huỷ đơn thì ngoại lệ trở lại "Đã duyệt" để dùng cho đơn khác.

## Điểm nhà cung cấp (Phase 115)

Mỗi lần nhận hàng theo đơn mua ghi một dòng kiểm (`po_receipt_checks`, không sửa / xoá): giao đúng hay trễ ngày hẹn, số lượng trả lại hàng lỗi và ghi chú. Trên hộp nhận hàng, mở **Trả lại hàng lỗi** ở từng dòng.

Điểm 0–100 trong `VENDOR_SCORE_WINDOW_DAYS` (180) ngày gần nhất, cần ít nhất `VENDOR_SCORE_MIN_RECEIPTS` (3) lần nhận:

| Thành phần | Cách tính | Trọng số mặc định |
|---|---|---|
| Đúng hẹn | lần giao đúng / trước ngày hẹn trên số lần giao có hẹn | 40 |
| Chất lượng | lần nhận không trả lại hàng lỗi trên số lần nhận | 35 |
| Ổn định giá | hoá đơn mua khớp đơn mua (đối chiếu 3 chiều `MATCHED`) trên số hoá đơn có đơn mua | 25 |

Đổi trọng số bằng `VENDOR_SCORE_WEIGHTS=đúng hẹn:chất lượng:giá`. Điểm dưới `VENDOR_SCORE_MIN` (70) hiện "Cần xem lại" ở **Kho, mua hàng → Nhà cung cấp**. PMS không tự ngừng nhà cung cấp.
