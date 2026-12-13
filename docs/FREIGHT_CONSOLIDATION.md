# Lô hàng ghép ra đảo (Phase 173)

Trang **Hàng ra đảo**, thẻ **Lô hàng** (`/freight`). Tạo, sửa, cho tàu chạy: quyền `PC.FREIGHT` (kế toán, quản lý; mẫu chức danh Nhân viên mua hàng). Thủ kho, kế toán, quản lý xem được lô có hàng của cơ sở mình.

## Gom hàng

- Một lô = một chuyến xe / tàu từ điểm gom (TP. Hồ Chí Minh, Hà Nội, Rạch Giá, nơi khác) ra Phú Quốc. Mã `LH yymm-nnnn`, cấp tuần tự.
- Xếp đơn mua đang mở (chờ nhận, nhận một phần) lên lô: bỏ trống dòng thì xếp hết số còn lại; xếp từng dòng thì không vượt số còn lại (trừ cả số đã xếp trên lô khác đang mở).
- Một lô gom được đơn của nhiều cơ sở. Kế toán một cơ sở chỉ xếp được đơn của cơ sở mình; quản trị xếp được mọi đơn.
- Nhà xe, hãng tàu khai trong **danh mục nhà cung cấp** (để ghi công nợ cước và hoá đơn cước).

## Chia cước

- Cước vận chuyển + phí cảng, bốc xếp + phí khác chia vào từng dòng hàng:
  - **Theo khối lượng**: phải khai kg mọi dòng; chia theo gram.
  - **Theo giá trị hàng**: số xếp × đơn giá đơn mua.
- Chia bằng phần dư lớn nhất: tổng các phần đúng bằng tổng cước, không lệch đồng nào.
- Thuế GTGT trên cước không chia vào giá nhập (ghi TK 1331); có thuế thì bắt buộc ký hiệu, số, ngày hoá đơn cước.
- Lô đang gom hiện xem trước giá trị và cước của từng dòng theo cách chia đang chọn.

## Khoá

- Sau khi tàu chạy không sửa được cước, nhà xe, dòng hàng (trigger cơ sở dữ liệu `freight_shipments_guard`, `freight_lines_guard`).
- Lô đang gom huỷ được (cần lý do); đơn mua trở lại chờ gom. Lô không xoá được.
- Đơn mua đang trên lô chưa dỡ: không huỷ được (`FREIGHT_ORDER_ON_SHIPMENT`).
