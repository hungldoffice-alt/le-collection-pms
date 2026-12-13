# Sao lưu 3-2-1

Quy tắc 3-2-1: **3** bản dữ liệu, trên **2** loại lưu trữ khác nhau, **1** bản ở ngoài cơ sở. PMS đạt quy tắc này khi bật đủ ba phần dưới đây.

| Bản | Gồm | Ở đâu | Bật bằng |
| --- | --- | --- | --- |
| 1. CSDL đang chạy | Dữ liệu gốc | Ổ của máy chủ | Có sẵn |
| 2. Bản sao lưu trên máy | Dump hằng ngày (giữ 30 ngày), kho ảnh, WAL cho PITR | `BACKUP_DIR`, `WAL_ARCHIVE_DIR` | Có sẵn; PITR: `PG_ARCHIVE_MODE=on` |
| 3. Bản ngoài máy, mã hoá | Bản 2 chép ra ngoài mỗi giờ (giữ 90 ngày) | Kho đám mây (S3, OneDrive, Google Drive…) hoặc ổ ngoài | Container `offsite` |

Mục tiêu khi bật đủ: mất tối đa khoảng 4 phút dữ liệu (WAL đẩy mỗi 240 giây), và vẫn khôi phục được khi máy chủ hỏng hẳn hoặc mất cắp.

## Bước 1: bật PITR

Làm theo `deploy/README.md` mục 5, phần "Khôi phục theo thời điểm". Tóm tắt:

1. `deploy/.env`: `PG_ARCHIVE_MODE=on`, `WAL_ARCHIVE_DIR=<thư mục>`.
2. `docker compose up -d` (postgres khởi động lại một lần).
3. Tạo bản gốc ngay, rồi đặt Task Scheduler chạy hằng tuần: `docker compose exec -T postgres sh /scripts/base-backup.sh`.

## Bước 2: bản sao thứ ba, mã hoá, ra ngoài máy

Container `offsite` dùng rclone, chép `BACKUP_DIR` và `WAL_ARCHIVE_DIR` lên một remote **kiểu crypt**. Remote kiểu crypt mã hoá cả tên
tệp và nội dung bằng mật khẩu riêng trước khi gửi đi, nên nhà cung cấp lưu trữ không đọc được. Nếu remote không phải kiểu crypt,
container từ chối chép và báo lỗi.

1. Tạo cấu hình rclone (một lần, trên máy chủ, trong thư mục `deploy/`):

   ```powershell
   mkdir offsite
   docker run --rm -it -v ${PWD}/offsite:/config/rclone rclone/rclone:1.71 config
   ```

   - Tạo remote lưu trữ, ví dụ tên `kho`: chọn S3 (AWS, Cloudflare R2, Wasabi…), OneDrive, Google Drive, hoặc `local` nếu dùng ổ ngoài.
   - Tạo remote thứ hai tên `lcpms-crypt`, kiểu **crypt**, `remote = kho:le-collection-backup`, đặt **mật khẩu** và **salt (password2)**.
   - Cấu hình nằm ở `deploy/offsite/rclone.conf` (đã chặn khỏi git).
2. **Cất mật khẩu crypt ngoài máy chủ** (trình quản lý mật khẩu, két), cùng chỗ với `GUEST_PII_ENC_KEY`. Mất mật khẩu thì bản ngoài máy không giải mã được.
3. `deploy/.env`: `OFFSITE_REMOTE=lcpms-crypt:`
4. Chạy thử một lần, rồi bật chạy nền:

   ```powershell
   docker compose run --rm offsite now
   docker compose --profile offsite up -d
   ```

5. Kiểm tra: `docker compose run --rm --entrypoint rclone offsite ls lcpms-crypt:dumps` liệt kê các tệp `lcpms-*.dump` (tên đã giải mã).

Bản ngoài máy chỉ được thêm vào và tự xoá bản cũ hơn `OFFSITE_KEEP_DAYS` (mặc định 90 ngày). Xoá tệp trên máy không xoá bản ngoài máy.

## Giám sát và cảnh báo

Container `backup` và `offsite` ghi trạng thái vào `BACKUP_DIR/.status/` (`backup.json`, `pitr.json`, `offsite.json`). API đọc thư mục này
(gắn chỉ đọc vào `/app/backup-status`), hiện ở **Quản trị > Sức khoẻ kết nối > Sao lưu 3-2-1**, và kiểm tra mỗi phút.

| Việc | Lỗi khi | Nhắc khi |
| --- | --- | --- |
| Sao lưu hằng ngày | pg_dump lỗi, bản không đọc được, hoặc cũ hơn `BACKUP_MAX_AGE_HOURS` (26 giờ) | Chưa có trạng thái |
| PITR | Không có bản gốc trong 8 ngày, hoặc không có WAL mới trong 15 phút | PITR đang tắt, hoặc container backup ngừng ghi |
| Bản ngoài máy | rclone lỗi, remote không mã hoá, hoặc cũ hơn `OFFSITE_MAX_AGE_HOURS` (3 giờ) | Chưa bật |

Khi có **Lỗi**, PMS tạo cảnh báo bảo mật `BACKUP_FAILURE` (mức nghiêm trọng), báo ngay trên màn hình cho mọi quản trị, và gửi tới
`ALERT_WEBHOOK_URL` nếu đã đặt. Mỗi việc báo tối đa một lần mỗi ngày. **Nhắc** chỉ hiện trên trang, không gửi cảnh báo.

## Diễn tập khôi phục

Mỗi tháng một lần, ghi kết quả vào sổ vận hành:

1. Từ bản trên máy: `docker compose exec backup sh /scripts/verify-restore.sh`, hoặc trong container cách ly `bash scripts/verify-backup-sandbox.sh --pitr`.
2. Từ bản ngoài máy (giả lập máy chủ hỏng hẳn): tải bản mới nhất về một thư mục tạm rồi diễn tập trên đó.

   ```powershell
   docker compose run --rm --entrypoint rclone -v ${PWD}/restore-test:/restore-test offsite copy lcpms-crypt:dumps /restore-test --max-age 2d
   ```

   Dùng `verify-backup-sandbox.sh` với tệp vừa tải. Cần cả `GUEST_PII_ENC_KEY` để đọc được số giấy tờ của khách sau khi khôi phục.
3. Bấm giờ từ lúc bắt đầu tới khi PMS chạy lại: đó là RTO thực tế, so với mục tiêu trong tài liệu kiến trúc.
