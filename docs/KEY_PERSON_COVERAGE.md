# Vị trí then chốt và quyền thay có thời hạn (Phase 159)

Trang **Nhân sự → Vị trí then chốt, quyền thay** (`/hr/key-roles`).

## Vị trí then chốt

| Vị trí | Áp dụng |
|---|---|
| Kế toán trưởng | mọi cơ sở; phân công được ở cấp toàn chuỗi |
| Kiểm toán đêm | cơ sở có phòng; chỉ người đang có chứng chỉ Night Audit (`SOP_NIGHT_AUDIT`) còn hiệu lực |
| Trưởng buồng phòng, trưởng kỹ thuật | cơ sở có phòng |
| Trưởng xưởng | cơ sở có mẻ sản xuất hoặc phiếu giặt trong 365 ngày |

- Quản lý / nhân sự có `HR.KEYROLE` phân công **người phụ trách** và **người dự phòng**. Người dự phòng phải có số chứng nhận hoặc biên bản đào tạo và ngày cấp; có thể ở cơ sở khác trong chuỗi. Một người không vừa phụ trách vừa dự phòng cùng vị trí.
- Độ phủ: **Đủ người dự phòng**, **Không có người dự phòng** (`ZERO_BACKUP_COVERAGE`) hoặc **Chưa có người phụ trách**. Người đã nghỉ việc, chứng nhận hết hạn hoặc mất chứng chỉ Night Audit không được tính.
- Bộ quét nhân sự tạo cảnh báo `KEY_ROLE_COVERAGE` mỗi tháng cho từng chỗ thiếu; sổ rủi ro tính chỉ báo "Vị trí then chốt thiếu người".
- Thu hồi phân công cần lý do; bản ghi đã thu hồi bị khoá (`KEYROLE_LOCKED`).

## Quyền thay (acting)

Quản lý có `HR.ACTING` giao một **chức danh** cho một tài khoản trong khoảng thời gian, kèm lý do ≥ 10 ký tự:

- Tối đa `ACTING_MAX_DAYS` ngày (mặc định 30, trần 90), ngày bắt đầu không lùi quá 1 ngày (`ACTING_WINDOW`).
- Không tự giao cho mình, không giao chức danh có vai trò quản trị; chức danh có vai trò quản lý hoặc quyền giao quyền thay / quản lý tài khoản chỉ quản trị hệ thống giao (`ACTING_ADMIN_REQUIRED`). Quyền thay toàn chuỗi chỉ quản trị hệ thống giao.
- Khi tới giờ, quyền của chức danh được cộng vào tài khoản ở mỗi yêu cầu; hết giờ thì tự mất, không cần ai thao tác. Thanh trên cùng báo người dùng đang dùng quyền thay đến khi nào.
- Giao, thu hồi trước hạn và hết hạn đều ghi nhật ký nhạy cảm; bộ quét đánh dấu hết hạn theo `ACTING_SCAN_MS`.

## Giới hạn

- Danh sách vị trí cố định trong mã; thêm vị trí mới cần cập nhật phần mềm.
- Quyền thay không thay thế phân quyền chính thức: người thay lâu dài cần được gán chức danh.
