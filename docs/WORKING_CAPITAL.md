# Vốn lưu động và chu kỳ tiền mặt (Phase 156)

Trang **Kế toán → Vốn lưu động** (`/accounting/working-capital`). Kế toán và quản lý có quyền `FIN.WORKING_CAPITAL` xem các pháp nhân mà họ được xem **mọi** cơ sở; xem được hơn một pháp nhân thì có thêm dòng cả chuỗi. Chọn 6, 12 hoặc 24 tháng (API nhận 3–24).

## Cách tính (từ sổ cái, theo tháng)

| Chỉ số | Công thức |
|---|---|
| DSO, số ngày thu tiền | phải thu khách hàng 131 bình quân ÷ doanh thu có thuế trong tháng × số ngày của tháng |
| DIO, số ngày tồn kho | tồn kho 152 / 153 / 155 / 156 bình quân ÷ giá vốn, xuất dùng (Có 15x) × số ngày |
| DPO, số ngày trả tiền | phải trả người bán 331 bình quân ÷ mua vào (Có 331) × số ngày |
| CCC, chu kỳ tiền mặt | DSO + DIO − DPO |

- Bình quân = (số dư đầu tháng + cuối tháng) ÷ 2; số dư cộng dồn từ đầu sổ.
- Doanh thu có thuế = Có 511 thuần + Có 3331, để khớp với phải thu đã gồm VAT.
- Phát sinh bỏ chứng từ kết chuyển cuối kỳ, bù trừ VAT và cặp chứng từ đã đảo.
- Mẫu số bằng 0 thì chỉ số để trống. Tháng hiện tại đánh dấu "đang chạy".

## Điểm nghẽn

| Ngưỡng | Mặc định | Mức |
|---|---|---|
| DSO lớn hơn `WC_DSO_MAX_DAYS` | 30 ngày | cao |
| DIO lớn hơn `WC_DIO_MAX_DAYS` | 45 ngày | cao |
| CCC lớn hơn `WC_CCC_MAX_DAYS` | 45 ngày | cao |
| DPO nhỏ hơn `WC_DPO_MIN_DAYS` (trả nhà cung cấp sớm) | 15 ngày | cảnh báo |
| DSO, DIO, CCC tăng hơn `WC_JUMP_PCT` so với bình quân 3 tháng trước (và tăng ít nhất 3 ngày) | 25% | cảnh báo |

## Giới hạn

- Dòng cả chuỗi cộng số liệu các pháp nhân, chưa loại trừ công nợ nội bộ giữa các công ty trong chuỗi.
- DIO dùng toàn bộ phát sinh Có 15x (gồm xuất dùng nội bộ), không chỉ giá vốn hàng bán.
- Chỉ đọc sổ cái, không ghi bút toán.
