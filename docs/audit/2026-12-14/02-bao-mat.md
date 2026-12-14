# 02. Bảo mật

Phạm vi: mã nguồn `main` 02a8205, cấu hình triển khai `deploy/`, thư viện (pnpm audit), máy HUNGLD (chỉ đọc tên biến, không đọc giá trị khoá).

## Điểm tốt đã có (không cần làm lại)

- Mọi API mặc định phải đăng nhập; route không khai báo `@Allow` chỉ ADMIN dùng được (an toàn khi quên khai báo).
- Token đăng nhập nằm trong cookie httpOnly, `sameSite=lax`, `secure` theo `COOKIE_SECURE`; phiên theo thiết bị, thu hồi được; đổi mật khẩu / khoá tài khoản là token cũ hết hiệu lực.
- Khoá đăng nhập sai nhiều lần; bắt buộc 2 lớp theo vai trò (`MFA_ENFORCE_ROLES`).
- Webhook SePay / Casso: chưa cấu hình khoá thì trả 503 (không nhận bừa), có kiểm chữ ký, giới hạn tần suất.
- `JWT_SECRET`, `CLOCK_CHECKPOINT_SECRET` thiếu thì API production không chạy.
- Số giấy tờ khách mã hoá AES-256-GCM, che số trên giao diện, nhật ký xem số đầy đủ.
- Không thấy SQL ghép chuỗi từ dữ liệu người dùng (2 chỗ `$queryRawUnsafe` chỉ ghép hằng số / số mili giây nội bộ).
- Không có khoá bí mật trong mã (`check-secrets` ĐẠT).

## Phát hiện

| Mức | Mã | Vấn đề | Trạng thái |
|---|---|---|---|
| Nghiêm trọng | S1 | **Next.js 14.2.35 có 3 lỗ hổng mức critical, 9 mức high**; dòng 14.x không còn bản vá (bản vá chỉ có từ 15.5.24 / 15.5.28). Hai lỗi RCE nằm ở bộ tối ưu ảnh `/_next/image`, mở công khai không cần đăng nhập (đã thử: trả 200). Lỗi RCE thứ ba chỉ khi chạy web trên ổ đĩa Windows (HUNGLD chạy trong Docker Linux nên không dính). | **Đã giảm thiểu trong PR**: tắt bộ tối ưu ảnh (`images.unoptimized`), `/_next/image` trả 404. PMS không dùng `next/image` nên không ảnh hưởng giao diện. Nâng cấp Next 15/16 vẫn cần làm (S2). |
| Cao | S2 | Còn 9 lỗi high của Next 14 (DoS Server Components, SSRF khi dùng middleware rewrite, cache poisoning). Rủi ro thấp khi PMS chỉ mở trong mạng nội bộ, cao hơn nếu mở ra Internet bằng tên miền. | Đề xuất: nâng Next lên 15.5.x mới nhất thành một PR riêng (đổi lớn: `cookies()`/`headers()` thành async). Chưa làm trong lần này. |
| Cao | S3 | **Tự cấp quyền**: tài khoản có quyền SYS.USER mà không phải quản trị toàn chuỗi (vd chức danh Trưởng CNTT) tự gán thêm chức danh Kế toán trưởng / vai trò Kế toán cho chính mình, hoặc thêm quyền duyệt lương vào chức danh mình đang giữ. Đã viết test chứng minh: trước khi sửa trả 200. | **Đã sửa trong PR**: không tự đổi vai trò / chức danh của chính mình, không sửa chức danh mình đang giữ; quản trị toàn chuỗi vẫn làm được. Test `access.spec.ts` bổ sung. |
| Trung bình | S4 | Không có chống nhúng trang (clickjacking): thiếu `X-Frame-Options` / `frame-ancestors`. | **Đã sửa trong PR**: Caddy thêm `X-Frame-Options SAMEORIGIN` và `Content-Security-Policy: frame-ancestors 'self'` cho mọi đường trừ `/book` (để ngỏ nếu website nhúng khung đặt phòng). Xem trước bản in (iframe cùng địa chỉ) vẫn chạy. `caddy validate` ĐẠT. |
| Trung bình | S5 | `nodemailer` 6.x có 4 lỗi high (DoS khi phân tích địa chỉ email, bỏ qua giới hạn đọc tệp). | Đề xuất nâng `nodemailer` ≥ 10.0.6 khi bật SMTP (hiện máy HUNGLD chưa cấu hình `SMTP_URL`). |
| Thấp | S6 | `exceljs > unzipper` (zip slip), `prisma > effect / deepmerge-ts` (ReDoS, stack), `socket.io-client > ws` (DoS phía trình duyệt). Không có đường khai thác thực tế trong PMS (exceljs đọc trong bộ nhớ, prisma chỉ chạy CLI). | Theo dõi, nâng khi các gói cha ra bản mới. |
| Thấp | S7 | Chưa có Content-Security-Policy đầy đủ (script-src). | Để sau: cần rà lại script nội tuyến của Next. |
| Thấp | S8 | Người giữ SYS.USER đặt lại được mật khẩu của mọi tài khoản không phải quản trị (kể cả Kế toán trưởng) rồi đăng nhập thay. Có ghi nhật ký nhạy cảm. | Đúng thiết kế (CNTT cấp lại mật khẩu). Khuyến nghị: chỉ giao SYS.USER cho 1–2 người, xem nhật ký `user.update` hằng tuần. |

## Việc anh cần làm trước go-live (không sửa bằng code được)

1. Khoá các tài khoản thử `demo.*`, `gon.*` (Quản trị → Tài khoản → Khoá). Cách kiểm: chạy kiểm tra cutover, mục "Tài khoản đang mở nhưng chưa từng đăng nhập".
2. Đặt `MFA_ENFORCE_ROLES=ADMIN,ACCOUNTANT,MANAGER` để bắt buộc xác thực 2 lớp cho tài khoản quản trị, kế toán, quản lý.
3. Chép `GUEST_PII_ENC_KEY` vào trình quản lý mật khẩu rồi xoá bản trong OneDrive (`LeCollection-GUEST_PII_ENC_KEY.txt`). Mất khoá này là mất số giấy tờ khách đã mã hoá.
4. Đổi mật khẩu `admin` ban đầu (`SEED_ADMIN_PASSWORD`) sau lần đăng nhập đầu trên CSDL mới.
