# 05. Cấu hình máy chủ HUNGLD (chỉ đọc)

Kiểm ngày 14/12/2026 qua thư mục `C:\LeCollectionPMS` (quyền chỉ đọc). Chỉ xem **tên** biến trong `deploy\.env` có giá trị hay để trống, không đọc giá trị khoá. Không chạm CSDL, không cập nhật máy.

## Mã nguồn trên máy

- Thư mục đang ở commit `02a8205` (= `main` mới nhất lúc kiểm). Bản đang chạy trong Docker có thể cũ hơn nếu chưa build lại sau lần cập nhật gần nhất; xác nhận bằng trang Sức khoẻ kết nối (phiên bản) hoặc `/api/health`.
- `git status` báo nhiều tệp "đã sửa": gần như chắc là do đổi kiểu xuống dòng trên Windows (CRLF), không phải sửa nội dung. Khi cập nhật máy nên `git diff --ignore-cr-at-eol` để chắc chắn.
- Có tệp lạ `deploy\hoan-tat-may-chu.ps1` (không do Claude tạo, đã ghi nhận từ trước), để nguyên.

## Biến môi trường

| Nhóm | Đã đặt | Còn trống / chưa có | Ảnh hưởng |
|---|---|---|---|
| Khoá bảo mật | POSTGRES_PASSWORD, REDIS_PASSWORD, JWT_SECRET, TOTP_ENC_KEY, WEBHOOK_SIGNING_SECRET, CLOCK_CHECKPOINT_SECRET, GUEST_PII_ENC_KEY | MFA_ENFORCE_ROLES | Chưa bắt buộc 2 lớp cho quản trị, kế toán |
| Thu tiền | VIETQR_BANK_BIN | **VIETQR_ACCOUNT_NO, VIETQR_ACCOUNT_NAME, SEPAY_WEBHOOK_API_KEY** | Khách chưa quét QR trả được; chuyển khoản phải gạch nợ tay. **Chặn go-live thu tiền QR.** |
| Hoá đơn điện tử | (không) | **VNPT_URL, VNPT_ACCOUNT, VNPT_ACPASS, VNPT_USERNAME, VNPT_PASSWORD, VNPT_PORTAL_URL** | Chưa phát hành được hoá đơn thật. **Chặn go-live** (NĐ 70/2025 hoá đơn từ máy tính tiền). |
| Email | (không) | SMTP_URL, MAIL_FROM | Không gửi được email xác nhận, hoá đơn, báo cáo định kỳ |
| Sao lưu | BACKUP_DIR, BACKUP_HOUR, BACKUP_KEEP_DAYS | OFFSITE_REMOTE (không có dòng) | Bản sao thứ ba ngoài máy chưa chạy (3-2-1 mới đạt 2) |
| Cảnh báo | (không) | ALERT_WEBHOOK_URL (không có dòng) | Lỗi sao lưu, cảnh báo bảo mật chỉ hiện trên trang, không đẩy đi đâu |
| Trợ lý AI (MCP) | MCP_PMS_USERNAME | MCP_PMS_PASSWORD, MCP_HTTP_TOKEN | OpenClaw chưa gọi được PMS |
| Giấy tờ khách | (không) | ID_RETENTION_DAYS | Ảnh giấy tờ không tự xoá theo hạn |

## Khác

- Địa chỉ máy có thể đã đổi sang `192.168.80.181`. Nếu `SITE_ADDRESS` vẫn là IP cũ thì chứng chỉ HTTPS nội bộ sai tên, camera quét CCCD không chạy. Kiểm và sửa `SITE_ADDRESS` khi cập nhật máy.
- Còn tài khoản thử `demo.*`, `gon.*`: khoá trước go-live (nếu làm mới CSDL thì các tài khoản này mất luôn).
