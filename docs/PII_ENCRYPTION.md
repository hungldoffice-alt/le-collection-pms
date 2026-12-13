# Mã hoá số giấy tờ của khách

Số CCCD / hộ chiếu của khách (`guests.id_number`, `stay_occupants.id_number`) được mã hoá trước khi ghi vào CSDL. Ai đọc được
CSDL, bản sao lưu hay tệp dump mà không có khoá thì chỉ thấy chuỗi `pii1:...`. Đây là biện pháp kỹ thuật theo Nghị định 13/2023
cho dữ liệu cá nhân nhạy cảm.

## Cách làm

| Phần | Ở đâu | Ghi chú |
| --- | --- | --- |
| Mã hoá, giải mã | `packages/db/src/pii.ts` | AES-256-GCM, IV ngẫu nhiên 12 byte mỗi lần ghi, có thẻ xác thực (sửa một byte là giải mã lỗi) |
| Tìm theo số | cột `id_number_norm` | Chỉ mục mù: HMAC-SHA256 của số đã chuẩn hoá (bỏ khoảng trắng `.` `-` `/`, viết hoa), 64 ký tự hex |
| Gắn vào ứng dụng | `apps/api/src/prisma/pii-extension.ts` | PrismaService tự mã hoá khi ghi, tự giải mã khi đọc (kể cả lồng trong `include`), đổi `where: { idNumber }` sang chỉ mục mù |
| Dữ liệu cũ | `apps/api/src/prisma/pii-backfill.ts` | API khởi động thì mã hoá lại các dòng còn chữ thường, theo lô 500, chạy lại an toàn |
| Chặn sai sót | migration `20270303010000_guest_pii_encryption` | Ràng buộc CSDL từ chối `id_number` không bắt đầu bằng `pii1:` và `id_number_norm` không phải 64 hex |

Khoá mã hoá và khoá chỉ mục được tách từ `GUEST_PII_ENC_KEY` bằng HKDF-SHA256 nên không dùng chung byte. Khoá này riêng, không
dùng lại `TOTP_ENC_KEY` hay `JWT_SECRET`.

Giao diện không đổi: người không có quyền `FO.GUEST.PII` vẫn chỉ thấy 4 số cuối, mỗi lần xem số đầy đủ vẫn ghi nhật ký. Trang khai báo
lưu trú vẫn có số đầy đủ cho người có quyền `FO.RESIDENCE`.

## Triển khai lần đầu (bắt buộc trước khi cập nhật)

1. Tạo khoá: `openssl rand -base64 32` (trên Windows dùng Git Bash).
2. Thêm vào `deploy/.env`: `GUEST_PII_ENC_KEY=<chuỗi vừa tạo>`.
3. **Cất một bản khoá ngoài máy chủ** (trình quản lý mật khẩu, két). Mất khoá thì số giấy tờ trong CSDL và trong mọi bản sao lưu
   không đọc lại được nữa. Máy dự phòng (`deploy/dr`) phải dùng cùng khoá.
4. Sao lưu như thường lệ rồi cập nhật. Thiếu khoá thì API và worker không khởi động, báo rõ lỗi, không ghi chữ thường.
5. Khi API khởi động, nhật ký có dòng `Đã mã hoá số giấy tờ: N khách, M người ở cùng, K lượt khuyến mãi`. Kiểm tra:

   ```sql
   SELECT count(*) FROM guests WHERE id_number IS NOT NULL AND id_number NOT LIKE 'pii1:%';          -- phải là 0
   SELECT count(*) FROM stay_occupants WHERE id_number IS NOT NULL AND id_number NOT LIKE 'pii1:%';  -- phải là 0
   ```

6. Khi hai số trên bằng 0, có thể kiểm toàn bảng một lần (không bắt buộc):

   ```sql
   ALTER TABLE guests VALIDATE CONSTRAINT guests_id_number_encrypted_chk;
   ALTER TABLE stay_occupants VALIDATE CONSTRAINT stay_occupants_id_number_encrypted_chk;
   ```

## Không được đổi khoá

Đổi `GUEST_PII_ENC_KEY` sau khi đã có dữ liệu thì các số đã mã hoá không giải mã được (API báo lỗi khi đọc hồ sơ đó) và tìm theo số
không ra. Chưa có công cụ xoay khoá. Nếu khoá bị lộ, báo để làm công cụ mã hoá lại bằng khoá mới.

## Viết code

- Đọc, ghi qua `PrismaService` như bình thường; không tự gọi `encryptPii` trong API.
- **SQL thô** (`$queryRaw`, `$executeRaw`) không đi qua phần mở rộng: đọc `id_number` sẽ ra bản mã, ghi chữ thường sẽ bị CSDL từ chối.
  So số giấy tờ bằng `id_number_norm = ${idBlindIndex(so)}`.
- **Ghi lồng qua quan hệ** (`reservation.create({ data: { occupants: { create } } })`) cũng không đi qua: ghi người ở cùng bằng
  `stayOccupant.create/createMany` riêng.
- Script ngoài API dùng `PrismaClient` trần (vd `import-astacloud-bookings.ts`) phải tự gọi `encryptPii` và `idBlindIndex`.
- Lọc `idNumber` chỉ hỗ trợ bằng, `null`, khác `null`. Tìm một phần số (`contains`) không làm được trên bản mã.

## Chưa nằm trong phạm vi

Số giấy tờ của nhân viên (`employees.id_number`), người mua trên hoá đơn (`einvoices.buyer_id_number`) và người bán hàng không hoá đơn
(`local_purchases.seller_id_number`) vẫn lưu chữ thường, đã ẩn khỏi danh sách theo quyền. Làm tiếp theo cùng cách nếu cần.
