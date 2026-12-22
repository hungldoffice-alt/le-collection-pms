# Cài máy chủ chạy thử trên máy Windows (Docker Desktop)

Bộ cài chạy toàn bộ PMS trong Docker:

- PostgreSQL 16 và Redis.
- API, web, và MCP server (tuỳ chọn, cho OpenClaw).
- Cổng vào Caddy: nhân viên mở `http://<IP máy>`.
- Sao lưu CSDL tự động mỗi đêm.

Máy này phải bật liên tục khi nhân viên dùng. Trong mạng nội bộ, ai cùng mạng (dây hoặc Wi-Fi) với máy đều vào được.

## 1. Chuẩn bị (làm một lần)

1. **Docker Desktop** (https://www.docker.com/products/docker-desktop/)
   - Cài bản cho Windows, chọn chạy bằng WSL 2. Khởi động lại máy nếu được hỏi.
   - Vào Settings → General, bật "Start Docker Desktop when you sign in to your computer".
2. **Git for Windows** (https://git-scm.com/download/win): cài với tuỳ chọn mặc định.
3. **Không cho máy ngủ**
   - Vào Settings → System → Power, đặt Sleep "Never" khi cắm điện.
   - Docker Desktop chỉ chạy khi đã đăng nhập Windows. Sau khi máy khởi động lại, cần đăng nhập để PMS chạy lại.
4. **Cố định IP của máy**
   - Mở PowerShell, gõ `ipconfig` và ghi lại IPv4 Address, ví dụ `192.168.1.10`.
   - Nhờ người quản lý mạng "cố định IP" (DHCP reservation) cho máy này trên router, để địa chỉ không đổi.

## 2. Lấy mã nguồn

Mở PowerShell:

```powershell
cd C:\
git clone https://github.com/hungldoffice-alt/le-collection-pms.git LeCollectionPMS
cd C:\LeCollectionPMS\deploy
copy .env.example .env
notepad .env
```

Điền các dòng sau trong `.env`:

| Biến | Điền gì |
|---|---|
| `POSTGRES_PASSWORD` | chuỗi ngẫu nhiên, chỉ chữ và số |
| `JWT_SECRET` | chuỗi ngẫu nhiên từ 32 ký tự |
| `SEED_ADMIN_PASSWORD` | mật khẩu tài khoản `admin` lần đầu |
| `PUBLIC_WEB_URL` | `http://<IP máy>`, ví dụ `http://192.168.1.10` |
| `BACKUP_DIR` | thư mục sao lưu, nên nằm trong OneDrive, ví dụ `C:/Users/HungLD/OneDrive/LeCollection-SaoLuu` (dùng dấu `/`) |

Sinh chuỗi ngẫu nhiên trong PowerShell:

```powershell
-join ((48..57)+(97..122) | Get-Random -Count 40 | % {[char]$_})
```

## 3. Chạy lần đầu

```powershell
cd C:\LeCollectionPMS\deploy
docker compose up -d --build
```

Lần đầu mất khoảng 5–10 phút (tải và dựng ứng dụng). Sau đó:

```powershell
docker compose run --rm migrate node_modules/.bin/tsx prisma/seed.ts   # tạo 5 cơ sở, loại phòng, tài khoản admin
docker compose run --rm migrate node_modules/.bin/tsx prisma/import-astacloud.ts   # phòng, hạng phòng, giá thật của Le Boutique và Le Garden
docker compose run --rm -v ${PWD}/import:/import migrate node_modules/.bin/tsx prisma/import-astacloud-bookings.ts /import/astacloud-bookings.tsv   # đặt phòng + khách (file deploy\import, không đưa vào git)
docker compose ps                                                      # các dịch vụ đều "Up"
```

Đồng bộ lại đặt phòng từ ASTA (một chiều ASTA -> PMS, ASTA chỉ đọc; chạy lại bao nhiêu lần cũng được). File xuất `asta-export.json` lấy từ trình duyệt đang đăng nhập ASTA, để trong `deploy\import` (không đưa vào git):

```powershell
docker compose run --rm -v ${PWD}/import:/import migrate node_modules/.bin/tsx prisma/sync-astacloud.ts /import/asta-export.json           # chạy thử: chỉ in sẽ đổi gì
docker compose run --rm -v ${PWD}/import:/import migrate node_modules/.bin/tsx prisma/sync-astacloud.ts /import/asta-export.json --apply   # ghi (sao lưu trước)
```

Mở tường lửa cho máy khác trong mạng vào được. Chạy PowerShell **Run as administrator**:

```powershell
New-NetFirewallRule -DisplayName "Le Collection PMS" -Direction Inbound -Protocol TCP -LocalPort 80 -Action Allow -Profile Private
```

Kiểm tra: trên máy này mở http://localhost; trên điện thoại cùng Wi-Fi mở `http://<IP máy>`. Đăng nhập `admin` bằng mật khẩu đã đặt, rồi **đổi mật khẩu ngay**.

Cổng 80 đã có chương trình khác dùng (IIS, Skype…)? Đặt `HTTP_PORT=8080` trong `.env`, sửa `PUBLIC_WEB_URL=http://<IP>:8080`, mở tường lửa cổng 8080, rồi chạy lại `docker compose up -d`.

## 4. Vận hành hằng ngày

| Việc | Lệnh (trong `C:\LeCollectionPMS\deploy`) |
|---|---|
| Xem trạng thái | `docker compose ps` |
| Xem nhật ký lỗi API | `docker compose logs --tail 100 api` |
| Khởi động lại | `docker compose restart` |
| Tắt hẳn | `docker compose down` (dữ liệu vẫn giữ) |
| Cập nhật bản mới | `git pull` rồi `docker compose up -d --build` (migration tự chạy) |

Container tự bật lại khi Docker Desktop khởi động. Không dùng `docker compose down -v`: lệnh này **xoá toàn bộ dữ liệu**.

## 5. Sao lưu và khôi phục

- Mỗi ngày sau `BACKUP_HOUR` giờ (mặc định 2 giờ sáng), hệ thống ghi một file `lcpms-YYYYMMDD-HHMM.dump` vào `BACKUP_DIR`.
- Mỗi bản có file `.sha256` đi kèm và được kiểm tra đọc được (`pg_restore --list`). Bản hỏng bị bỏ, không ghi đè bản cũ.
- File cũ hơn `BACKUP_KEEP_DAYS` ngày (mặc định 30) bị xoá.
- Đặt `BACKUP_DIR` trong OneDrive hoặc Google Drive để có bản ngoài máy, phòng khi ổ cứng hỏng.
- Bản thứ ba **đã mã hoá** ra ngoài máy (S3, OneDrive, ổ ngoài) và cảnh báo khi sao lưu lỗi / quá hạn: `docs/BACKUP_3-2-1.md`. Trạng thái xem ở Quản trị > Sức khoẻ kết nối.

Sao lưu ngay, ví dụ trước khi cập nhật:

```powershell
docker compose exec backup sh /scripts/backup.sh now
```

Khôi phục (ghi đè toàn bộ dữ liệu hiện tại bằng bản sao lưu):

```powershell
docker compose stop api web
docker compose exec backup sh /scripts/restore.sh /backups/lcpms-20261208-0200.dump
docker compose start api web
```

Trước khi khôi phục, kiểm tra mã: `restore.sh` tự so file `.sha256` nếu có và dừng khi sai.

**Diễn tập khôi phục hằng tháng** (không đụng dữ liệu đang chạy): nạp bản mới nhất vào một CSDL tạm, đếm số dòng các bảng chính, rồi xoá CSDL tạm.

```powershell
docker compose exec backup sh /scripts/verify-restore.sh
```

Kết quả "Diễn tập khôi phục OK" cùng số dòng phòng, khách, đặt phòng, folio, bút toán. Ghi lại ngày diễn tập vào sổ vận hành.

### Khôi phục theo thời điểm (PITR, Phase 60, mặc định tắt)

Bản sao lưu hằng ngày có thể mất tới một ngày dữ liệu. Bật lưu WAL liên tục để khôi phục đến bất kỳ phút nào, mất tối đa khoảng 4 phút:

1. Trong `deploy/.env`: `PG_ARCHIVE_MODE=on`, `WAL_ARCHIVE_DIR=C:/Users/<tên>/OneDrive/LeCollection-WAL` (thư mục ngoài máy, dấu `/`).
2. `docker compose up -d` (postgres khởi động lại một lần).
3. Tạo bản gốc ngay và mỗi tuần (Task Scheduler của Windows, chủ nhật 3 giờ sáng):
   ```powershell
   docker compose exec -T postgres sh /scripts/base-backup.sh
   ```
   Giữ `PITR_KEEP_BASE` bản (mặc định 4), tự dọn WAL cũ hơn bản gốc cũ nhất. Container `backup` ghi cảnh báo vào log nếu quá 8 ngày chưa có bản gốc hoặc 15 phút không có WAL mới.

Trên Linux cần cho postgres ghi được thư mục WAL: `sudo chown 999:999 <WAL_ARCHIVE_DIR>`. Nếu thư mục WAL đầy hoặc mất, PostgreSQL giữ WAL trong ổ của nó và thử lại (không mất dữ liệu nhưng ổ đầy dần): theo dõi cảnh báo.

**Diễn tập khôi phục trong container tạm** (không mở cổng, không nối mạng, tự xoá; chạy trong thư mục `deploy/`, Windows dùng Git Bash):

```bash
bash scripts/verify-backup-sandbox.sh                                   # bản pg_dump mới nhất
bash scripts/verify-backup-sandbox.sh --pitr                            # bản gốc mới nhất + toàn bộ WAL
bash scripts/verify-backup-sandbox.sh --pitr --target "2026-12-12 15:30:00+07"
```

Kiểm tra số dòng các bảng chính, migration không dở dang, mọi bút toán cân Nợ / Có, không có đêm phòng trùng. Khôi phục thật đến một thời điểm làm theo `docs/DISASTER_RECOVERY_RUNBOOK.md` mục 2.5.

Kiểm tra hệ thống còn sống: mở `https://<địa chỉ>/api/health` (trả `status: ok`, CSDL và Redis). `docker compose ps` hiện `healthy` cho api, web, mcp.

## 6. HTTPS và giới hạn khi chạy trong mạng nội bộ

Vận hành thật phải có HTTPS: trên http mật khẩu và số CCCD đi qua Wi-Fi dạng chữ thường, và trình duyệt chặn camera trực tiếp
(quét CCCD, quay video kiểm phòng). Trong mạng nội bộ, đặt `SITE_ADDRESS=<IP máy>` để Caddy dùng chứng chỉ nội bộ, rồi cài chứng
chỉ gốc (`https://<IP máy>/lc-root-ca.crt`) một lần lên từng máy. Các bước đầy đủ, cả cách dùng tên miền thật: `docs/HTTPS.md`.


Chỉ thiết bị cùng mạng với máy này vào được PMS. Các tính năng sau cần địa chỉ Internet công khai, chưa dùng được ở chế độ này:

- Nhân viên ở cơ sở khác, hoặc khách quét QR bằng 4G.
- Webhook ngân hàng (SePay/Casso) tự gạch nợ VietQR.
- Liên kết hoá đơn và khảo sát gửi cho khách qua email, Zalo.

Khi cần, có hai cách, không phải cài lại:

1. **Cloudflare Tunnel** (miễn phí, cần một tên miền)
   - Cài `cloudflared` trên máy này và trỏ `pms.<tên miền>` về `http://localhost:80`.
   - Trong `.env`, đặt `PUBLIC_WEB_URL=https://pms.<tên miền>` và `COOKIE_SECURE=1`.
2. **Chuyển lên VPS**
   - Dùng đúng bộ cài này. Đặt `SITE_ADDRESS=pms.<tên miền>`, Caddy tự lấy chứng chỉ HTTPS.
   - Chuyển dữ liệu bằng cách sao lưu ở máy này và khôi phục trên VPS.

## 7. OpenClaw (tuỳ chọn)

Tạo tài khoản vai trò VIEWER (ví dụ `openclaw`) trong PMS. Trong `.env`, điền:

- `MCP_PMS_PASSWORD`: mật khẩu của tài khoản đó.
- `MCP_HTTP_TOKEN`: chuỗi ngẫu nhiên từ 24 ký tự.

Sau đó chạy:

```powershell
docker compose --profile ai up -d
openclaw mcp add le-collection-pms --url http://127.0.0.1:4100/mcp --transport streamable-http
```

Cổng 4100 chỉ mở cho chính máy này.

## 8. Bản demo đào tạo (tuỳ chọn)

Bản PMS thứ hai với CSDL riêng và dữ liệu mẫu để nhân viên tập, tên miền phụ riêng, tự làm mới mỗi đêm: xem [demo/README.md](demo/README.md).
