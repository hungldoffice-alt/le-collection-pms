# Dự phòng khác vùng: chủ động / chờ (Phase 108)

Mục tiêu: máy chủ chính (hoặc cả khu vực đặt máy) hỏng thì PMS chạy lại ở vùng dự phòng trong **dưới 15 phút (RTO)**, mất tối đa **5 phút dữ liệu (RPO)**.
Tài liệu này bổ sung cho `docs/DISASTER_RECOVERY_RUNBOOK.md` (sự cố trên một máy: khởi động lại, khôi phục bản sao lưu, PITR).

Chưa dựng vùng dự phòng thì mục 2.4 của runbook (cài lại trên máy khác từ bản sao lưu) vẫn là cách duy nhất, RTO tính bằng giờ.

## 1. Kiến trúc

```
                 DNS (bản ghi có kiểm tra sức khoẻ, TTL 60 giây)
                   │ pms.lecollection.vn
        ┌──────────┴───────────┐
   VÙNG CHÍNH (đang phục vụ)        VÙNG DỰ PHÒNG (chờ)
   caddy, web, api, worker          (tắt; bật khi thăng cấp)
   postgres  ── WAL streaming ──▶   postgres hot standby (chỉ đọc)
   (slot dr_standby)  kênh WireGuard
   MEDIA_DIR, backups ── rclone ──▶ MEDIA_DIR, backups (2 phút / lần)
   redis (hàng đợi, khoá)           redis trống (khởi tạo lại được)
```

- **CSDL**: sao chép luồng WAL (streaming replication) qua replication slot, nên bản sao mất mạng vẫn bắt kịp khi có lại mạng. Độ trễ bình thường dưới 1 giây.
- **Ảnh, chứng từ, bản sao lưu**: dịch vụ `media-sync` (rclone) ở vùng dự phòng kéo về mỗi `DR_MEDIA_SYNC_SECONDS` (mặc định 120 giây). Ảnh tải lên trong 2 phút cuối có thể chưa có: ảnh không phải dữ liệu tiền, chụp lại được.
- **Redis**: không sao chép. Hàng đợi việc nền và khoá tự tạo lại; phiên đăng nhập dùng JWT nên vẫn hợp lệ nếu `JWT_SECRET` giống nhau.
- **Kênh mạng**: WireGuard giữa hai vùng. Không mở cổng 5432 ra Internet. Kết nối sao chép dùng `sslmode=require` và mật khẩu riêng `REPL_PASSWORD`.
- **Không hai máy cùng ghi**: chỉ một vùng phục vụ tại một thời điểm. Vùng dự phòng không chạy api / web / worker cho tới khi thăng cấp, nên không có việc nền (Night Audit, gửi email, webhook) chạy hai lần.

## 2. Ngân sách thời gian (RTO 15 phút)

| Bước | Ai | Thời gian |
|---|---|---|
| Phát hiện: giám sát báo `/api/health` lỗi 3 lần liên tiếp (1 phút / lần) | Giám sát tự động | 3 phút |
| Xác nhận sự cố là ở vùng chính (không phải mạng của khách sạn), giám đốc / IT quyết định chuyển | IT trực | 4 phút |
| `sh dr/promote.sh --yes` trên máy dự phòng: thăng cấp CSDL, bật ứng dụng | IT trực | 2 phút |
| DNS chuyển sang vùng dự phòng (tự động theo kiểm tra sức khoẻ, hoặc sửa tay) + TTL 60 giây | Tự động / IT | 2 phút |
| Kiểm tra: đăng nhập, mở một đặt phòng đang ở, ghi thử một dịch vụ rồi huỷ | Lễ tân trưởng | 3 phút |
| **Tổng** | | **14 phút** |

RPO: độ trễ sao chép đo bằng `/api/health/replication` (quản trị hệ thống) hoặc `sh /dr/lag-check.sh` trong container postgres. Trên một nửa RPO là cảnh báo, vượt RPO là lỗi.

## 3. Dựng vùng dự phòng (một lần)

1. **Máy dự phòng** ở vùng khác (nhà cung cấp hoặc tỉnh khác), cấu hình bằng hoặc gần bằng máy chính. Cài Docker như `deploy/README.md`, kéo cùng phiên bản ảnh.
2. **Kênh WireGuard** giữa hai máy (ví dụ máy chính 10.99.0.1, dự phòng 10.99.0.2).
3. **Máy chính**, trong thư mục `deploy`:
   ```
   docker compose cp dr/primary-setup.sh postgres:/tmp/primary-setup.sh
   docker compose exec -T -e REPL_PASSWORD=<mật khẩu sao chép> postgres sh /tmp/primary-setup.sh
   ```
   Script tạo vai trò `lcpms_repl` và slot `dr_standby`, rồi in dòng `pg_hba.conf` cần thêm. Quản trị tự thêm dòng đó và cho postgres đọc lại cấu hình; script không tự sửa `pg_hba.conf` hay tường lửa.
4. **Máy dự phòng**: chép `deploy/.env` của máy chính (giữ nguyên `POSTGRES_PASSWORD`, `JWT_SECRET`, `REDIS_PASSWORD`, `TOTP_ENC_KEY`, khoá webhook), thêm:
   ```
   DR_PRIMARY_HOST=10.99.0.1
   REPL_PASSWORD=<mật khẩu sao chép>
   DR_MEDIA_REMOTE=primary:/srv/lcpms/deploy/media
   DR_BACKUP_REMOTE=primary:/srv/lcpms/deploy/backups
   ```
   Tạo `deploy/dr/rclone.conf` (remote `primary` kiểu `sftp` qua địa chỉ WireGuard, khoá SSH chỉ đọc). Tệp này có thông tin đăng nhập: không đưa vào git.
5. Khởi động phần chờ: `docker compose -f docker-compose.yml -f dr/docker-compose.dr.yml up -d postgres redis media-sync`. Lần đầu postgres tự sao bản gốc từ máy chính.
6. Kiểm tra trên máy chính: `/api/health/replication` báo `role: primary`, có một bản sao `dr_standby`, `status: OK`.
7. **DNS**: bản ghi chính trỏ vùng chính, bản ghi dự phòng trỏ vùng dự phòng, kiểm tra sức khoẻ HTTPS `GET /api/health` mỗi 30–60 giây, TTL 60 giây (Cloudflare Load Balancing, Route 53 failover hoặc dịch vụ tương đương). Không bật tự chuyển ngược (failback tự động).
8. **Webhook ngân hàng** (SePay / Casso) và cổng thanh toán: khai báo theo tên miền, không theo địa chỉ IP, để đổi DNS là đủ.

## 4. Chuyển sang vùng dự phòng (thăng cấp)

Chỉ làm khi vùng chính không phục vụ được và không khôi phục được trong 15 phút. Cần giám đốc hoặc người được uỷ quyền đồng ý; ghi vào sổ sự cố.

1. **Chặn vùng chính ghi tiếp** (tránh hai máy chính): nếu còn truy cập được máy chính, `docker compose stop api web worker caddy`. Không truy cập được thì bước 3 (DNS) là chốt chặn, và khi máy chính sống lại **không** được khởi động ứng dụng ở đó (mục 6).
2. Trên máy dự phòng, thư mục `deploy`: `sh dr/promote.sh` (gõ `THANG CAP` để xác nhận). Script in thời điểm giao dịch cuối đã nhận, thăng cấp CSDL, bật ứng dụng, chờ `/api/health` lên.
3. **DNS**: kiểm tra bản ghi đã trỏ vùng dự phòng (tự động), nếu chưa thì sửa tay.
4. Kiểm tra (lễ tân trưởng): đăng nhập, mở danh sách khách đang ở, mở một folio, ghi thử một dịch vụ rồi huỷ. Kế toán xem số dư két ca.
5. **Dữ liệu sau giao dịch cuối**: so với sổ sự cố, nhập lại các thao tác sau thời điểm script đã in (runbook mục 5).
6. Báo các cơ sở: đã chạy ở vùng dự phòng, ảnh tải lên trong vài phút cuối có thể thiếu.
7. Bật lại sao lưu ở vùng mới: dịch vụ `backup` đã chạy theo profile `app`. Chạy `base-backup.sh` nếu dùng PITR.

## 5. Theo dõi hằng ngày

- `/api/health/replication` (quản trị hệ thống): `status` OK / WARN / BREACH, độ trễ từng bản sao, dung lượng WAL slot đang giữ (`retained_mb`).
- Slot không hoạt động lâu (máy dự phòng tắt) làm WAL dồn trên máy chính và có thể đầy đĩa: theo dõi `retained_mb`, xử lý trong ngày.
- Tệp `MEDIA_DIR/.dr-sync-ok` trên máy dự phòng ghi giờ đồng bộ ảnh gần nhất.

## 6. Quay về vùng chính (failback)

Không có tự động. Làm vào giờ thấp điểm, sau khi vùng chính đã sửa xong:

1. Máy chính cũ **không** được chạy ứng dụng với dữ liệu cũ của nó (đã lệch). Dừng toàn bộ: `docker compose down`.
2. Dựng lại máy chính cũ thành bản sao của máy đang phục vụ: giữ volume cũ làm bản lưu (đổi tên, không xoá), chạy postgres với `dr/docker-compose.dr.yml` và `DR_PRIMARY_HOST` trỏ máy đang phục vụ (đã chạy `primary-setup.sh` trên máy đó). Chờ độ trễ về 0.
3. Đặt lịch dừng 10 phút, báo các cơ sở. Làm mục 4 theo chiều ngược lại (thăng cấp máy cũ, chuyển DNS).
4. Dựng lại máy dự phòng làm bản sao như mục 3, bước 5.

## 7. Diễn tập (hằng quý)

Diễn tập trên máy thử hoặc một vùng dự phòng riêng cho diễn tập, không chuyển DNS của hệ thống thật:

1. Đo độ trễ (`lag-check.sh`) trước khi bắt đầu.
2. Ngắt mạng vùng chính giả lập (chặn trong kênh WireGuard của máy thử), bấm giờ.
3. Thăng cấp máy thử bằng `promote.sh --yes`, kiểm tra như mục 4 bước 4.
4. Ghi: thời gian từ lúc ngắt tới lúc đăng nhập được (RTO), giao dịch cuối so với lúc ngắt (RPO), các bước vướng.
5. Dựng lại bản sao (mục 6) và xoá máy thử.

| Ngày | Người | RTO đo được | RPO đo được | Đạt? | Ghi chú |
|---|---|---|---|---|---|
