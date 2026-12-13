# HTTPS cho PMS

PMS phải chạy HTTPS khi vận hành thật. Trên http:

- Mật khẩu, số CCCD, folio đi qua mạng dạng chữ thường, ai cùng Wi-Fi cũng đọc được.
- Trình duyệt chặn camera trực tiếp: quét CCCD/hộ chiếu và quay video kiểm phòng chỉ còn nút chụp ảnh.
- Cookie đăng nhập không đặt được cờ `Secure`.

Mọi truy cập đi qua Caddy (`deploy/Caddyfile`). Web gọi API bằng đường tương đối `/api`, nên chỉ cần Caddy có HTTPS là đủ, không phải build lại web.

## Chọn một trong hai cách

| | Cách A: chứng chỉ nội bộ (LAN) | Cách B: tên miền thật |
| --- | --- | --- |
| Hợp với | Máy chủ chỉ phục vụ trong mạng cơ sở | Cần vào từ ngoài: cơ sở khác, khách quét QR bằng 4G, webhook ngân hàng |
| Cần | Địa chỉ IP cố định cho máy chủ | Tên miền (vd `pms.lecollection.vn`) trỏ về máy, mở cổng 80 và 443 trên router |
| Cài lên máy nhân viên | Chứng chỉ gốc, một lần mỗi máy | Không |
| Gia hạn | Caddy tự làm | Caddy tự làm (Let's Encrypt) |

Có thể dùng cả hai cùng lúc: `SITE_ADDRESS=pms.lecollection.vn, 192.168.1.10`.

## Cách A: chứng chỉ nội bộ

1. Đặt IP cố định cho máy chủ trên router (ví dụ `192.168.1.10`).
2. Trong `deploy/.env`:

   ```
   SITE_ADDRESS=192.168.1.10, http://192.168.1.10
   PUBLIC_WEB_URL=https://192.168.1.10
   ```

   Phần `http://192.168.1.10` giữ http chạy song song trong lúc cài chứng chỉ cho các máy, nên chưa đổi `COOKIE_SECURE` (đặt 1 thì đăng nhập bằng http không được).

   Địa chỉ IP luôn dùng chứng chỉ nội bộ. Muốn dùng tên như `pms.lan` thì đặt thêm `CADDY_TLS=tls internal` và khai tên đó trong DNS của router.
3. `docker compose up -d caddy`.
4. Cài chứng chỉ gốc lên từng máy. Mở `https://192.168.1.10/lc-root-ca.crt`, bỏ qua cảnh báo một lần để tải tệp `le-collection-root-ca.crt`:
   - **Windows**: mở tệp > Install Certificate > Local Machine > Place all certificates in: *Trusted Root Certification Authorities*. Mở lại trình duyệt.
   - **iPhone/iPad**: mở tệp bằng Safari > Cài đặt > Đã tải về hồ sơ > Cài đặt. Sau đó Cài đặt > Cài đặt chung > Giới thiệu > Cài đặt tin cậy chứng nhận > bật cho "Caddy Local Authority".
   - **Android**: Cài đặt > Bảo mật > Mã hoá và thông tin xác thực > Cài đặt chứng chỉ > Chứng chỉ CA > chọn tệp.
   - **macOS**: mở tệp > Keychain *System* > nhấp đúp chứng chỉ > Trust > Always Trust.
5. Kiểm tra: `https://192.168.1.10` hiện ổ khoá, không cảnh báo. Mở Đặt phòng > Quét CCCD: có nút camera trực tiếp.
6. Khi mọi máy đã vào được bằng https, bỏ http: đặt `SITE_ADDRESS=192.168.1.10` và `COOKIE_SECURE=1`, rồi `docker compose up -d caddy web api`. Từ đây http tự chuyển sang https.

Chứng chỉ gốc nằm trong volume `caddydata`. Đừng xoá volume này: xoá đi thì Caddy tạo chứng chỉ gốc mới và phải cài lại trên mọi máy. Tệp `/lc-root-ca.crt` là chứng chỉ công khai, không phải khoá bí mật, nên phát cho nhân viên là an toàn.

## Cách B: tên miền thật

1. Tạo bản ghi DNS `A pms.lecollection.vn → <IP công khai của cơ sở>`. Mở cổng 80 và 443 trên router về máy chủ.
2. Trong `deploy/.env`:

   ```
   SITE_ADDRESS=pms.lecollection.vn
   PUBLIC_WEB_URL=https://pms.lecollection.vn
   COOKIE_SECURE=1
   ```
3. `docker compose up -d caddy web api`. Caddy lấy chứng chỉ trong vài giây, xem `docker compose logs caddy`.

Không mở được cổng 80/443 (nhà mạng chặn, IP động)? Dùng Cloudflare Tunnel như mục 6 của `deploy/README.md`.

## Bật HSTS sau khi đã ổn

HSTS bảo trình duyệt chỉ dùng https cho tên miền này. Một khi đã bật, trình duyệt từ chối http trong suốt thời gian `max-age`, kể cả khi bạn tắt HTTPS. Vì vậy chỉ bật khi mọi máy đã vào được bằng https ít nhất vài ngày:

```
HSTS_MAX_AGE=31536000
```

Trình duyệt bỏ qua HSTS trên địa chỉ IP, nên với cách A chỉ có tác dụng khi dùng tên (`pms.lan`). Muốn gỡ: đặt `HSTS_MAX_AGE=0`, trình duyệt quên khi vào lại bằng https.

## Các biến

| Biến | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `SITE_ADDRESS` | `:80` | Địa chỉ Caddy phục vụ, cách nhau dấu phẩy. `:80` = chỉ http; thêm `http://<địa chỉ>` = giữ http song song |
| `CADDY_TLS` | trống | `tls internal` = ép chứng chỉ nội bộ cho một tên miền |
| `HSTS_MAX_AGE` | `0` | Số giây HSTS; 0 = tắt |
| `COOKIE_SECURE` | `0` | `1` khi chạy HTTPS |
| `PUBLIC_WEB_URL` | | Địa chỉ in trong QR, liên kết hoá đơn, khảo sát: phải là `https://...` |
