# Sổ tay xử lý sự cố an ninh mạng (Phase 76)

Áp dụng cho PMS Le Collection (máy chủ HUNGLD và các bản sao). Người chỉ huy sự cố: Giám đốc hoặc người được uỷ quyền.
Người thao tác kỹ thuật: quản trị hệ thống (tài khoản ADMIN). Bản in của sổ tay này để ở quầy lễ tân từng cơ sở.

## 1. Nhận biết

Coi là sự cố khi có một trong các dấu hiệu:
- Cảnh báo `LOGIN_FAILED_REPEAT`, `LOGIN_NEW_DEVICE`, `VOID_REFUND_BURST`, `OFF_HOURS_SENSITIVE` dồn dập trên trang **Bảo mật** (`/security`).
- Chuỗi audit báo **hỏng** (thẻ "Chuỗi nhật ký" trên trang Bảo mật).
- Nhân viên báo mất máy / điện thoại đang đăng nhập, lộ mật khẩu quản trị, khoá API bị đưa lên mạng.
- Dữ liệu khách, số tiền folio, bút toán thay đổi mà không ai nhận làm.
- Máy chủ chậm bất thường, tệp lạ, phần mềm tống tiền (mã hoá tệp).

| Mức | Ví dụ | Việc làm |
|---|---|---|
| 1 | Một tài khoản nhân viên lộ mật khẩu | Khoá tài khoản đó (Tài khoản > Khoá), thu hồi phiên trên máy, đổi mật khẩu |
| 2 | Mất máy có phiên đăng nhập, một khoá API lộ | Thu hồi phiên thiết bị; xoay khoá API (`/admin/integrations`) |
| 3 | Lộ mật khẩu quản trị, chuỗi audit hỏng, thay đổi dữ liệu không rõ nguồn, mã độc | **Bật khoá khẩn cấp** (mục 2) |

## 2. 15 phút đầu (mức 3)

1. Quản trị đăng nhập PMS, vào **Bảo mật** > **Bật khoá khẩn cấp**, ghi lý do, gõ `KHOA`.
   - Hệ thống lưu ảnh chụp pháp chứng (kiểm chuỗi audit, số phiên, khoá API, 20 cảnh báo gần nhất, số lần đăng nhập / tải dữ liệu 24 giờ).
   - Mọi tài khoản trừ người bật bị đăng xuất, mọi phiên bị thu hồi, kết nối trực tiếp bị ngắt.
   - Trong lúc khoá: chỉ ADMIN đăng nhập được; khoá API đối tác, webhook ngân hàng (VietQR), đặt phòng trực tuyến trả lỗi 503 (bên gửi tự gửi lại sau); tin cảnh báo gửi ra ngoài nằm chờ trong hàng đợi.
   - Gọi thẳng API khi giao diện không vào được: `POST /api/security/lockdown` với `{"reason": "..."}` bằng token ADMIN.
2. Báo người chỉ huy sự cố và trưởng lễ tân các cơ sở: **chuyển sang vận hành giấy** theo bản in dự phòng (`deploy/contingency`, Phase 28): danh sách khách đang ở, khách đến, số dư folio.
3. Không tắt máy chủ, không xoá tệp, không cài lại: giữ nguyên hiện trường cho tới khi sao lưu xong (mục 3).
4. Nếu nghi mã độc trên máy chủ: rút cáp mạng ngoài (Internet) nhưng giữ máy chạy; ghi giờ rút.

## 3. Giữ chứng cứ

- Ảnh chụp pháp chứng nằm trong bảng `system_lockdowns.snapshot` (không xoá được qua giao diện).
- Sao lưu CSDL ngay (`deploy/backup/backup.sh` hoặc lệnh sao lưu thường dùng trên máy chủ, ghi giá trị SHA-256 in ra); chép tệp sao lưu sang ổ rời, ghi tên người giữ.
- Xuất nhật ký thao tác quanh thời điểm nghi ngờ (trang Báo cáo > Nhật ký, hoặc `audit_logs` theo khoảng giờ). Nhật ký không sửa / xoá được (trigger `audit_logs_guard`) và có chuỗi băm.
- Chụp màn hình cảnh báo, tin nhắn đe doạ (nếu có). Không trả lời kẻ tấn công.

## 4. Khắc phục

1. Xác định đường vào: tài khoản nào, IP nào (`audit_logs.actor`, `user_sessions.last_ip`), khoá API nào.
2. Đổi mật khẩu quản trị và mọi tài khoản liên quan; bật 2 lớp (TOTP) cho vai trò quản lý, kế toán (`MFA_ENFORCE_ROLES`).
3. Thu hồi và cấp lại khoá API đối tác; đổi `JWT_SECRET` nếu nghi lộ (mọi token cũ mất hiệu lực), `TOTP_ENC_KEY` thì **không** đổi (mất mã 2 lớp đã đăng ký).
4. Kiểm chuỗi audit (`GET /api/security/audit-chain`). Chuỗi hỏng: so với bản sao lưu gần nhất còn tốt, khôi phục theo `docs/DISASTER_RECOVERY_RUNBOOK.md` (có PITR thì khôi phục tới trước giờ xâm nhập).
5. Rà các thay đổi tiền trong khoảng nghi ngờ: báo cáo kiểm soát huỷ / giảm giá / đổi giá (`/reports`), ngoại lệ sau Night Audit (`/audit-exceptions`), quét số thẻ (`/security` > Quét PAN).

## 5. Mở khoá

- Chỉ mở khi: đã đổi mật khẩu / khoá bị lộ, chuỗi audit kiểm OK (hoặc đã khôi phục), người chỉ huy đồng ý.
- **Bảo mật** > **Mở khoá**, ghi chú đã xử lý gì (≥ 10 ký tự). Mọi người đăng nhập lại; hàng đợi webhook gửi tiếp.
- Lễ tân nhập lại các giao dịch giấy trong lúc khoá (thu tiền, nhận / trả phòng) và ghi số phiếu giấy vào ghi chú.

## 6. Thông báo

- Có lộ dữ liệu cá nhân của khách hoặc nhân viên: báo cơ quan chuyên trách bảo vệ dữ liệu cá nhân (Bộ Công an) trong 72 giờ theo Nghị định 13/2023/NĐ-CP; người chỉ huy quyết định nội dung, kế toán / pháp chế soạn.
- Lộ số thẻ thanh toán: báo ngân hàng thanh toán thẻ (acquirer) ngay.
- Báo chủ đầu tư bằng văn bản: mốc thời gian, phạm vi, việc đã làm.

## 7. Sau sự cố (trong 7 ngày)

- Họp rút kinh nghiệm: nguyên nhân gốc, vì sao cảnh báo chưa bắt sớm hơn, ngưỡng `ALERT_*` cần chỉnh.
- Cập nhật sổ tay này và thẻ thao tác nhanh. Ghi biên bản vào hồ sơ an ninh.

## Danh bạ (chủ đầu tư điền)

| Vai trò | Họ tên | Điện thoại |
|---|---|---|
| Người chỉ huy sự cố | | |
| Quản trị hệ thống | | |
| Đơn vị ứng cứu bên ngoài | | |
| Ngân hàng thanh toán thẻ | | |
