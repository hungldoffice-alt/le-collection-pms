# 04. Kế toán và nghiệp vụ

## Kiểm trên CSDL thử sau khi chạy đủ luồng E2E (đặt phòng → nhận phòng → ghi dịch vụ → thu tiền → trả phòng → Kiểm toán đêm)

Chạy bộ kiểm tra toàn vẹn dùng cho diễn tập khôi phục (`deploy/backup/integrity-checks.sql`) và thêm tổng Nợ − Có:

| Kiểm tra | Kết quả |
|---|---|
| Migration dở dang | 0 |
| Bút toán lệch Nợ / Có | 0 |
| Tổng Nợ − tổng Có toàn sổ | 0 |
| Một phòng bán trùng đêm | 0 |
| Giao dịch ngân hàng trùng | 0 |
| Trigger khoá folio / thanh toán / chia lợi nhuận bị thiếu | 0 |
| Folio đã đóng còn số dư | 0 |
| Thanh toán bị đảo quá số gốc | 0 |

## Kiểm thử tích hợp liên quan (ĐẠT)

`accounting`, `ar`, `payables`, `cashier`, `folio`, `folio-routing`, `deposit-ledger`, `night-audit`, `einvoice`, `einvoice-vnpt`, `payments`, `webhook-signature`, `statements`, `payroll`, `sc-pool`, `revenue`, `rates`, `cancel-fees`, `gift-vouchers`, `inventory`, `assets`, `pos*`, `spa`, `fnb`, `minibar-inhouse`, `groups`, `overbooking`, `hardening-*`. Kết quả từng bộ ở 01-kiem-thu.md.

## Rà mã

- Tiền lưu BigInt (VND), không dùng số thực; tách giá gồm phí phục vụ + VAT dùng một hàm chung, phân bổ xuống dòng hoá đơn theo số dư lớn nhất nên tổng dòng khớp tổng hoá đơn tuyệt đối.
- Sổ cái không sửa / xoá được (trigger), điều chỉnh sau Kiểm toán đêm đi bằng bút toán ngày mới.

## Phát hiện

| Mức | Mã | Vấn đề | Đề xuất |
|---|---|---|---|
| Trung bình | K1 | Cách hạch toán sổ tiền cọc (đối tượng DEPOSIT trên TK 131, B01 tách dư Có sang 312) và chia lợi nhuận BCC (chỉ ghi nhớ, chưa hạch toán) **chưa được kế toán trưởng duyệt**. | Kế toán trưởng duyệt trước khi nhập số dư đầu kỳ thật. |
| Trung bình | K2 | Dữ liệu nền (`seed.ts`) tạo **thực đơn F&B MẪU** (20 món, giá mẫu) cho Le Bistro, Garden Restaurant, Pool Bar, Lodge BBQ và **4 kỹ thuật viên spa mẫu** (Linh, Hương, Trang, Minh). Làm mới CSDL rồi chạy lại seed thì các mục mẫu này quay lại. | Sau khi làm mới: thay thực đơn và kỹ thuật viên thật trước khi bán (xem 06-ke-hoach-lam-moi-csdl.md). |
| Thấp | K3 | `seed.ts` khai trùng món `APP01` hai lần (vô hại vì dùng upsert). | Dọn khi sửa seed lần tới. |
| Thông tin | K4 | Chưa có số dư đầu kỳ thật (công nợ, tiền mặt, ngân hàng, tồn kho, tài sản). | Nhập sau khi làm mới, trước khi mở ca đầu tiên. |
