# Điều chuyển hàng giữa cơ sở cùng cụm (Phase 139)

Trang **Back office → Điều chuyển hàng giữa cơ sở cùng cụm** (`/inventory/rebalance`), link từ Điểm đặt hàng động. Quyền `IV.REBALANCE` (thủ kho, kế toán, quản lý; chức danh mẫu Thủ kho).

## Cụm

Dùng `properties.cluster` (mã cụm khai ở trang Bán vượt, kế hoạch chuyển khách, Phase 118). Cơ sở chưa khai cụm: không so, không chặn.

## Gợi ý

- Mặt hàng dưới điểm đặt hàng (Phase 73) ở cơ sở nhận: cần = số đề xuất đặt − số đang chờ chuyển.
- Cơ sở cùng cụm cho được (theo kho nhiều hàng nhất của cơ sở đó):
  - **Tồn dư** = tồn − `REBALANCE_EXCESS_FACTOR` (1,5) × điểm đặt hàng của cơ sở cho;
  - **Lô sắp hết hạn**: lô còn ≤ `REBALANCE_NEAR_EXPIRY_DAYS` (45) ngày mà cơ sở cho không dùng kịp theo bình quân xuất 30 ngày (lô hạn sớm dùng trước).
- Lấy lô sắp hết hạn trước (hạn sớm nhất trước), rồi tồn dư lớn nhất.

## Đề xuất và xác nhận

- Cơ sở nhận đề xuất (`stock_transfer_proposals`, mã `DC<yymm>-####`), không quá phần cho được (`409 OVER_TRANSFERABLE`, `NOT_IN_CLUSTER_SURPLUS`). Cơ sở cho nhận realtime `stock.transfer_proposed`.
- Cơ sở cho **đồng ý** → phiếu chuyển kho **CK** lập ngay: trừ kho cho, cộng kho nhận theo giá bình quân; lô theo FEFO giữ số lô và hạn; sổ cái chuyển giá trị tồn giữa hai cơ sở (cùng pháp nhân). Từ chối phải ghi lý do. Cơ sở nhận huỷ được khi còn chờ.
- Đề xuất đã xử lý không sửa, không xoá (`TRANSFER_PROPOSAL_LOCKED`).

## Chặn mua ngoài

- Lập yêu cầu mua (PR) mà cụm còn hàng chuyển được cho dòng nào → `409 TRANSFER_AVAILABLE` (kèm danh sách). Muốn mua ngoài thì ghi lý do 10–300 ký tự (`transferOverrideReason`): lưu trên PR (`transfer_check`, người, lý do) và nhật ký `purchase_request.transfer_override`.
- Tắt chặn: `REBALANCE_GUARD=off` (gợi ý vẫn hiện).

## API

`GET properties/:pid/stock/rebalance` · `GET properties/:pid/stock-transfer-proposals?status` · `POST stock-transfer-proposals` · `POST stock-transfer-proposals/:id/accept|decline|cancel`.
