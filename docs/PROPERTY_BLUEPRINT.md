# Nhân bản cơ sở mới từ cơ sở mẫu (Phase 177)

Quản trị toàn chuỗi dựng cơ sở mới (khách sạn, khu nghỉ dưỡng, spa) từ một cơ sở đang chạy ổn định: chỉ chép **danh mục, quy tắc, mẫu biểu chuẩn**, không bao giờ chép sổ sách vận hành.

## Dùng ở đâu

- **Thêm cơ sở mới** (`/admin/company`, nút Thêm cơ sở): chọn cơ sở mẫu và các nhóm cần chép. Tạo cơ sở, kho chính `<MÃ>-MAIN` và chép trong **một giao dịch**: lỗi ở đâu thì không có gì được ghi.
- **Áp mẫu thiết lập** (nút trên dòng cơ sở đang ở trạng thái Thiết lập): chép thêm nhóm còn thiếu cho cơ sở đã tạo. Mục trùng mã đã có thì bỏ qua và báo số bỏ qua.
- Trước khi chép, hộp thoại đếm sẵn số mục từng nhóm ở cơ sở mẫu (`GET /api/config/properties/:id/blueprint`).

## Bảy nhóm

| Nhóm | Chép gì | Ghi chú |
|---|---|---|
| Kinh doanh | nguồn khách, phân khúc, mã giá, dịch vụ đặc biệt | chỉ cơ sở có phòng; mã giá trùng mã thì bỏ qua |
| Nhà hàng | điểm bán, sơ đồ bàn, thực đơn, định lượng món | chỉ cơ sở có điểm bán |
| Spa | dịch vụ, phòng trị liệu | |
| Nhân sự | ca làm việc | không chép nhân viên, chức danh gán người |
| Thuế, phí, bút toán mẫu | quy tắc thuế theo bộ phận, tỉ trọng phí phục vụ, tỉ lệ tích điểm, bút toán định kỳ mẫu | quy tắc thuế đang hiệu lực áp từ ngày khai trương; quy tắc tương lai giữ ngày; quy tắc đã hết hiệu lực bỏ; mã bút toán đổi theo cơ sở mới |
| Kiểm định, an toàn, khai trương | hạng mục sẵn sàng khai trương (về trạng thái Chưa làm), điểm tuần tra (mã QR mới), định mức trực an toàn | không chép kết quả kiểm tra, chữ ký |
| Vận hành | kho phụ, điểm công buồng phòng, mẫu tin nhắn, loa đọc tự động, quy tắc tự động, chính sách chấm công | quy tắc tự động chép bản mới nhất ở trạng thái **tắt**; chấm công định vị tắt, xoá dải IP, wifi, toạ độ (khai lại tại chỗ) |

Mã duy nhất toàn chuỗi đổi sang cơ sở mới: `GARDEN-BAR` → `SUNRISE-BAR`; mã không mang tiền tố cơ sở mẫu thì thêm tiền tố cơ sở mới (cắt theo độ dài tối đa 30).

Không chép vì đã dùng chung toàn chuỗi: hệ thống tài khoản TT 99/2025, mã bộ phận, mẫu kiểm định chung, quy tắc thuế cấp chuỗi.

## Không bao giờ chép (cách ly sổ sách)

Sổ cái và chứng từ kế toán; đặt phòng, folio, thanh toán, hoá đơn điện tử; phiếu nhập xuất, tồn kho, lô hàng; công nợ, đơn mua; nhân viên, chấm công, bảng lương; nhật ký kiểm tra, sự cố; hợp đồng phí thương hiệu và chia lợi nhuận.

## Chặn

- Cơ sở nhận phải đang **Thiết lập**; đã hoạt động → 409 `BLUEPRINT_TARGET_ACTIVE`.
- Cơ sở nhận đã có bất kỳ đặt phòng, folio, thu tiền, dòng sổ cái, phiếu kho, đơn mua, hoá đơn công nợ, bảng lương, hoá đơn điện tử → 409 `BLUEPRINT_TARGET_HAS_LEDGER` (kiểm sau khi khoá dòng cơ sở, không lọt khi có thao tác song song).
- Nhóm không hợp loại cơ sở (ví dụ Kinh doanh phòng cho spa) → 400. Chép từ chính nó → 400.
- Chỉ quản trị toàn chuỗi. Nhật ký `property.blueprint` ghi cơ sở mẫu, nhóm, số mục chép và bỏ qua.

## Sau khi chép

Rà lại: giá từng mã giá, quy tắc tự động (bật từng cái), mẫu tin (tên, địa chỉ cơ sở mới), chính sách chấm công (IP, wifi, toạ độ), rồi đi tiếp cổng sẵn sàng khai trương (Phase 162).
