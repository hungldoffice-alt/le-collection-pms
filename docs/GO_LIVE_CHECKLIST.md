# Danh sách kiểm tra trước khi chuyển sang vận hành thật (go-live)

Áp dụng cho từng cơ sở khi bỏ hệ thống cũ (ASTA, sổ tay) và chạy lễ tân, thu ngân, kế toán trên Le Collection PMS.
Đánh dấu từng mục; mục **in đậm** là bắt buộc.

## 1. Trước ngày chuyển 7 ngày

- [ ] **Thông tin pháp nhân đầy đủ**: tên, MST, địa chỉ, người đại diện (Quản trị → Công ty).
- [ ] **Địa chỉ từng cơ sở**: in trên hoá đơn, phiếu đăng ký.
- [ ] **Ký hiệu hoá đơn điện tử đã đăng ký** với cơ quan thuế và nhập cho từng cơ sở. Nhà cung cấp là VNPT, không còn DEMO.
- [ ] **Tài khoản nhận VietQR** (`VIETQR_*`) và webhook ngân hàng (SePay / Casso) đã thử nhận một khoản thật.
- [ ] **Hạng phòng, số phòng khớp thực tế** (đối chiếu ASTA: Boutique 47 bán + 4 Nội bộ, Garden 48).
- [ ] **Mã giá (RO / BB…) và giá theo mùa** đã nhập; giá đã gồm phí phục vụ 5% và VAT.
- [ ] Đối tác công nợ (OTA, đại lý, công ty) có hạn mức và hạn thanh toán.
- [ ] **Tài khoản nhân viên theo chức danh**, mỗi người một tài khoản; khoá tài khoản thử (demo.*, gon.*).
- [ ] Mỗi nhân viên đăng nhập thử, xem trang "Quyền của tôi" đúng việc mình làm.
- [ ] `JWT_SECRET`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD` là chuỗi ngẫu nhiên dài, chỉ lưu trong `deploy\.env`.

## 2. Trước ngày chuyển 1 ngày

- [ ] **Sao lưu và diễn tập khôi phục**: `docker compose exec backup sh /scripts/backup.sh now` rồi `docker compose exec backup sh /scripts/verify-restore.sh`. Kết quả "Diễn tập khôi phục OK".
- [ ] **Chạy kiểm tra cutover**: `docker compose run --rm migrate node_modules/.bin/tsx prisma/validate-cutover.ts`. Không còn mục **LỖI**.
- [ ] `https://<địa chỉ>/api/health` trả `status: ok`; `docker compose ps` hiện `healthy`.
- [ ] Nhập đặt phòng tương lai từ hệ thống cũ, đối chiếu số lượng theo ngày đến.
- [ ] **Khách đang ở**: nhận phòng trên PMS đúng phòng, ghi tiền cọc / số đã thu trên hệ thống cũ.
- [ ] Buồng phòng cập nhật trạng thái phòng thật (sạch / bẩn / hỏng).
- [ ] Tạm dừng nhận đặt phòng trên hệ thống cũ từ giờ chuyển (hoặc ghi rõ ai nhập bù).

## 3. Ngày chuyển

- [ ] **Ngày kinh doanh trên PMS = hôm nay** ở mọi cơ sở (kiểm tra cutover báo ĐẠT).
- [ ] Lễ tân mở **ca thu ngân** với tiền đầu ca đếm thật.
- [ ] Thử đủ một vòng: đặt phòng → nhận phòng → ghi dịch vụ (F&B, spa vào phòng) → thu VietQR → trả phòng → hoá đơn điện tử.
- [ ] **Kiểm toán đêm** chạy lần đầu có quản lý đứng cùng; xem báo cáo Kiểm toán đêm và chênh lệch ca.
- [ ] Khai báo lưu trú khách nước ngoài đúng hạn.

## 4. Tuần đầu

- [ ] Mỗi sáng: xem Hộp việc (chuyển khoản lệch tiền, hoá đơn lỗi, khách quá ngày đi), số dư `/balances`.
- [ ] Kế toán đối chiếu sao kê ngân hàng với thanh toán VietQR, chuyển khoản.
- [ ] Ghi lại lỗi / thiếu sót gửi bộ phận CNTT; không sửa dữ liệu trực tiếp trong CSDL.
- [ ] Hết tuần: tắt hẳn hệ thống cũ cho cơ sở đó (giữ quyền xem để tra cứu).

## Không làm khi go-live

- Không đẩy tồn phòng / giá lên OTA từ PMS (kênh do OneCMS quản lý, PMS chỉ đọc).
- Không xoá dữ liệu thử bằng lệnh CSDL; dùng chức năng khoá, huỷ có lý do.
