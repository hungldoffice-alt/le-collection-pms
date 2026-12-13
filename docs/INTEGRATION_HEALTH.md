# Sức khoẻ kết nối ngoài và tự chạy lại hàng đợi (Phase 132)

## Kết nối theo dõi

| Kết nối | Đo | Chạy lại được |
|---|---|---|
| Hoá đơn điện tử | hoá đơn chờ phát hành (trễ = hoá đơn chờ lâu nhất), phát hành được / lỗi 24 giờ | có (gửi lại hoá đơn chờ) |
| Webhook gửi ra ngoài | bản tin đến hạn chưa gửi, đã giao / vào hàng chết 24 giờ | có (gửi các bản tin đến hạn) |
| Cổng báo có VietQR (SePay, Casso) | lần nhận gần nhất, giao dịch không khớp 24 giờ | không (ngân hàng đẩy vào) |
| Khoá thông minh | nhà cung cấp, lần cấp khoá gần nhất | không (chưa chọn nhà cung cấp) |
| Khai báo lưu trú ASM | khách đang ở chưa khai báo, trễ tính sau 12 giờ | không (xuất file, nhập cổng ASM làm tay); tối đa "chậm", không báo ngừng |
| Kênh OTA | luôn "chưa kết nối" | không: OneCMS chỉ đọc, PMS không đẩy giá / phòng trống |

## Trạng thái

- Ổn định / chậm, có lỗi / ngừng / chưa kết nối. Lỗi từ 10% là chậm, từ 50% là ngừng; trễ quá `INTEGRATION_LAG_MINUTES` (mặc định 5) là chậm, quá 6 lần ngưỡng (tối thiểu 30 phút) là ngừng.

## Tự phục hồi và báo động

- Tác vụ nền mỗi `INTEGRATION_CHECK_INTERVAL_MS` (mặc định 60 giây, khoá Redis để chỉ một máy chạy):
  - hàng đợi chạy lại được mà trễ quá ngưỡng thì tự chạy lại, tối đa `INTEGRATION_RESYNC_MAX` việc mỗi lần (mặc định 20), ghi `integration_resync_runs`;
  - kết nối chậm / ngừng mở sự cố (`integration_incidents`, mỗi kết nối một sự cố đang mở), hết thì đóng;
  - ngừng liên tục quá `INTEGRATION_ESCALATE_MINUTES` (mặc định 30) thì mở **một** cảnh báo bảo mật `INTEGRATION_OUTAGE` cho quản trị chuỗi (ADMIN; dự án không có vai trò SUPER_ADMIN), realtime `security.alert` và `ALERT_WEBHOOK_URL`.
- Chạy lại bằng tay ghi nhật ký `integration.resync`.

## Quyền, màn hình, API

- Quyền `SYS.INTEGRATION` (quản lý, nhạy cảm).
- Màn **Hệ thống → Sức khoẻ kết nối ngoài** (`/admin/integrations/health`).
- API: `GET integrations/health`, `POST integrations/:connector/resync` (EINVOICE, OUTBOUND_WEBHOOKS), `POST integrations/health/check`.
