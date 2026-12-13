# Vỏ bao bì có ký quỹ (Phase 176)

Thẻ **Vỏ bao bì** (`/freight?tab=packaging`). Pallet, phuy, két, bình, thùng IBC đi kèm hàng từ đất liền có tiền ký quỹ, cần gửi trả để lấy lại tiền.

- Danh mục loại vỏ dùng chung các cơ sở: mã, tên, loại, nhà cung cấp nhận lại, ký quỹ mỗi vỏ. Quyền `IV.PACKAGING` (thủ kho, kế toán, quản lý).
- **Nhận vỏ kèm hàng**: Nợ 244 ký quỹ, Có 331 nhà cung cấp (khi ký quỹ > 0). Gắn được với lô hàng.
- **Gửi trả**: không vượt số đang giữ; phiếu `TV yymm-nnnn`, ghi nhà xe, số vận đơn. Chưa ghi sổ (tiền vẫn ở 244 đến khi nhà cung cấp hoàn).
- **Nhà cung cấp hoàn** (quyền `IV.PACKAGING.SETTLE`, kế toán, quản lý): số nhận lại + số từ chối = số đã gửi.
  - Nhận lại: Nợ 331 (trừ công nợ, không vượt số còn nợ) hoặc Nợ 1121 (chuyển khoản về), Có 244.
  - Từ chối (vỡ, hỏng): Nợ 811, Có 244.
  - Đã hoàn thì chuyến khoá (`PACKAGING_LOCKED`).
- **Mất vỏ**: Nợ 811, Có 244; cần lý do ≥ 10 ký tự.
- Giá trị ký quỹ của số vỏ gửi trả / mất tính bình quân trên số đang giữ.
- Nhắc: loại vỏ giữ quá `PACKAGING_RETURN_DAYS` (60) ngày chưa gửi trả (chuông "Vỏ bao bì giữ quá hạn"); chuyến gửi trả quá `PACKAGING_CREDIT_DAYS` (30) ngày chưa được hoàn (thông báo thời gian thực một lần).
- Sổ vỏ chỉ thêm (trigger). Bình nước 20 lít công ty cho khách mượn (`IV.CONTAINER`) là chiều ngược lại, theo dõi ở Xưởng giặt, nước, vỏ bình.
