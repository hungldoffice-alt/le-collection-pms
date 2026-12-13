# Hợp đồng điện tử ký số (Phase 155)

Trang **Kinh doanh → Hợp đồng điện tử** (`/sales/econtracts`). Kinh doanh và quản lý có quyền `SM.ECONTRACT` lập và theo dõi; bước **ký nội bộ** và **huỷ** cần vai trò quản lý và quyền `SM.ECONTRACT.SIGN` (nhạy cảm, có nhật ký). Kế toán xem được.

Căn cứ: Nghị định 23/2025/NĐ-CP về chữ ký điện tử và dịch vụ tin cậy (hiệu lực 10/04/2025). Chữ ký số do nhà cung cấp dịch vụ chứng thực (VNPT-CA, Viettel-CA, FPT-CA, BKAV-CA, MISA eSign, EFY-CA, NewTel-CA…) cấp; việc kiểm tra chuỗi chứng thư làm trên phần mềm của nhà cung cấp, hệ thống không thay thế bước đó.

## Loại hợp đồng

| Loại | Gắn với | Tác dụng khi ký đủ |
|---|---|---|
| Hợp đồng giá đại lý / doanh nghiệp | đối tác, có thể gắn hợp đồng giá trong hệ thống | bật hợp đồng giá gắn kèm |
| Hợp đồng tín dụng | đối tác, bắt buộc ghi hạn mức (> 0), hạn thanh toán | áp hạn mức công nợ và hạn thanh toán cho đối tác từ ngày hiệu lực |
| Hợp đồng nhà cung cấp | nhà cung cấp | chỉ lưu và theo dõi hạn, không chặn mua hàng |

Số hợp đồng `HD<yymm>-NNNN`. Một hợp đồng giá trong hệ thống chỉ có một hợp đồng điện tử đang chờ ký.

## Các bước

1. **Nháp**: tải bản PDF nháp (tuỳ chọn), mã SHA-256 lưu lại.
2. **Gửi đối tác ký** (gửi ngoài hệ thống, qua cổng của nhà cung cấp chữ ký số).
3. **Bản đối tác đã ký**: tải lên PDF có ít nhất 1 chữ ký số (`ECONTRACT_NOT_SIGNED`). Có bản nháp thì bản ký phải là **bản ký tiếp** trên đúng bản nháp (`ECONTRACT_NOT_INCREMENTAL`). Giờ ký đọc từ chữ ký trong tệp.
4. **Ký nội bộ** (quản lý): PDF có thêm ít nhất 1 chữ ký so với bản đối tác (tối thiểu 2), ký tiếp trên bản đối tác. Hợp đồng chuyển **Đã ký đủ** và áp tác dụng ngay (hợp đồng tín dụng có ngày hiệu lực sau hôm nay thì áp vào ngày đó).
5. **Hết hạn**: quét mỗi `ECONTRACT_SCAN_MS` (1 giờ). Quá ngày hết hạn thì hợp đồng chuyển Hết hạn, hợp đồng giá gắn kèm ngừng (nếu không còn hợp đồng ký đủ khác), hạn mức tín dụng hạ về mức cao nhất của các hợp đồng tín dụng còn hiệu lực, không còn thì về 0 (đối tác phải trả trước). Trang báo hợp đồng sắp hết hạn trước `ECONTRACT_EXPIRY_WARN_DAYS` (30) ngày.
6. **Huỷ** (chưa ký đủ): quản lý, lý do ít nhất 10 ký tự.

Mọi tệp vào kho nhóm `CONTRACT` (riêng tư, niêm phong). Mở tệp ghi nhật ký `econtract.file_view` và so mã băm. Trigger `e_contracts_guard`: không xoá, chỉ chuyển trạng thái theo thứ tự trên, Hết hạn / Huỷ là cuối; không sửa điều khoản thương mại (loại, đối tác, hạn mức, hạn thanh toán, ngày hiệu lực), không thay tệp và mã băm đã lưu.

## Kiểm soát `ECONTRACT_GUARD` (mặc định on)

- Hợp đồng giá **mới** tạo ở trạng thái chưa hiệu lực, hiện "Chờ hợp đồng điện tử ký đủ"; bật tay bị chặn (`ECONTRACT_NOT_SIGNED`) cho đến khi có hợp đồng điện tử ký đủ còn hiệu lực. Hợp đồng giá đang hiệu lực trước khi triển khai giữ nguyên; đã ngừng mà bật lại thì cũng cần hợp đồng ký đủ.
- Hạn mức công nợ: **tăng** hoặc đặt mới cao hơn cần hợp đồng tín dụng ký đủ còn hiệu lực có hạn mức không thấp hơn (`ECONTRACT_CREDIT_UNSIGNED`, `ECONTRACT_CREDIT_ABOVE`); **bỏ hạn mức** (không giới hạn) bị chặn (`ECONTRACT_UNLIMITED_CREDIT`). Giảm hạn mức luôn được. Đối tác đang không giới hạn từ trước giữ nguyên.
- `ECONTRACT_GUARD=off`: chỉ lưu và theo dõi, không chặn.
