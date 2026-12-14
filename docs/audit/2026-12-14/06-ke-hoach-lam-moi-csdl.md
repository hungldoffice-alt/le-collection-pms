# 06. Kế hoạch làm mới cơ sở dữ liệu

**Chưa làm gì trên máy HUNGLD.** Chỉ làm khi anh nhắn rõ, và luôn sao lưu trước.

## Vì sao không xoá từng bảng

Sổ cái, folio, thanh toán, ca thu ngân, hoá đơn, chia lợi nhuận có trigger cấm sửa / xoá (đúng chuẩn kế toán). GO_LIVE_CHECKLIST cũng ghi "không xoá dữ liệu thử bằng lệnh CSDL". Vì vậy cách sạch nhất là **tạo CSDL mới từ đầu** rồi nhập lại cấu hình, không xoá chọn lọc.

## Hiện PMS chưa có công cụ xuất / nhập cấu hình

Làm mới thì mất mọi cấu hình đã nhập trên HUNGLD ngoài phần `seed.ts` tạo sẵn. Cần ghi lại hoặc xuất trước:

| Nhóm | Seed tạo lại? | Ghi chú |
|---|---|---|
| 5 cơ sở, hạng phòng, số phòng, villa Jardin | Có | Kiểm lại số phòng khớp ASTA (Boutique 47 + 4 nội bộ, Garden 48) |
| Mã giá RO/BB/NRF, nguồn đặt, phân khúc, hệ thống tài khoản | Có | Giá theo mùa, giá sàn phải nhập lại |
| Điểm bán F&B, bàn, thực đơn | Có, **thực đơn MẪU** | Thay thực đơn thật; K Coffee có thực đơn thật |
| Spa: dịch vụ, phòng, kỹ thuật viên | Có, **4 kỹ thuật viên MẪU** | Thay danh sách thật |
| Tài khoản `admin` | Có | Mật khẩu từ `SEED_ADMIN_PASSWORD` |
| Thông tin công ty, ký hiệu hoá đơn, địa chỉ cơ sở, logo | Không | Nhập lại |
| Chức danh (Smile / gọn), tài khoản nhân viên, cơ cấu tổ chức HQ_* | Chức danh mẫu nạp bằng nút "Nạp mẫu"; tài khoản thì không | Lập danh sách nhân viên trước |
| Hồ sơ nhân sự, bậc lương, đối tác công nợ (OTA, đại lý), hợp đồng | Không | Nhập lại hoặc nhập Excel |
| Kho, vật tư, nhà cung cấp, tài sản | Chỉ vài vật tư mẫu | Nhập tồn đầu kỳ thật |

## Các bước đề xuất (khi anh cho phép)

1. **Sao lưu**: `docker compose exec backup sh /scripts/backup.sh now`, rồi `verify-restore.sh` phải báo "Diễn tập khôi phục OK". Chép bản `.dump` ra OneDrive `LeCollection-SaoLuu` và giữ ít nhất 90 ngày.
2. Chụp / xuất danh sách cấu hình ở bảng trên (có thể nhờ Claude viết script chỉ đọc xuất ra Excel trước khi xoá).
3. Dừng `api`, `web`, `worker`; xoá và tạo lại CSDL `lcpms`; chạy `migrate deploy` + `seed`.
4. Bật lại dịch vụ, đăng nhập `admin`, đổi mật khẩu, nhập lại cấu hình, thay thực đơn / kỹ thuật viên mẫu.
5. Nhập đặt phòng tương lai từ ASTA (`prisma/import-astacloud-bookings.ts`), số dư đầu kỳ.
6. Chạy `validate-cutover.ts`: không còn mục LỖI. Rồi theo GO_LIVE_CHECKLIST.

Lưu ý: khoá `GUEST_PII_ENC_KEY` giữ nguyên (CSDL mới chưa có khách nên không ảnh hưởng, nhưng đừng sinh khoá mới rồi khôi phục bản sao lưu cũ).

## Có thể làm thêm nếu anh muốn

- Công cụ "xuất cấu hình → nhập vào CSDL mới" để không phải gõ lại (khoảng 1 PR).
- Cờ `SEED_SAMPLE=0` để seed không tạo thực đơn / kỹ thuật viên mẫu.
