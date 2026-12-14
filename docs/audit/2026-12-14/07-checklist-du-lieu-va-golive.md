# 07. Checklist dữ liệu cần bổ sung và công việc go-live

Lập ngày 15/12/2026, sau khi máy HUNGLD đã cập nhật lên `7b82c24` (gồm PR #166). Số liệu "hiện có" lấy từ CSDL máy HUNGLD bằng truy vấn chỉ đọc. **Đây là dữ liệu thử, sẽ mất khi làm mới CSDL**, trừ phần seed tạo lại (xem 06).

Ký hiệu: **in đậm** là chặn go-live. Cột "Ai" là người đề xuất phụ trách.

---

## Phần A. Dữ liệu anh cần cung cấp hoặc nhập

### A1. Pháp lý, thuế, tiền (chặn go-live)

| # | Dữ liệu | Hiện có | Ai | Ghi chú |
|---|---|---|---|---|
| [ ] A1.1 | **Tài khoản nhận VietQR**: số tài khoản, tên chủ tài khoản (đúng dấu như ngân hàng in) | Mới có mã ngân hàng (BIN) | Chủ / Kế toán | Đặt vào `VIETQR_ACCOUNT_NO`, `VIETQR_ACCOUNT_NAME` |
| [ ] A1.2 | **Khoá webhook SePay** (hoặc Casso) đã liên kết tài khoản trên | Chưa có | Kế toán | `SEPAY_WEBHOOK_API_KEY`; thử nhận 1 khoản thật |
| [ ] A1.3 | **Hợp đồng hoá đơn điện tử VNPT**: URL dịch vụ, tài khoản, mật khẩu (account/ACpass, username/password), URL tra cứu | Chưa có | Kế toán | 6 biến `VNPT_*` |
| [ ] A1.4 | **Ký hiệu hoá đơn đã đăng ký với cơ quan thuế** cho từng cơ sở (mẫu số, ký hiệu) | 5 dòng nhưng nhà cung cấp còn `DEMO` | Kế toán | Đổi sang VNPT sau khi có A1.3 |
| [ ] A1.5 | Thông tin công ty còn thiếu: email, website, thông tin ngân hàng in trên hoá đơn | Đã có tên, MST, địa chỉ, người đại diện | Chủ | **Seed không tạo lại**: ghi lại trước khi làm mới CSDL |
| [ ] A1.6 | Địa chỉ, số điện thoại, logo từng cơ sở | Kiểm từng cơ sở | Chủ | In trên phiếu đăng ký, hoá đơn |
| [ ] A1.7 | Kế toán trưởng duyệt cách hạch toán sổ cọc và chia lợi nhuận BCC (K1) | Chưa duyệt | Kế toán trưởng | Xem 04 |
| [ ] A1.8 | Số dư đầu kỳ: tiền mặt, ngân hàng, công nợ phải thu / phải trả tại ngày chuyển | Chưa có | Kế toán | Nhập sau khi làm mới CSDL |

### A2. Phòng và giá

| # | Dữ liệu | Hiện có | Ai | Ghi chú |
|---|---|---|---|---|
| [ ] A2.1 | **Danh sách phòng thật từng cơ sở** (số phòng, hạng, tầng, phòng nội bộ không bán) | Boutique 57, Garden 48, Jardin 7, Lodge 20, Harmony 0 | Lễ tân trưởng | **Boutique đang 57 phòng, ASTA ghi 47 bán + 4 nội bộ = 51: cần anh xác nhận số đúng** |
| [ ] A2.2 | **Bảng giá theo mùa** từng hạng phòng (RO / BB / NRF), giá sàn, phụ thu người thêm, trẻ em | 8 mã giá, 16 dòng giá mẫu | Kinh doanh | Giá đã gồm phí phục vụ 5% và VAT |
| [ ] A2.3 | Gói, khuyến mãi đang bán (nếu có) | Chưa có | Kinh doanh | |
| [ ] A2.4 | Đối tác công nợ: OTA, đại lý, công ty có hợp đồng; hạn mức, hạn thanh toán, giá hợp đồng | Chưa có giá hợp đồng | Kinh doanh / Kế toán | Có thể nhập Excel |
| [ ] A2.5 | **Đặt phòng tương lai** xuất từ ASTA (tệp xuất) và danh sách khách đang ở vào ngày chuyển, kèm tiền cọc đã thu | 323 đặt phòng thử | Lễ tân | Nhập bằng `import-astacloud-bookings.ts` |

### A3. Con người và phân quyền

| # | Dữ liệu | Hiện có | Ai | Ghi chú |
|---|---|---|---|---|
| [ ] A3.1 | **Danh sách nhân viên**: họ tên, cơ sở, bộ phận, chức danh, số điện thoại (mỗi người một tài khoản) | 59 tài khoản, phần lớn là thử (`demo.*`, `gon.*`) | Nhân sự | **Không tạo lại khi làm mới CSDL** |
| [ ] A3.2 | Chọn bộ chức danh dùng (Smile hay gọn) và ai giữ quyền quản trị toàn chuỗi | Có mẫu | Chủ | |
| [ ] A3.3 | Hồ sơ nhân sự, bậc lương, phụ cấp (nếu dùng phân hệ lương) | 2 hồ sơ | Nhân sự | |
| [ ] A3.4 | Danh sách vai trò bắt buộc đăng nhập 2 lớp (đề xuất: quản trị, kế toán) | Chưa đặt | Chủ | `MFA_ENFORCE_ROLES` |

### A4. F&B, spa, kho

| # | Dữ liệu | Hiện có | Ai | Ghi chú |
|---|---|---|---|---|
| [ ] A4.1 | **Thực đơn thật từng điểm bán** (tên món, giá, nhóm, VAT) | 111 món, phần lớn là MẪU (K Coffee là thật) | F&B | Seed sẽ tạo lại thực đơn mẫu: cần thay |
| [ ] A4.2 | Bàn, khu vực từng nhà hàng | Có mẫu | F&B | |
| [ ] A4.3 | **Dịch vụ spa, giá, phòng trị liệu, danh sách kỹ thuật viên thật** | 4 kỹ thuật viên MẪU | Spa | |
| [ ] A4.4 | Nhà cung cấp, vật tư, kho, **tồn đầu kỳ** | 1 nhà cung cấp, 1 kho | Kho / Kế toán | Có thể nhập Excel |
| [ ] A4.5 | Danh mục tài sản cố định (nếu dùng) | Chưa có | Kế toán | |

### A5. Kết nối và vận hành

| # | Dữ liệu | Ai | Ghi chú |
|---|---|---|---|
| [ ] A5.1 | Hộp thư gửi email (SMTP) và địa chỉ người gửi | CNTT | `SMTP_URL`, `MAIL_FROM`; nâng nodemailer khi bật (S5) |
| [ ] A5.2 | Nơi lưu bản sao lưu thứ ba ngoài máy (Google Drive, S3...) | CNTT | `OFFSITE_REMOTE` |
| [ ] A5.3 | Kênh nhận cảnh báo (Zalo / Telegram / Slack webhook) | CNTT | `ALERT_WEBHOOK_URL` |
| [ ] A5.4 | Số ngày giữ ảnh giấy tờ khách | Chủ | `ID_RETENTION_DAYS` |
| [ ] A5.5 | **IP cố định của máy chủ** (192.168.80.181 hay 192.168.1.141) | CNTT | Đặt IP tĩnh trên router; sửa `PUBLIC_WEB_URL` |
| [ ] A5.6 | Mật khẩu / token cho trợ lý AI (nếu dùng OpenClaw) | CNTT | `MCP_PMS_PASSWORD`, `MCP_HTTP_TOKEN` |

---

## Phần B. Công việc đưa lên máy chủ và go-live

### B1. Chuẩn bị máy chủ (làm ngay)

- [x] Cập nhật máy lên `main` mới nhất gồm PR #166 (15/12, bản `7b82c24`).
- [ ] **Đặt IP tĩnh** cho máy chủ; sửa `PUBLIC_WEB_URL` cho đúng IP. (`SITE_ADDRESS` đang `:80` nên trang web vẫn mở được bằng mọi IP.)
- [ ] **Điền biến môi trường** còn trống: VietQR, SePay, VNPT, MFA, SMTP, OFFSITE_REMOTE, ALERT_WEBHOOK_URL, ID_RETENTION_DAYS. Sau đó `docker compose up -d`.
- [ ] Nếu cần camera quét CCCD trên điện thoại: bật HTTPS nội bộ (xem `docs/HTTPS.md`).
- [ ] Máy chủ: chế độ không ngủ, tự bật lại sau mất điện, có UPS; Docker Desktop tự khởi động.
- [ ] Nâng Next.js 15.5 (S2): làm PR riêng, có thể sau go-live nếu PMS chỉ chạy trong mạng nội bộ.

### B2. Trước khi làm mới CSDL

- [ ] Ghi lại / xuất cấu hình không được seed tạo lại: thông tin công ty, ký hiệu hoá đơn, địa chỉ cơ sở, logo, danh sách tài khoản (xem bảng trong 06). Đề xuất làm script chỉ đọc xuất ra Excel.
- [ ] (Tuỳ chọn) Làm công cụ "xuất / nhập cấu hình" và cờ `SEED_SAMPLE=0` để seed không tạo thực đơn, kỹ thuật viên mẫu.
- [ ] Đối chiếu số phòng Boutique (57 trên hệ thống và 51 theo ASTA), sửa `seed.ts` nếu cần trước khi làm mới.
- [ ] **Sao lưu và diễn tập khôi phục**: `backup.sh now` rồi `verify-restore.sh`, kết quả "Diễn tập khôi phục OK". Chép ra OneDrive, giữ ít nhất 90 ngày.

### B3. Làm mới CSDL (chỉ khi anh nhắn rõ)

- [ ] Dừng `api`, `web`, `worker`; xoá và tạo lại CSDL `lcpms`; `migrate deploy` và `seed`.
- [ ] Đăng nhập `admin`, **đổi mật khẩu ngay**, bật 2 lớp.
- [ ] Nhập lại thông tin công ty, địa chỉ, logo, ký hiệu hoá đơn (nhà cung cấp VNPT).
- [ ] Nhập dữ liệu Phần A: phòng, giá, đối tác, nhân viên và chức danh, thực đơn, spa, kho và tồn đầu kỳ.
- [ ] **Giữ nguyên `GUEST_PII_ENC_KEY`**, không sinh khoá mới.

### B4. Trước ngày chuyển 7 ngày (theo GO_LIVE_CHECKLIST)

- [ ] Mỗi nhân viên đăng nhập thử, xem "Quyền của tôi" đúng việc mình làm.
- [ ] **Thử một khoản VietQR thật** đi qua SePay và tự gạch nợ.
- [ ] **Phát hành thử 1 hoá đơn VNPT** (môi trường thử của VNPT nếu có).
- [ ] Đào tạo từng bộ phận theo `UAT_ACCEPTANCE_SCRIPT.md` và `OPERATIONAL_QUICK_CARDS.md`; ký nghiệm thu.
- [ ] Thử email gửi xác nhận đặt phòng, hoá đơn.

### B5. Trước ngày chuyển 1 ngày

- [ ] Sao lưu và diễn tập khôi phục lần nữa.
- [ ] **Chạy `validate-cutover.ts`**: không còn mục LỖI.
- [ ] `/api/health` trả `ok`, `docker compose ps` đều healthy.
- [ ] Nhập đặt phòng tương lai từ ASTA, đối chiếu số lượng theo ngày đến.
- [ ] Ngừng nhận đặt phòng trên ASTA từ giờ chuyển (hoặc phân công người nhập bù).

### B6. Ngày chuyển

- [ ] **Ngày kinh doanh = hôm nay** ở mọi cơ sở.
- [ ] Nhận phòng khách đang ở đúng phòng, ghi tiền cọc đã thu.
- [ ] Buồng phòng cập nhật trạng thái phòng thật.
- [ ] Lễ tân mở ca thu ngân với tiền đầu ca đếm thật.
- [ ] Thử một vòng: đặt phòng, nhận phòng, ghi F&B / spa vào phòng, thu VietQR, trả phòng, hoá đơn điện tử.
- [ ] **Kiểm toán đêm lần đầu** có quản lý đứng cùng.
- [ ] Khai báo lưu trú khách nước ngoài đúng hạn.

### B7. Tuần đầu

- [ ] Mỗi sáng xem Hộp việc: chuyển khoản lệch, hoá đơn lỗi, khách quá ngày đi.
- [ ] Kế toán đối chiếu sao kê ngân hàng với VietQR.
- [ ] Kiểm bản sao lưu hằng ngày và bản sao ngoài máy chạy đều.
- [ ] Ghi lỗi gửi CNTT; không sửa dữ liệu trực tiếp trong CSDL.
- [ ] Hết tuần: tắt ASTA cho cơ sở đó (giữ quyền xem).

### Không làm

- Không đẩy tồn phòng / giá lên OTA từ PMS (OneCMS quản lý kênh; PMS chỉ đọc).
- Không xoá dữ liệu thử bằng lệnh CSDL; làm mới cả CSDL theo 06.
