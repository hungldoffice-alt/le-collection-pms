# Bộ kiểm tra chịu lỗi (Phase 179)

Test tự động `apps/api/test/hardening-47.spec.ts` chạy trong CI cùng các bộ jest khác. Mỗi bài dựng lại một tình huống hỏng thật và kiểm hệ thống phục hồi không mất, không trùng dữ liệu.

## 1. Redis rớt

- `RedisService` thấy kết nối đang mất (reconnecting / end / close) thì **không chờ** Redis mà chuyển ngay sang dự phòng; trước đây mỗi lệnh có thể treo vài giây trong lúc ioredis thử lại.
- Giới hạn tần suất (đăng nhập, API công khai) chuyển sang bộ đếm trong bộ nhớ của tiến trình.
- Khoá việc nền (night audit tự động, các lượt quét) chuyển sang bảng `job_leases` trong Postgres: thuê có hạn, ai hết hạn thì người khác lấy lại, nhả theo token nên không nhả nhầm khoá của tiến trình khác.
- Giữ phòng trên trang đặt phòng: tra lại đặt phòng tạm (TENTATIVE) trong CSDL khi Redis lỗi.
- `/api/health` báo `checks.redis.fallbacks` (số lần dùng dự phòng) và thời điểm lỗi gần nhất.
- Bài kiểm: kết nối tới cổng không có dịch vụ; 20 lệnh xong dưới 1 giây; hai tiến trình không cùng giữ một khoá; khoá hết hạn được lấy lại.

## 2. Webhook dồn, gửi lặp

PMS không nhận đẩy dữ liệu từ OTA (OneCMS chỉ đọc), nên đường nhận dữ liệu ngoài là webhook ngân hàng. Bài kiểm gửi đồng thời 30 bản của cùng một giao dịch SePay và 5 bản của giao dịch khác: đúng 2 khoản thu, số dư folio đúng, gửi lại trả "trùng".

## 3. Chốt folio song song với ghi tiền

- Trigger `folio_posting_guard` trên `folio_lines` và `payments` (thêm mới hoặc chuyển sang folio khác): tăng `folios.posting_seq` và chặn `FOLIO_CLOSED` nếu folio đã đóng. Vì mọi lần ghi đều chạm dòng folio, trả phòng (SERIALIZABLE) và đóng folio thấy xung đột rồi chạy lại thay vì đóng folio còn số dư.
- `lockFoliosTx` khoá các folio theo thứ tự id trước khi kiểm số dư ở đóng folio, trả phòng, tách phòng ghép, chuyển dòng (thứ tự cố định nên không khoá chéo).
- Huỷ khoản thu và giảm trừ khoá dòng gốc trước: 5 lần huỷ đồng thời chỉ 1 thành công; 4 lần giảm trừ 300.000 ₫ trên dòng 800.000 ₫ chỉ 2 thành công.
- Bài kiểm: 6 vòng đóng folio đua với thu tiền, không vòng nào để folio đóng có số dư; ghi thẳng vào folio đóng bị chặn.

## 4. Sao lưu, khôi phục, toàn vẹn

- `deploy/backup/integrity-checks.sql` trả từng dòng `tên | số lỗi`: migration chạy dở, bút toán lệch Nợ / Có, đêm phòng trùng, giao dịch ngân hàng trùng, thiếu trigger bảo vệ; hai dòng `warn_` (folio đóng còn số dư, khoản thu hoàn vượt) chỉ cảnh báo.
- `deploy/backup/verify-restore.sh` và `deploy/scripts/verify-backup-sandbox.sh` (kể cả `--pitr`) chạy bộ soát này sau khi khôi phục; dòng không phải `warn_` có lỗi thì báo thất bại.
- Bài kiểm: pg_dump → pg_restore vào CSDL tạm, số dòng các bảng chính khớp, kết quả soát toàn vẹn khớp, trigger bảo vệ còn đủ.

## Chạy tay

```
cd apps/api && npx jest test/hardening-47.spec.ts --runInBand
cd deploy && bash scripts/verify-backup-sandbox.sh          # bản pg_dump mới nhất
cd deploy && bash scripts/verify-backup-sandbox.sh --pitr --target "2026-12-12 15:30:00+07"
```
