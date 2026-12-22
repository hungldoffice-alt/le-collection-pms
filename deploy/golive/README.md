# Dựng CSDL go-live sạch (23/12/2026)

Anh HungLD chọn: máy chủ Internet chạy **CSDL mới sạch**. Chép cấu hình từ CSDL đang chạy (phòng, giá, tài khoản, chức danh,
nhân viên, thực đơn, website), nạp đặt phòng và khách mới nhất từ ASTA và OnePMS, sổ sách bắt đầu từ ngày go-live.
Giao dịch cũ (đặt phòng thử, folio, sổ cái, kiểm toán đêm 08–20/12) ở lại máy cũ, không sang.

Khách đang ở lúc go-live (đến trước ngày go-live) **tính và thu tiền trên ASTA** đến khi trả phòng; PMS chỉ giữ phòng (giá đêm 0).
Đặt phòng đến từ ngày go-live đã trả trước trên ASTA: ghi thành khoản cọc đầu kỳ trên folio; kế toán ghi số dư cọc đầu kỳ theo danh sách
`golive-astacloud.ts` in ra (khoản này không tự sinh bút toán ngân hàng).

Mọi lệnh chạy trên máy đang có CSDL (HUNGLD), PowerShell, trong `C:\LeCollectionPMS\deploy`. CSDL đang chạy `lcpms` chỉ bị **đọc**;
CSDL mới tên `lcpms_golive` nằm cùng máy chủ PostgreSQL. Không cần dừng PMS.

| Tệp | Việc |
| --- | --- |
| `bang-cau-hinh.txt` | danh sách bảng cấu hình được chép (sửa ở đây nếu cần thêm / bớt) |
| `tao-csdl-moi.sh` | `tao`, `chep-cau-hinh NGAY`, `kiem-tra`, `xuat` |
| `chay-golive.sh` | chạy lệnh của image API (migration, script nạp) trên `lcpms_golive` |
| `packages/db/prisma/golive-astacloud.ts` | chốt khách đang ở thu trên ASTA + cọc đầu kỳ |

## Các bước

Đặt ngày go-live (ngày kinh doanh đầu tiên trên PMS mới), ví dụ `$NGAY = "2026-12-25"`.

```powershell
# 0. sao lưu CSDL đang chạy
docker compose exec backup sh /scripts/backup.sh now

# 1. CSDL trống (đã có thì thêm --ghi-de để dựng lại từ đầu)
docker compose run --rm --no-deps -v "${PWD}/golive:/golive" --entrypoint sh backup /golive/tao-csdl-moi.sh tao

# 2. migration (cùng phiên bản mã đang chạy)
docker compose run --rm --no-deps -v "${PWD}/golive:/golive" -w /app/packages/db --entrypoint sh api /golive/chay-golive.sh node_modules/.bin/prisma migrate deploy

# 3. chép cấu hình, đặt ngày kinh doanh, bỏ tài khoản thử (demo., gon., audit., test.)
docker compose run --rm --no-deps -v "${PWD}/golive:/golive" --entrypoint sh backup /golive/tao-csdl-moi.sh chep-cau-hinh $NGAY
docker compose run --rm --no-deps -v "${PWD}/golive:/golive" --entrypoint sh backup /golive/tao-csdl-moi.sh kiem-tra

# 4. đặt phòng + khách: file xuất ASTA / OnePMS mới nhất trong deploy\import (không vào git). Chạy thử trước, rồi thêm --apply
docker compose run --rm --no-deps -v "${PWD}/golive:/golive" -v "${PWD}/import:/import" -w /app/packages/db --entrypoint sh api /golive/chay-golive.sh node_modules/.bin/tsx prisma/sync-astacloud.ts /import/asta-export.json
#    ... cùng lệnh + --apply; chạy --apply lần hai để đặt phòng thiếu phòng lấy phòng vừa nhả; lần ba chạy thử phải ra "Mới 0 · cập nhật 0"
docker compose run --rm --no-deps -v "${PWD}/golive:/golive" -v "${PWD}/import:/import" -w /app/packages/db --entrypoint sh api /golive/chay-golive.sh node_modules/.bin/tsx prisma/sync-onepms.ts /import/onepms-export.json
#    ... + --apply

# 5. chốt go-live: khách đang ở thu trên ASTA, cọc đầu kỳ (script mới, gắn vào image bằng -v). Chạy thử rồi --apply.
docker compose run --rm --no-deps -v "${PWD}/golive:/golive" -v "${PWD}/import:/import" -v "${PWD}/golive/golive-astacloud.ts:/app/packages/db/prisma/golive-astacloud.ts" -w /app/packages/db --entrypoint sh api /golive/chay-golive.sh node_modules/.bin/tsx prisma/golive-astacloud.ts /import/asta-export.json $NGAY

# 6. kiểm tra lần cuối, xuất ra BACKUP_DIR\lcpms-golive-<giờ>.dump (+ .sha256)
docker compose run --rm --no-deps -v "${PWD}/golive:/golive" --entrypoint sh backup /golive/tao-csdl-moi.sh kiem-tra
docker compose run --rm --no-deps -v "${PWD}/golive:/golive" --entrypoint sh backup /golive/tao-csdl-moi.sh xuat
```

`kiem-tra` ở bước 3 phải báo **KIỂM TRA ĐẠT**: số dòng mỗi bảng cấu hình bằng nguồn (trừ tài khoản thử đã bỏ), không khoá ngoại hỏng,
chưa có giao dịch. Ở bước 6 thì phần "Giao dịch" có đặt phòng, folio, khoản cọc, và mỗi cơ sở một kiểm toán đêm mở đầu (ngày go-live − 1).

Dữ liệu ASTA thay đổi từng giờ: làm lại bước 1–6 (`tao --ghi-de`) ngay trước giờ chuyển, với file xuất mới nhất.
Tệp `lcpms-golive-*.dump` chứa dữ liệu khách: chỉ chép thẳng sang máy chủ (scp), không gửi qua chat, email hay project files.
Nạp vào máy chủ: `deploy/server/README.md` bước 6.

`golive-astacloud.ts` được thử trên CSDL thử ngày 23/12: kiểm toán đêm đầu tiên không ghi tiền phòng cho khách đang ở thu trên ASTA
(tính là phòng miễn phí, cảnh báo "giá đêm bằng 0" là đúng), khoản cọc đầu kỳ hiện trong sổ tiền cọc.
