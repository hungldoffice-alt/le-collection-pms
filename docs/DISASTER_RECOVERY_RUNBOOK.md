# Sổ tay xử lý sự cố và khôi phục (Phase 28)

Dùng khi PMS ngừng hoạt động hoặc dữ liệu hỏng. Làm theo thứ tự. Mỗi bước có người chịu trách nhiệm và cách kiểm tra.
Mọi lệnh chạy trong thư mục `deploy` trên máy chủ (ví dụ `C:\LeCollectionPMS\deploy`).

## 0. Trong lúc PMS ngừng: lễ tân làm việc bằng bản dự phòng

- Hệ thống tự ghi **bản dự phòng lễ tân** mỗi 4 giờ cho từng cơ sở có phòng: khách đang ở và số dư folio, khách đến / đi trong 48 giờ, sơ đồ trạng thái phòng.
  - Tệp HTML ở thư mục `deploy/contingency` (hoặc `CONTINGENCY_DIR`), tên `contingency-<cơ sở>-<yyyymmddThhmm>.html` (giờ UTC). Mở bằng trình duyệt, không cần mạng, in được.
  - Chỉ giữ 48 giờ (`CONTINGENCY_RETENTION_HOURS`). Tệp có dữ liệu cá nhân của khách: quyền chỉ chủ tệp đọc, không chép ra USB / gửi Zalo.
  - Khi PMS còn chạy, lễ tân trưởng có thể tải bản mới nhất: `GET /api/properties/<cơ sở>/contingency` (HTML) hoặc `?format=json`. Mỗi lần tải có ghi nhật ký `contingency.view`.
- Khuyến nghị: ca đêm in bản lúc 0 giờ và để ở quầy.
- Trong lúc ngừng, ghi tay vào **sổ sự cố** (mẫu ở mục 6): nhận phòng, trả phòng, đổi phòng, thu tiền (số tiền, hình thức, số chứng từ), phát sinh dịch vụ.

## 1. Xác định sự cố (5 phút)

1. Mở `https://<địa chỉ>/api/health`. Trả `status: ok` thì API và CSDL, Redis đều sống; lỗi nằm ở web hoặc mạng.
2. `docker compose ps`: dịch vụ nào không `healthy`.
3. `docker compose logs --tail 200 api` (và `postgres`, `redis`).
4. Ghi giờ bắt đầu sự cố vào sổ sự cố.

| Triệu chứng | Đi tới |
|---|---|
| `postgres` không lên, hoặc health báo `db` lỗi | Mục 2 |
| `redis` lỗi, đăng nhập / chống bấm hai lần lỗi | Mục 3 |
| API chạy nhưng thiếu tiền chuyển khoản | Mục 4 |
| Dữ liệu sai do thao tác nhầm | Mục 2.3 (khôi phục bản sao lưu), chỉ khi GM duyệt |

## 2. CSDL (PostgreSQL)

### 2.1 Khởi động lại

```
docker compose restart postgres
docker compose logs --tail 100 postgres
```
Nếu lên lại: `docker compose restart api web`, kiểm tra `/api/health`.

### 2.2 Đĩa đầy

`docker system df` và dung lượng ổ chứa `pgdata` / `backups`. Xoá bản sao lưu cũ **ngoài hạn giữ** (không xoá bản mới nhất), rồi khởi động lại.

### 2.3 Khôi phục từ bản sao lưu (ghi đè dữ liệu hiện tại)

Chỉ làm khi CSDL hỏng không sửa được hoặc GM duyệt quay lại mốc trước. Mất mọi giao dịch sau giờ của bản sao lưu: phải nhập lại theo mục 5.

1. Chọn bản: `docker compose exec backup ls -lt /backups | head`.
2. Diễn tập trước (không đụng CSDL đang chạy, kiểm SHA-256, đếm dòng):
   `docker compose exec backup sh /scripts/verify-restore.sh /backups/lcpms-YYYYMMDD-HHMM.dump`
3. Sao lưu ngay hiện trạng (dù hỏng) để điều tra: `docker compose exec backup sh /scripts/backup.sh now`.
4. Dừng ứng dụng: `docker compose stop api web mcp`.
5. Khôi phục: `docker compose exec backup sh /scripts/restore.sh /backups/lcpms-YYYYMMDD-HHMM.dump`.
6. Chạy migration (bản sao lưu có thể cũ hơn mã): `docker compose run --rm migrate`.
7. Khởi động: `docker compose start api web mcp`, kiểm tra `/api/health`, đăng nhập, mở sơ đồ phòng.
8. Ghi vào sổ sự cố: tên tệp, giờ của bản sao lưu, giờ khôi phục xong.

### 2.5 Khôi phục đến một thời điểm (PITR, khi đã bật `PG_ARCHIVE_MODE=on`)

Dùng khi lỡ xoá / sửa sai hàng loạt lúc 15:20 và cần dữ liệu đúng như 15:19, hoặc ổ CSDL hỏng giữa ngày.

1. Diễn tập trước đến đúng thời điểm, xem dữ liệu có đúng không: `bash scripts/verify-backup-sandbox.sh --pitr --target "2026-12-12 15:19:00+07"`.
2. Dừng ghi: `docker compose stop api web worker backup`.
3. Giữ lại dữ liệu hiện tại (không xoá): `docker compose stop postgres`, đổi tên volume bằng cách sao lưu `docker run --rm -v lcpms_pgdata:/d -v %CD%/pgdata-cu:/o postgres:16 sh -c "cp -a /d/. /o/"`.
4. Nạp bản gốc mới nhất trước thời điểm cần vào volume, đặt `recovery.signal`, khởi động postgres với `restore_command=cp /wal-archive/wal/%f %p`, `recovery_target_time=...`, `recovery_target_action=promote` (đúng các bước script diễn tập làm trong container tạm).
5. Kiểm tra, rồi `docker compose up -d`. Ghi sổ sự cố: thời điểm khôi phục, các thao tác sau thời điểm đó phải nhập lại (mục 5).

Bước 3–4 ghi đè CSDL đang chạy: chỉ làm khi giám đốc đồng ý và đã có bản sao ở bước 3.

### 2.4 Chuyển sang máy dự phòng

Đã dựng vùng dự phòng (bản sao CSDL chạy liên tục, Phase 108): làm theo `docs/DR_MULTI_REGION.md` mục 4, RTO dưới 15 phút. Chưa có thì:
khi máy chủ hỏng phần cứng: cài theo `deploy/README.md` trên máy khác, chép tệp `.env` (giữ nguyên `JWT_SECRET`, `REDIS_PASSWORD`, khoá webhook), chép bản sao lưu mới nhất, rồi làm mục 2.3 từ bước 5. Đổi DNS / địa chỉ webhook ngân hàng sang máy mới.

## 3. Redis

Redis chỉ giữ dữ liệu tạm: khoá đăng nhập sai, khoá chạy Night Audit, khoá chống bấm hai lần (24 giờ), giữ phòng online, giới hạn tần suất. Không có dữ liệu sổ sách.

1. `docker compose restart redis`, rồi `docker compose restart api`.
2. Nếu Redis hỏng dữ liệu: xoá sạch là an toàn.
   `docker compose exec redis sh -c 'redis-cli -a "$REDIS_PASSWORD" FLUSHALL'`
   Hệ quả: ai đang bị khoá đăng nhập được mở; một thao tác vừa bấm có thể bấm lại được (folio vẫn chặn trùng bằng ràng buộc CSDL); Night Audit đang chạy dở sẽ được phép chạy lại (an toàn, có `night_audits UNIQUE` và `source_key UNIQUE`).
3. Không đặt lại mật khẩu Redis khác với `REDIS_PASSWORD` trong `.env`.

## 4. Webhook ngân hàng (SePay / Casso) bị lỡ

Giao dịch ngân hàng được ghi theo khoá `UNIQUE(provider, provider_txn_id)`, nên gửi lại bao nhiêu lần cũng không ghi trùng.

1. Sau khi API chạy lại, vào trang quản trị SePay / Casso, lọc giao dịch trong khoảng giờ sự cố, bấm **gửi lại webhook** (SePay: "Gửi lại"; Casso: "Đồng bộ lại").
2. Kiểm tra `GET /api/bank-transactions?status=UNMATCHED` (trang Đối soát ngân hàng): giao dịch không khớp mã đặt phòng thì kế toán ghép tay (`bank-transactions/:id/match`).
3. Đối chiếu tổng tiền vào tài khoản trong khoảng sự cố với sổ phụ ngân hàng.

## 5. Sau sự cố: nhập lại thao tác ghi tay

Làm ngay khi PMS chạy lại, **trước** Night Audit của ngày đó. Lễ tân trưởng làm, kế toán kiểm.

1. Lấy sổ sự cố, xếp theo giờ.
2. Nhận phòng: mở đặt phòng, nhận phòng đúng phòng đã giao. Phòng phải sạch (quy tắc lễ tân); nếu đã giao phòng bẩn trong lúc ngừng, dùng nhận phòng phòng bẩn (quản lý, ghi lý do "Nhập lại sau sự cố <giờ>").
3. Trả phòng: thu / ghi các khoản đã thu tay vào folio trước, rồi trả phòng. Số dư phải về 0.
4. Thu tiền: nhập từng khoản với số chứng từ ghi tay ở ô ghi chú. Không gộp nhiều khoản thành một.
5. Phát sinh dịch vụ (F&B, minibar, giặt là): nhập theo phiếu tay.
6. Đổi phòng: chuyển phòng trên PMS, kiểm tra sơ đồ phòng khớp thực tế.
7. Kế toán đối chiếu: tổng tiền mặt két với báo cáo ca; tổng chuyển khoản với mục 4.
8. Buồng phòng cập nhật trạng thái phòng thực tế (sạch / bẩn) trên `/hk`.
9. Chỉ sau khi xong 1–8 mới chạy Night Audit.

## 6. Mẫu sổ sự cố

| Giờ | Phòng | Mã đặt / tên khách | Thao tác | Số tiền | Hình thức | Số chứng từ | Người làm | Đã nhập PMS (giờ, người) |
|---|---|---|---|---|---|---|---|---|

Cuối sự cố ghi: giờ bắt đầu, giờ hết, nguyên nhân, đã khôi phục từ bản sao lưu nào (nếu có), số thao tác nhập lại, người kiểm.

## 7. Kiểm tra định kỳ

- Hàng tuần: `verify-restore.sh` trên bản mới nhất (kết quả 0 lỗi), mở thử một bản dự phòng lễ tân.
- Hàng quý: diễn tập mục 2.3 trên máy thử, tính thời gian khôi phục. Có vùng dự phòng thì diễn tập thêm `docs/DR_MULTI_REGION.md` mục 7.
