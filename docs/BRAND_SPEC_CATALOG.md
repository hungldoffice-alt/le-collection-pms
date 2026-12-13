# Danh mục quy chuẩn thương hiệu (Phase 147)

Trang **Kho → Danh mục quy chuẩn thương hiệu** (`/inventory/brand-specs`). Xem: kho, kế toán, quản lý, buồng phòng, F&B, spa. Sửa danh mục: quản trị hoặc tài khoản **cấp chuỗi** có `PC.SPEC` (mặc định không vai trò nào có; giao qua chức danh). Duyệt lệch quy chuẩn: `PC.SPEC.WAIVE` (nhạy cảm, mặc định chỉ quản trị).

## Quy chuẩn

- Nhóm: đồ vải, nội thất (FF&E), vật liệu hoàn thiện / sơn, điều hoà, thiết bị vệ sinh, đèn, cây cảnh, đồ dùng phòng, khác.
- Mỗi quy chuẩn: mã (`LIN-SHEET-K-T300`, chữ hoa / số / gạch, 3–40 ký tự), tên, mô tả (≥ 10 ký tự), thuộc tính dạng tên / giá trị (tối đa 20), nhà cung cấp được duyệt.
- **Có phiên bản**: bản đã lưu không sửa được (trigger `brand_specs_guard`, `BRAND_SPEC_LOCKED`); đổi nội dung = "Phiên bản mới" (ghi lý do), bản cũ tự ngừng và trỏ tới bản thay thế. Ngừng áp dụng có lý do; mã đã ngừng có thể lập lại thành phiên bản tiếp theo. Mỗi mã chỉ một phiên bản đang áp dụng (chỉ mục duy nhất có điều kiện).

## Gắn mặt hàng kho

- Gắn **mã quy chuẩn**: mặt hàng đúng chuẩn khi mã đó đang áp dụng; quy chuẩn bị ngừng thì mặt hàng thành lệch chuẩn cho tới khi gắn mã mới.
- Chỉ gắn **nhóm** (không có mã): mặt hàng thuộc nhóm có quy chuẩn nhưng không đạt (hàng thay thế, hàng chợ) → luôn lệch chuẩn.
- Không gắn gì: không thuộc danh mục.

## Yêu cầu mua

- Mọi yêu cầu mua lưu trạng thái từng dòng (đúng chuẩn / lệch chuẩn / không thuộc danh mục) và số dòng lệch chuẩn.
- Yêu cầu mua **cho dự án cải tạo** (chọn dự án capex đang làm của cùng cơ sở; dự án đã xong / huỷ → `409 CAPEX_CLOSED`): có dòng lệch chuẩn mà chưa ghi lý do → `409 OFF_SPEC_ITEMS` kèm danh sách. Ghi lý do (≥ 10 ký tự) thì lập được, nhật ký `purchase_request.off_spec`.
- Duyệt (quản lý) hoặc duyệt vượt ngân sách (ban giám đốc) yêu cầu đó cần thêm `PC.SPEC.WAIVE` tại cơ sở (`403 OFF_SPEC_WAIVER_REQUIRED`); ghi người / giờ duyệt lệch và nhật ký nhạy cảm `purchase_request.off_spec_waive`.
- Mua thường (không thuộc dự án) vẫn được đánh dấu lệch chuẩn để theo dõi, không bị chặn.
- Tab "Mặt hàng, mua lệch chuẩn": mặt hàng thuộc danh mục và trạng thái, dòng yêu cầu mua lệch chuẩn 90 ngày gần nhất.

## API

`GET brand-specs?status=&category=&q=` · `GET brand-specs/compliance?propertyId=` · `POST brand-specs` · `POST brand-specs/:id/revise {…, reason}` · `POST brand-specs/:id/retire {reason}` · `PUT stock-items/:id/spec {brandSpecCode?, specCategory?}` · `POST purchase-requests {…, capexProjectId?, offSpecReason?}`.
