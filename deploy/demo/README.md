# Bản demo đào tạo

Một bản PMS thứ hai chạy cùng máy chủ với bản thật, để nhân viên tập trước và trong giai đoạn thử nghiệm, đào tạo.

- **CSDL riêng** (container `demo-postgres`, ổ `demopgdata`), Redis riêng, khoá JWT và khoá mã hoá giấy tờ riêng.
  API demo **không đọc** `deploy/.env` của bản thật (không nhận email, tài khoản ngân hàng, hoá đơn điện tử, Zalo, AI…).
- `DEMO_MODE=1`: API bỏ mọi biến dẫn ra ngoài khi khởi động (`packages/shared/src/demo-mode.ts`), web hiện dải
  "MÔI TRƯỜNG ĐÀO TẠO" trên mọi trang và danh sách tài khoản tập ở trang đăng nhập.
- Dữ liệu mẫu (`packages/db/prisma/demo-seed.ts`): 5 cơ sở, 14 ngày lịch sử (đặt phòng, nhận/trả phòng, ghi phí, thu tiền,
  F&B, kiểm toán đêm từng ngày qua API thật nên sổ cân Nợ = Có), khách đang ở, khách đến hôm nay chưa nhận phòng (để tập),
  lịch spa hôm nay và 7 ngày tới, đặt phòng 30 ngày tới, 60 nhân viên mẫu. Tên khách bịa, email `@example.com`.
- Tài khoản tập theo vị trí: `demo.letan`, `demo.letan2`, `demo.buongphong`, `demo.nhahang`, `demo.spa`, `demo.ketoan`,
  `demo.ketoantruong`, `demo.nhansu`, `demo.kho`, `demo.kinhdoanh`, `demo.quanly`, `demo.dieuhanh`, chung mật khẩu `DEMO_PASSWORD`.
  Quản trị bản demo: `admin` / `DEMO_ADMIN_PASSWORD`.
- Module **Bắt đầu** (`/start`, menu tài khoản > Bắt đầu) có bài theo vị trí và nút mở đúng màn hình để làm thử.

## Cài lần đầu (máy chủ VPS)

1. Trỏ tên miền phụ về máy chủ, vd `demo.pms.lecollection.vn` (bản ghi A cùng IP với bản thật).
2. Thêm vào `deploy/.env` (tạo khoá MỚI, không dùng lại khoá của bản thật):

   ```
   DEMO_SITE_ADDRESS=demo.pms.lecollection.vn
   DEMO_PUBLIC_URL=https://demo.pms.lecollection.vn
   DEMO_POSTGRES_PASSWORD=<openssl rand -hex 16>
   DEMO_JWT_SECRET=<openssl rand -hex 32>
   DEMO_PII_ENC_KEY=<openssl rand -base64 32>
   DEMO_ADMIN_PASSWORD=<mật khẩu quản trị bản demo>
   DEMO_PASSWORD=<mật khẩu chung tài khoản tập, từ 8 ký tự>
   # tuỳ chọn: in mật khẩu chung ra trang đăng nhập demo (để trống = người hướng dẫn tự cấp)
   DEMO_PUBLIC_PASSWORD=
   DEMO_RESET_HOUR=3
   ```

3. Dựng dữ liệu mẫu lần đầu (cũng là lệnh làm mới): `bash deploy/demo/reset-demo.sh` (khoảng 1–2 phút),
   rồi `docker compose up -d caddy` để Caddy nhận tên miền demo và lấy chứng chỉ HTTPS.
4. Làm mới mỗi đêm lúc 3:00: `crontab -e`, thêm
   `0 3 * * * cd /opt/lcpms && bash deploy/demo/reset-demo.sh >> deploy/demo/reset.log 2>&1`
   (đổi `/opt/lcpms` thành thư mục mã nguồn trên máy chủ; giờ khớp `DEMO_RESET_HOUR`).

## Lưu ý

- Bản demo dùng chung image với bản thật: cập nhật máy là bản demo cũng lên bản mới (`docker compose --profile demo up -d`).
- Không sao lưu CSDL demo; mỗi lần làm mới là xoá hẳn và dựng lại.
- `demo-seed.ts` tự dừng nếu CSDL đã có đặt phòng hoặc tài khoản không phải demo, để không bao giờ chạy nhầm lên CSDL thật.
- Tắt bản demo: `docker compose --profile demo stop demo-web demo-api demo-redis demo-postgres`.
