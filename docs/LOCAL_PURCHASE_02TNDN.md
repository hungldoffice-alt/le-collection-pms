# Mua hàng không hoá đơn và Bảng kê 02/TNDN (Phase 122)

Hải sản, rau quả mua trực tiếp của người đánh bắt, trồng (chợ, bến cá, vườn) không có hoá đơn. Để chi phí được trừ khi tính thuế TNDN cần **Bảng kê thu mua hàng hoá, dịch vụ mua vào không có hoá đơn** kèm chứng từ thanh toán.

> Đặc tả ghi mẫu **01/TNDN** (Thông tư 78/2014/TT-BTC). Mẫu hiện hành là **02/TNDN** của Thông tư 20/2026/TT-BTC hướng dẫn Nghị định 320/2025/NĐ-CP, nên hệ thống in theo 02/TNDN. Kế toán đối chiếu lại mẫu với cơ quan thuế trước kỳ quyết toán đầu tiên.

## Ghi phiếu mua (`/inventory/local-purchases`, quyền `IV.LOCAL_PURCHASE`: thủ kho, kế toán, quản lý)

Bắt buộc trước khi nhập kho:

- **Ảnh nhận hàng** chụp lúc nhận (tải trước, lưu riêng tư, loại `LOCAL_PURCHASE`; mỗi ảnh dùng cho một phiếu).
- Người bán: họ tên, địa chỉ, **số căn cước 12 số**, điện thoại (nếu có); nhóm người bán (nông, thuỷ sản tự sản xuất…).
- Nơi thu mua, người phụ trách thu mua.
- Chứng từ trả tiền: **tiền mặt** → hệ thống tự lập phiếu chi theo bút toán nhập kho; **chuyển khoản** → bắt buộc mã giao dịch ngân hàng.
- Dòng hàng: mặt hàng kho, số lượng, đơn giá (hàng có hạn dùng thì ghi hạn).

Lưu = tạo **phiếu nhập kho** (cùng một giao dịch) và phiếu mua số `<CƠ SỞ>-MKyymmdd-NNN`. Phiếu không sửa, không xoá (trigger `LOCAL_PURCHASE_IMMUTABLE`).

## Ngưỡng tiền mặt

Mua của **cùng người bán, cùng ngày, cùng pháp nhân** tổng từ `TAX_NONCASH_THRESHOLD_VND` (mặc định 5.000.000đ) mà trả tiền mặt thì không được trừ. Khi lưu, hệ thống trả 409 `CASH_NOT_DEDUCTIBLE`; người dùng chuyển sang chuyển khoản, hoặc xác nhận trả tiền mặt và phiếu được ghi "không được trừ". Bảng kê tính lại theo cả ngày (kể cả phiếu ghi trước khi chạm ngưỡng).

## Bảng kê 02/TNDN (quyền `TAX.LOCAL_PURCHASE`: kế toán, quản lý)

- Lập theo **tháng** và **pháp nhân** (tổ chức của cơ sở; cơ sở chưa gắn tổ chức thuộc công ty chính). Người chỉ có quyền ở một phần cơ sở của pháp nhân thấy bảng kê ghi "chưa đủ cơ sở".
- Màn hình danh sách luôn che số căn cước (4 số cuối); bảng kê, tệp tải về và bản in có **đủ số căn cước**, mỗi lần xem ghi nhật ký nhạy cảm `local_purchase.tndn_view`.
- Tải Excel / CSV (`BANG_KE_02TNDN`), in theo chuẩn biểu mẫu có ô ký "Người lập bảng kê" và "Người đại diện theo pháp luật".
- Tổng cộng, phần không được trừ, phần được trừ.

## Huỷ

Kế toán / quản lý huỷ có lý do ≥ 10 ký tự: huỷ phiếu nhập kho (đảo bút toán) rồi đánh dấu phiếu mua đã huỷ; bảng kê bỏ phiếu đó.

## Không làm

- Không đọc ảnh / căn cước tự động (OCR); người nhập gõ tay.
- Không gửi bảng kê lên cơ quan thuế; kế toán nộp kèm hồ sơ quyết toán.
