# Hàng thiếu, hỏng khi dỡ và phiếu đòi tiền (Phase 175)

## Dỡ hàng

Thủ kho, kế toán, quản lý của cơ sở nhận (quyền `PC.RECEIVE`) mở lô đang đi đường hoặc đã cập cảng, mục **Dỡ hàng tại …**:

- Mỗi dòng đếm một lần: **đủ + thiếu + hỏng = số xếp**.
- Thiếu hoặc hỏng: ghi mô tả (≥ 5 ký tự), chọn bên chịu (mặc định nhà xe / hãng tàu chịu cả thiếu lẫn hỏng, theo chủ đầu tư chốt 13/12/2026; đổi sang nhà cung cấp khi hàng bị xếp thiếu từ kho nhà cung cấp).
- Hỏng, ướt: chụp ít nhất một ảnh. Ảnh lưu riêng tư (loại `FREIGHT`), phải là ảnh dỡ hàng của chính cơ sở và chưa dùng cho phiếu khác.
- Ghi kèm số lô, hạn dùng (hàng có hạn dùng bắt buộc) và hoá đơn nhà cung cấp giao kèm hàng (nếu có).

## Ghi sổ

- **Phần đủ**: một phiếu nhập mỗi đơn mua, tiền hàng = số đủ × đơn giá đơn mua, cộng cước phân bổ phần đủ (`stock_doc_lines.freight_value`) vào giá vốn kho. Nợ 152/153/156, Có 151. Hoá đơn kèm hàng chỉ ghi thêm thuế GTGT vào 331.
- **Phần thiếu, hỏng**: không vào kho (giá vốn hàng nhập không bị đội). Mỗi bên chịu một phiếu đòi tiền `GBN yymm-nnnn`: Nợ 1388 bên đó, Có 151 (tiền hàng + cước của phần thiếu hỏng).
- Đơn mua chỉ cộng số đủ vào số đã nhận; chấm điểm nhà cung cấp chỉ tính phần thiếu hỏng do nhà cung cấp.
- Phiếu nhập từ lô không huỷ được (`FREIGHT_RECEIPT_LOCKED`); hàng sai thì ghi phiếu xuất điều chỉnh hoặc phiếu đòi tiền.

## Tất toán

Thẻ **Phiếu đòi tiền**, quyền `PC.FREIGHT.CLAIM` (nhạy cảm; kế toán, quản lý):

| Cách | Nợ | Có |
|---|---|---|
| Trừ vào tiền phải trả (không vượt số công ty còn nợ bên đó) | 331 | 1388 |
| Thu tiền mặt | 1111 | 1388 |
| Thu chuyển khoản | 1121 | 1388 |
| Xoá, công ty chịu (lý do ≥ 10 ký tự, nhật ký nhạy cảm) | 811 | 1388 |

Tất toán được nhiều lần đến khi hết số đòi; đủ thì phiếu đóng. Dòng phiếu và các lần tất toán chỉ thêm (trigger), số tiền và bên chịu không sửa được.
