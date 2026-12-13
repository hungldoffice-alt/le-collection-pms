# Chia lợi nhuận BCC, liên doanh, quản lý thuê (Phase 178)

Trang **Kế toán → Chia lợi nhuận BCC, liên doanh** (`/accounting/profit-share`). Quyền xem `FIN.PROFIT_SHARE` (kế toán, quản lý), lập / chốt / huỷ `FIN.PROFIT_SHARE.EDIT` (kế toán, nhạy cảm, có nhật ký).

## Hợp đồng

- Theo một cơ sở; loại BCC (hợp tác kinh doanh), JV (liên doanh), HMA (hợp đồng quản lý). Mã duy nhất.
- Mỗi cơ sở chỉ một hợp đồng hiệu lực tại một thời điểm (409 `PROFIT_SHARE_OVERLAP`): muốn đổi điều khoản thì ghi ngày kết thúc hợp đồng cũ rồi lập hợp đồng mới (phụ lục).
- Điều khoản: phí quản lý cơ bản (% doanh thu hoặc % GOP), phí khuyến khích (% GOP sau phí cơ bản, chỉ khi biên GOP đạt ngưỡng), quỹ thay thế FF&E (% doanh thu), có trừ chi phí phân bổ từ công ty không, có bù lỗ kỳ trước không.
- Các bên: ít nhất 2, tên không trùng, tỉ lệ cộng đúng 100%, gắn được pháp nhân trong danh mục.

## Thác chia mỗi tháng (số từ sổ cái của cơ sở)

1. **Doanh thu thuần** = Có 511 − Nợ 521.
2. **Chi phí hoạt động** = 632 + 641 + 642, không gồm khấu hao, bút toán kết chuyển / khoá sổ; chi phí phân bổ từ công ty chỉ tính khi hợp đồng chọn. Giao dịch nội bộ giữa pháp nhân giữ nguyên.
3. **GOP** = doanh thu thuần − chi phí hoạt động.
4. **Phí quản lý cơ bản** = % × doanh thu (hoặc % × GOP, không âm).
5. **Phí khuyến khích** = % × (GOP − phí cơ bản), chỉ khi GOP / doanh thu ≥ ngưỡng và phần này dương.
6. **Quỹ FF&E** = % × doanh thu.
7. **Lợi nhuận trước bù lỗ** = GOP − phí cơ bản − phí khuyến khích − FF&E.
8. **Bù lỗ**: hợp đồng có bù lỗ thì lỗ các kỳ trước (lấy từ bảng chia đã chốt gần nhất) trừ vào lãi kỳ này; kỳ lỗ thì cộng dồn mang sang. Không bù lỗ thì kỳ lỗ ghi thiếu hụt, không chia.
9. **Chia các bên** theo tỉ lệ, chia phần dư lớn nhất nên cộng lại đúng từng đồng.

Ví dụ (kiểm trong hardening-46): doanh thu 1.000.000.000 ₫, chi phí 600.000.000 ₫ → GOP 400.000.000 ₫; phí cơ bản 3% doanh thu 30.000.000 ₫; phí khuyến khích 10% × 370.000.000 ₫ = 37.000.000 ₫ (biên GOP 40% ≥ 20%); FF&E 3% 30.000.000 ₫; được chia 303.000.000 ₫ → 30% / 70% = 90.900.000 ₫ / 212.100.000 ₫.

## Chốt, huỷ

- Chỉ chốt khi: kỳ nằm trong hiệu lực hợp đồng; kỳ kế toán của cơ sở **đã khoá sổ** (`PROFIT_SHARE_REQUIRE_CLOSED`, mặc định bật); kỳ trước trong hợp đồng đã chốt; chưa có kỳ sau nào chốt. Mỗi kỳ một bảng đã chốt (UNIQUE). Số `CLN yymm-nnnn`.
- Bảng đã chốt lưu ảnh chụp điều khoản và từng dòng chia; trigger CSDL chặn sửa / xoá (`PROFIT_SHARE_LOCKED`).
- Huỷ: chỉ bảng chia của kỳ mới nhất, lý do ≥ 10 ký tự; rồi chốt lại.
- Sau kỳ chốt đầu tiên: điều khoản, loại, cơ sở, ngày bắt đầu và các bên bị khoá; ngày kết thúc không được trước kỳ đã chốt.

## Chưa làm

Bảng chia là chứng từ quản trị, **chưa tự ghi sổ cái**. Kế toán trưởng chốt cách hạch toán (ví dụ Nợ 421 / Có 3388 từng bên, hoặc theo hợp đồng BCC chia doanh thu) thì thêm bút toán tự động khi chốt.
