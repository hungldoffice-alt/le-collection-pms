# Phiếu quà tặng: nợ phiếu và ghi nhận phiếu hết hạn (Phase 150)

Trang **Phiếu quà tặng** (`/gift-vouchers`). Bán, tra cứu, huỷ như trước; xem nợ phiếu và phiếu hết hạn cần `FIN.VOUCHER` (kế toán, quản lý).

## Loại phiếu

- **Phiếu giá trị** (`STORED_VALUE`): dùng nhiều lần đến hết số dư.
- **Phiếu gói dịch vụ** (`SERVICE_PACKAGE`): ghi tên dịch vụ (ví dụ "Massage 90 phút cho 2 người"), dùng **một lần đúng mệnh giá**.
- **Cơ sở áp dụng**: chọn khi bán; để trống là mọi cơ sở cùng pháp nhân. Phiếu bán trước Phase 150 là phiếu giá trị, áp dụng mọi cơ sở cùng pháp nhân.
- Dùng phiếu bị chặn khi: đã huỷ, đã dùng hết, hết hạn, khác pháp nhân, cơ sở không nằm trong danh sách, vượt số dư, gói dịch vụ không đúng mệnh giá.

## Bút toán

| Lúc | Bút toán | Nguồn |
|---|---|---|
| Bán phiếu | Nợ 111/112 / Có 3387 (như trước) | |
| Dùng phiếu ở cơ sở bán | doanh thu ghi qua folio, Nợ 3387 qua khoản thanh toán GIFT_VOUCHER (như trước) | |
| Dùng phiếu ở cơ sở khác | Night Audit cơ sở dùng: Nợ 3387 cơ sở bán / Có 3387 cơ sở dùng (huỷ dùng thì ngược lại) | `VOUCHER_XFER`, khoá `GVX:<lượt dùng>` |
| Hết hạn còn dư | Night Audit cơ sở bán: Nợ 3387 / Có `VOUCHER_BREAKAGE_ACCOUNT` (mặc định **711**, TT 99/2025), phiếu sang "Hết hạn", số dư về 0 | `VOUCHER_BREAKAGE`, khoá `VBRK:<phiếu>:<hạn>` |
| Khôi phục phiếu hết hạn | đảo bút toán thu nhập, số dư trả lại, hạn mới | `VOUCHER_BREAKAGE_REVERSAL` |

- Ghi nhận chạy trong cùng giao dịch Night Audit, chạy lại không ghi trùng. Mỗi phiếu ghi nhật ký `voucher.breakage`.
- Phiếu hết hạn vào ngày kinh doanh nào thì Night Audit ngày đó ghi nhận (hạn ≤ ngày kinh doanh).
- Hai nguồn trên **không đảo được ở màn hình sổ cái**: khôi phục tại màn hình Phiếu quà tặng (cần `FIN.VOUCHER`, lý do ≥ 10 ký tự, hạn mới sau ngày kinh doanh, hỏi xác nhận lại, nhật ký nhạy cảm).
- Huỷ khoản thu bằng phiếu đã hết hạn bị chặn (`VOUCHER_EXPIRED`): khôi phục phiếu trước.

## Báo cáo

Mục **Hết hạn và ghi nhận thu nhập**: phiếu đã ghi nhận trong kỳ (số chứng từ, số tiền), phiếu còn dư sắp hết hạn trong 30 ngày (để nhắc khách). Tóm tắt trang có tổng đã ghi nhận và số phiếu hết hạn.

## Biến môi trường

`VOUCHER_BREAKAGE_ACCOUNT` (711; đặt 5113 hoặc tài khoản chi tiết nếu kế toán trưởng chọn khác).
