# Dự phòng thuế GTGT, TNDN và giữ tiền nộp thuế (Phase 152)

Trang **Kế toán → Dự phòng thuế GTGT, TNDN** (`/accounting/tax-provision`), quyền `TAX.PROVISION` (kế toán, quản lý). Xem theo **pháp nhân** (công ty mặc định hoặc pháp nhân riêng của cơ sở, Phase 56); tài khoản phải là kế toán / quản lý ở **mọi** cơ sở của pháp nhân đó. Kỳ khai (tháng / quý) và năm tài chính lấy từ hồ sơ thuế ở Lịch thuế (Phase 129).

## GTGT phải nộp từng kỳ

- Lấy từ sổ cái từng tháng, bỏ bút toán khấu trừ (`VAT_OFFSET`), kết chuyển và các cặp đã đảo:
  - Đầu ra = Có 3331x − Nợ 3331x (không tính bút toán Nợ 3331 có dòng tiền 111/112, đó là nộp thuế).
  - Đầu vào được khấu trừ = Nợ 133x − Có 133x (đã trừ phần không được khấu trừ do trả tiền mặt từ ngưỡng, Phase 96).
- Mỗi kỳ: phải nộp = đầu ra − đầu vào − số còn được khấu trừ chuyển từ kỳ trước; âm thì chuyển sang kỳ sau. Tính từ đầu năm tài chính trước để có số chuyển kỳ đúng.
- Đã nộp = bút toán Nợ 3331 / 3334 có dòng 111/112; mỗi lần nộp gán vào kỳ có hạn nộp gần nhất không trước ngày nộp. Còn phải nộp = phải nộp − đã nộp.

## TNDN tạm tính luỹ kế

- Lợi nhuận kế toán luỹ kế từng quý = doanh thu, chi phí đầu 5–8 (không gồm 821), bỏ kết chuyển và cặp đã đảo.
- Cộng chi phí không được trừ: hoá đơn mua từ ngưỡng trả tiền mặt (`NON_DEDUCTIBLE_TAX_ADJUSTMENT`, Phase 96, theo ngày trả), bảng kê thu mua đánh dấu không được trừ.
- ± **Khoản điều chỉnh** của kế toán (cộng lại / được trừ thêm): số tiền, lý do ≥ 10 ký tự, số chứng từ tham chiếu; tính vào quý tạo. Không sửa, không xoá; chỉ **huỷ có lý do** (hỏi xác nhận lại, nhật ký nhạy cảm, trigger `tax_provision_adjustments_guard`).
- Thuế suất: khai ở hồ sơ thuế (Lịch thuế → Thuế suất TNDN) hoặc tự tính theo doanh thu năm trước (511 + 515 + 711) theo Luật 67/2025/QH15: đến 3 tỷ 15%, đến 50 tỷ 17%, còn lại 20%. Trang ghi rõ nguồn thuế suất.
- Số tạm nộp từng quý = thuế luỹ kế đến quý − số đã tính các quý trước (không âm). Kiểm 4 quý tạm nộp ≥ 80% số thuế cả năm ước tính, thiếu thì cảnh báo.

## Giữ tiền trong dòng tiền 13 tuần

- Dự báo dòng tiền 13 tuần (Phase 63) thay khoản thuế theo số dư 3331 / 3334 bằng **số còn phải nộp từng kỳ GTGT và quý TNDN chưa hoàn tất** ở Lịch thuế, đặt đúng tuần hạn nộp (đã dời ngày nghỉ). Kỳ quá hạn dồn về hôm nay; kỳ đang chạy ghi "tạm tính đến hôm nay". Số của pháp nhân chia cho từng cơ sở theo tỉ trọng phát sinh. Thuế nhà thầu (3338) giữ cách tính cũ.

## Nhắc ngân quỹ T−10

- Mỗi `TAX_FUNDING_CHECK_INTERVAL_MS` (6 giờ, một tiến trình nhờ khoá Redis; quản lý có thể bấm quét ngay): nghĩa vụ GTGT / TNDN tạm nộp còn mở, đến hạn trong `TAX_FUNDING_ALERT_DAYS` (10) ngày và còn phải nộp → tạo một cảnh báo cho nghĩa vụ đó (không lặp).
- So tiền mặt + tiền gửi (111 + 112) của pháp nhân với tổng thuế đến hạn đến ngày đó: thiếu thì mức **cao** và ghi số thiếu.
- Gửi realtime `tax.funding` tới các cơ sở của pháp nhân và webhook `TREASURY_WEBHOOK_URL` (không có thì `ALERT_WEBHOOK_URL`). Kế toán bấm "Đã xem" để ghi người / giờ xác nhận.

## Biến môi trường

`TAX_FUNDING_ALERT_DAYS` (10, 1–60), `TAX_FUNDING_CHECK_INTERVAL_MS` (21600000, 0 = tắt), `TREASURY_WEBHOOK_URL`. Ngày nghỉ dời hạn dùng `STATUTORY_HOLIDAYS` (Phase 129).
