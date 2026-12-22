# Cài PMS + website lên máy chủ Internet (VPS Linux)

Dùng cho go-live trên VPS (iNET, Ubuntu 22.04 / 24.04). Cùng bộ Docker như máy nội bộ (`deploy/README.md`), thêm:
tên miền thật + HTTPS tự động, chỉ mở cổng 22/80/443, bắt buộc đăng nhập 2 lớp cho quản trị / quản lý / kế toán,
PITR, bản sao lưu ngoài máy đã mã hoá, webhook ngân hàng gọi được từ Internet.

Cấu hình đề nghị: 4 vCPU, 8 GB RAM trở lên, 160 GB SSD. Máy 4 GB vẫn chạy được nhưng dựng ứng dụng chậm (cài thêm swap, bước 2 tự làm).

| Tệp | Việc |
| --- | --- |
| `cai-may-chu.sh` | chuẩn bị Ubuntu: Docker, tường lửa, fail2ban, swap, giờ VN, cập nhật tự động, lịch PITR / diễn tập |
| `chuan-bi-env.sh` | tạo `deploy/.env` cho máy chủ (mang khoá từ máy cũ, sinh khoá còn thiếu, tên miền, https, 2 lớp) |
| `nhap-du-lieu.sh` | nạp CSDL go-live + ảnh vào máy chủ mới, bật toàn bộ |
| `kiem-tra.sh` | kiểm tra sau khi cài / cập nhật: dịch vụ, https, cổng, bảo mật, sao lưu |
| `../docker-compose.server.yml` | lớp phủ compose cho máy chủ (chỉ 80/443, cookie Secure) |
| `../golive/` | dựng CSDL go-live sạch trên máy cũ (`../golive/README.md`) |

## 1. Những thứ cần có trước

- IP công khai của VPS và mật khẩu root (email bàn giao của iNET). **Không gửi mật khẩu qua chat.**
- Quyền sửa DNS của `lecollection.vn`.
- Tệp `.env` của máy cũ (chứa khoá mã hoá dữ liệu khách) và tệp `lcpms-golive-*.dump` dựng theo `deploy/golive/README.md`.

## 2. Đăng nhập bằng khoá SSH, chuẩn bị máy

Trên máy Windows quản trị (PowerShell), tạo khoá một lần rồi đưa lên VPS (lệnh hỏi mật khẩu root **một lần**):

```powershell
if (!(Test-Path ~/.ssh/id_ed25519)) { ssh-keygen -t ed25519 -N '""' -f "$HOME/.ssh/id_ed25519" }
# Nếu nhà cung cấp đổi cổng SSH (iNET có thể không dùng 22), thêm `-p <cổng>` cho ssh và `-P <cổng>` cho scp ở mọi lệnh dưới đây.
type $HOME\.ssh\id_ed25519.pub | ssh root@<IP> "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
ssh root@<IP> "echo đã vào bằng khoá"
```

Trên VPS (`ssh root@<IP>`):

```bash
curl -fsSL https://raw.githubusercontent.com/hungldoffice-alt/le-collection-pms/main/deploy/server/cai-may-chu.sh -o cai-may-chu.sh   # kho riêng tư: chép tệp bằng scp thay thế
bash cai-may-chu.sh --tat-mat-khau
```

Kho mã nguồn là riêng tư nên `curl` trên không tải được nếu chưa có quyền; khi đó chép tệp từ máy Windows:
`scp C:\LeCollectionPMS\deploy\server\cai-may-chu.sh root@<IP>:/root/`.

## 3. Lấy mã nguồn (khoá triển khai chỉ đọc)

```bash
ssh-keygen -t ed25519 -N '' -f /root/.ssh/lcpms_deploy -C lcpms-vps
cat /root/.ssh/lcpms_deploy.pub
```

GitHub → kho `le-collection-pms` → Settings → Deploy keys → Add deploy key: dán khoá trên, **không** tích "Allow write access".

```bash
printf 'Host github.com\n  IdentityFile /root/.ssh/lcpms_deploy\n  IdentitiesOnly yes\n' >> /root/.ssh/config
git clone git@github.com:hungldoffice-alt/le-collection-pms.git /srv/lcpms
cd /srv/lcpms && git log --oneline -1
```

## 4. Tệp cấu hình `.env`

Chép `.env` của máy cũ sang (một lần, xoá sau khi dùng): `scp C:\LeCollectionPMS\deploy\.env root@<IP>:/srv/lcpms-data/import/env-cu.env`

```bash
cd /srv/lcpms
bash deploy/server/chuan-bi-env.sh --pms pms.lecollection.vn --site lecollection.vn --tu /srv/lcpms-data/import/env-cu.env
shred -u /srv/lcpms-data/import/env-cu.env
```

Kịch bản giữ nguyên mọi khoá cũ (bắt buộc để đọc được số giấy tờ khách và mã đăng nhập 2 lớp đã bật), sinh khoá còn trống,
đặt tên miền, https, thư mục `/srv/lcpms-data`, PITR, `MFA_ENFORCE_ROLES=ADMIN,MANAGER,ACCOUNTANT`.
**Chép `GUEST_PII_ENC_KEY`, `TOTP_ENC_KEY`, `JWT_SECRET` vào trình quản lý mật khẩu** (lệnh xem in ở cuối), không để cạnh bản sao lưu.

## 5. Trỏ tên miền

Tại nơi quản lý DNS `lecollection.vn`, tạo bản ghi A (TTL 300) về IP VPS:

| Tên | Trỏ về |
| --- | --- |
| `pms` | IP VPS |
| `@` (lecollection.vn) | IP VPS |
| `www` | IP VPS |
| `demo.pms` (nếu dùng bản đào tạo) | IP VPS |

Kiểm tra: `getent hosts pms.lecollection.vn` trên VPS ra đúng IP. Caddy chỉ lấy được chứng chỉ khi DNS đã trỏ đúng.

## 6. Nạp dữ liệu go-live, bật hệ thống

Trên máy cũ dựng `lcpms-golive-*.dump` theo `deploy/golive/README.md`, rồi chép sang (cùng tệp ảnh trong `BACKUP_DIR`):

```powershell
scp <BACKUP_DIR>\lcpms-golive-<giờ>.dump* <BACKUP_DIR>\lcpms-media-<giờ>.tar.gz* <BACKUP_DIR>\lcpms-site-media-<giờ>.tar.gz* root@<IP>:/srv/lcpms-data/import/
```

```bash
cd /srv/lcpms
bash deploy/server/nhap-du-lieu.sh /srv/lcpms-data/import/lcpms-golive-<giờ>.dump \
  /srv/lcpms-data/import/lcpms-media-<giờ>.tar.gz /srv/lcpms-data/import/lcpms-site-media-<giờ>.tar.gz
docker compose exec -T postgres sh /scripts/base-backup.sh      # bản gốc PITR đầu tiên
docker compose exec backup sh /scripts/backup.sh now           # bản sao lưu đầu tiên
```

## 7. Kiểm tra

```bash
bash deploy/server/kiem-tra.sh
```

Phải "0 lỗi" trừ mục bản sao ngoài máy (bước 8). Rồi đăng nhập `https://pms.lecollection.vn` bằng tài khoản quản trị:
hệ thống bắt bật đăng nhập 2 lớp (ứng dụng Google Authenticator / Microsoft Authenticator), **cất mã khôi phục**.
Mở thử một đặt phòng, folio, quét CCCD bằng camera (cần https), `https://lecollection.vn/vi`, trang quản trị website.

## 8. Việc sau khi chạy

1. **Bản sao ngoài máy, mã hoá** (`docs/BACKUP_3-2-1.md` bước 2), trên VPS:
   ```bash
   cd /srv/lcpms/deploy && mkdir -p offsite
   docker run --rm -it -v $PWD/offsite:/config/rclone rclone/rclone:1.71 config   # remote kho (Google Drive / OneDrive / R2) + remote crypt "lcpms-crypt"
   echo 'OFFSITE_REMOTE=lcpms-crypt:' >> .env && sed -i 's/^COMPOSE_PROFILES=site$/COMPOSE_PROFILES=site,offsite/' .env
   docker compose run --rm offsite now && docker compose up -d
   ```
   Cất mật khẩu crypt cùng chỗ với `GUEST_PII_ENC_KEY`, **không** trong kho đó.
2. **Webhook ngân hàng**: tạo tài khoản SePay (hoặc Casso), liên kết VCB 3213038999 / BIDV 8605308999, đặt URL
   `https://pms.lecollection.vn/api/webhooks/sepay` (Casso: `/api/webhooks/casso`), điền `SEPAY_WEBHOOK_API_KEY` (hoặc `CASSO_WEBHOOK_SECRET`) trong `.env`,
   `docker compose up -d api`, rồi bật hai tài khoản nhận tiền trong PMS (Quản trị → Tài khoản nhận tiền).
3. `SMTP_URL`, `MAIL_FROM` (email hoá đơn, khảo sát), `ALERT_WEBHOOK_URL` (cảnh báo), VNPT hoá đơn điện tử: điền trong `.env`, `docker compose up -d api`.
4. Theo dõi từ ngoài: tạo kiểm tra miễn phí (vd UptimeRobot) gọi `https://pms.lecollection.vn/api/health` mỗi 5 phút.

## 9. Bật HSTS (sau 1–2 ngày chạy ổn bằng https)

`sed -i 's/^HSTS_MAX_AGE=.*/HSTS_MAX_AGE=31536000/' .env && docker compose up -d caddy`

## Cập nhật bản mới

```bash
cd /srv/lcpms/deploy
docker compose exec backup sh /scripts/backup.sh now
git -C .. pull --ff-only
sed -i "s/^APP_VERSION=.*/APP_VERSION=$(git -C .. rev-parse --short HEAD)/" .env
docker compose up -d --build        # migration tự chạy trước API
bash server/kiem-tra.sh
```

Gián đoạn khoảng 20–60 giây khi API khởi động lại. Không dùng `docker compose down -v` (xoá dữ liệu).

## Chạy chung với một Caddy khác trên cùng VPS

Khi cổng 80/443 đã do Caddy hệ thống của dịch vụ khác giữ (vd VPS iNET đang chạy Homia):

1. `deploy/docker-compose.local.yml` (không đưa vào git) đổi cổng caddy của PMS: `ports: !override ["127.0.0.1:8088:80"]`, rồi thêm tệp vào `COMPOSE_FILE` trong `.env`.
2. `.env`: `SITE_ADDRESS="http://pms.lecollection.vn"`, `WEBSITE_ADDRESS="http://lecollection.vn, http://www.lecollection.vn"`, `CADDY_TRUSTED_PROXIES=private_ranges`. Giữ `PUBLIC_WEB_URL`, `SITE_URL` là https, `COOKIE_SECURE=1`.
3. Caddy hệ thống thêm khối `pms.lecollection.vn, lecollection.vn, www.lecollection.vn { reverse_proxy 127.0.0.1:8088 }`, rồi `caddy validate` và `systemctl reload caddy`.

Caddy hệ thống lo https. Caddy của PMS tin IP khách do Caddy hệ thống gửi, và chuyển đúng một IP thật cho API.
