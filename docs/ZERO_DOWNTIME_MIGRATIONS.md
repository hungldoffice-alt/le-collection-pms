# Cập nhật không dừng máy: migration và tắt máy êm (Phase 79)

## Tắt máy êm

- API (`dist/main.js`) và worker (`dist/worker.js`) bật `enableShutdownHooks()`. Khi Docker gửi SIGTERM:
  1. `/api/health` trả 503 `draining` để Caddy / cân bằng tải ngừng gửi request mới;
  2. chờ `SHUTDOWN_DRAIN_MS` (mặc định 5000 ms) cho request đang chạy xong;
  3. Nest đóng HTTP, hàng đợi BullMQ (`worker.close()` chờ việc đang làm, vd Night Audit), các setInterval của tác vụ nền, Prisma.
- `deploy/docker-compose.yml`: `init: true` (tín hiệu tới đúng node), `stop_grace_period` 30 giây cho API, 60 giây cho worker.
- Node giữ kết nối keep-alive 65 giây (dài hơn proxy) để không cắt ngang request đang qua Caddy.

## Quy tắc migration (CI kiểm từ migration `20270131…` trở đi)

`packages/db/scripts/check-migrations.mjs` báo lỗi khi migration mới:

| Vi phạm | Cách làm đúng |
|---|---|
| `ALTER TABLE` bảng lớn mà không có `SET lock_timeout` | Đầu file: `SET lock_timeout = '3s';`. Hết 3 giây chưa lấy được khoá thì migration lỗi; chạy lại lúc vắng, hệ thống không bị treo chờ khoá. |
| `CREATE INDEX` thường trên bảng lớn | Tạo `CREATE INDEX CONCURRENTLY` **riêng** (không nằm trong migration Prisma vì Prisma chạy trong transaction): chạy tay bằng `psql` ngoài giờ, rồi thêm migration `CREATE INDEX IF NOT EXISTS …` có dòng `-- allow-blocking: đã tạo CONCURRENTLY trên máy chủ ngày …`. |
| `ADD COLUMN … NOT NULL` không có `DEFAULT` | Mở rộng rồi thu hẹp (expand / contract): (1) thêm cột cho phép null; (2) bản mã mới ghi cả cột mới; (3) điền dữ liệu cũ theo lô; (4) migration sau mới đặt `NOT NULL`. |
| Đổi kiểu, đổi tên, xoá cột / bảng | Đã chặn từ Phase 24 (`-- allow-destructive: <lý do>`). Đổi tên = thêm cột mới, ghi cả hai, chuyển đọc, rồi mới bỏ cột cũ ở bản sau. |

Bảng lớn hiện tại: `audit_logs`, `gl_lines`, `gl_entries`, `folio_lines`, `folios`, `payments`, `room_nights`, `reservations`, `reservation_rooms`,
`reservation_night_rates`, `stock_moves`, `webhook_deliveries`, `user_sessions`, `attendances`, `guests` (sửa danh sách trong script khi bảng khác lớn lên).

## Cập nhật kiểu blue / green trên một máy chủ

1. Sao lưu (`deploy/backup/backup.sh`), ghi SHA-256.
2. Build image mới với tag mới; dịch vụ `migrate` chạy `prisma migrate deploy` (chỉ thêm, không phá: bản cũ vẫn chạy được với schema mới).
3. `docker compose up -d --no-deps api` (và `worker` nếu bật): container cũ nhận SIGTERM, xả request, container mới qua healthcheck.
4. Bản mã cũ phải chạy được với schema mới (luôn mở rộng trước, thu hẹp ở bản sau) để quay lui chỉ cần đổi lại image.
