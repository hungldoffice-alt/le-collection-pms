# Website lecollection.vn và app khách

Ứng dụng `apps/site` (Next.js + Payload CMS) chạy thành dịch vụ `site` trong cùng bộ Docker với PMS, bật bằng profile `site`.
PMS vẫn chạy như cũ khi không bật profile này.

| Phần | Đường dẫn |
| --- | --- |
| Website 4 ngôn ngữ | `https://lecollection.vn/vi`, `/en`, `/ko`, `/zh` |
| App khách (cài lên màn hình chính) | `https://lecollection.vn/app` |
| Trang quản trị nội dung (CMS) | `https://lecollection.vn/admin` |
| Đặt phòng, thanh toán, nhận phòng | vẫn ở PMS (`SITE_PMS_URL`/book, /pay, /checkin, /stay) |

## Điều kiện trước khi chạy thật

1. **Máy chủ ra được Internet.** Máy HUNGLD hiện chỉ phục vụ trong mạng nội bộ. Website công khai cần IP công khai
   (mở cổng 80 và 443 trên modem về máy) hoặc một máy chủ thuê (VPS). Nếu dùng VPS, PMS có thể ở lại máy nội bộ:
   đặt `SITE_PMS_URL` là địa chỉ PMS khách truy cập được.
2. **Tên miền.** Trỏ bản ghi A của `lecollection.vn` và `www.lecollection.vn` về IP máy chủ. Caddy tự lấy chứng chỉ HTTPS.
3. **PMS phải mở được từ Internet** cho trang đặt phòng `/book` và thanh toán `/pay` (thường là `pms.lecollection.vn`).

## Chạy thử trong mạng nội bộ (chưa có tên miền)

Đặt trong `deploy/.env`: `WEBSITE_ADDRESS=:8081`, `SITE_URL=http://<IP máy>:8081`, `SITE_PMS_URL=<địa chỉ PMS đang dùng trong LAN>`,
mở cổng 8081 trên tường lửa Windows. Website ở `http://<IP máy>:8081/vi`, app khách `http://<IP máy>:8081/app`
(trên http, điện thoại không cài app lên màn hình chính được; cần https khi có tên miền).
Trang quản trị `http://<IP máy>:8081/admin` đăng nhập được từ mọi máy trong mạng: khi `SITE_URL` là http, CMS bỏ kiểm tra nguồn gốc
(trình duyệt không gửi Sec-Fetch-Site trên http nên trước đây đăng nhập xong lại quay về màn đăng nhập); khi `SITE_URL` là https thì kiểm tra bật lại.
Khi có tên miền: đổi `WEBSITE_ADDRESS=lecollection.vn, www.lecollection.vn`, `SITE_URL`, `SITE_PMS_URL` rồi build lại.

## Cài lần đầu

1. Thêm vào `deploy/.env` (xem mẫu cuối `.env.example`):
   ```
   SITE_DB_PASSWORD=<mật khẩu dài>
   SITE_PAYLOAD_SECRET=<openssl rand -hex 32>
   SITE_PMS_URL=https://pms.lecollection.vn
   SITE_URL=https://lecollection.vn
   WEBSITE_ADDRESS=lecollection.vn, www.lecollection.vn
   ```
2. Chạy:
   ```
   docker compose --profile site up -d --build
   ```
   Thứ tự tự động: `site-db-init` tạo tài khoản `lcsite` và schema `site` → `site-migrate` tạo bảng → `site` chạy ở cổng 3100 sau Caddy.
3. Nạp nội dung mặc định (5 cơ sở, hạng phòng, liệu trình, 16 trang thông tin) và tạo tài khoản quản trị CMS đầu tiên:
   ```
   docker compose --profile site run --rm -e SITE_ADMIN_EMAIL=<email> -e SITE_ADMIN_PASSWORD=<mật khẩu> site node_modules/.bin/payload run scripts/seed.ts
   ```
   Chạy lại không ghi đè nội dung đã sửa. Không đặt hai biến email thì vào `/admin` để tạo tài khoản đầu tiên.

## Quản trị từ PMS (đăng nhập chung)

Nhân viên vào PMS → Kinh doanh → **Website (nội dung)**: trang `/admin` hiện trong khung ngay trên trang, đã đăng nhập
bằng tài khoản PMS, không có mật khẩu riêng (có nút Mở trong thẻ mới). Bật bằng hai biến trong `deploy/.env`, rồi `docker compose --profile site up -d --build api web site`:
```
WEBSITE_SSO_SECRET=<openssl rand -hex 32>     # api và site dùng chung, ít nhất 32 ký tự
WEBSITE_ADMIN_URL=http://<IP máy>:8081         # bỏ trống = SITE_URL
```
- Khung chỉ chạy khi PMS và website cùng site: `pms.lecollection.vn` + `lecollection.vn` (https), hoặc cùng máy trong mạng nội bộ (http, khác cổng;
  PMS tự đổi IP trong đường dẫn theo địa chỉ đang mở). Khác site thì trang chỉ còn nút mở thẻ mới. Caddy chỉ cho `SITE_PMS_URL` và cùng máy cổng mặc định
  nhúng `/admin`, `/sso`; đổi `SITE_PMS_URL` hoặc `Caddyfile` thì chạy lại `docker compose --profile site up -d --force-recreate caddy`.
- Quyền `SM.WEBSITE` (quản lý, kinh doanh): soạn, gửi duyệt. Quyền `SM.WEBSITE.APPROVE` (quản lý): chuyển sang Đã duyệt, sửa bài đã
  duyệt, sửa cơ sở / hạng phòng / liệu trình / cài đặt chung, quản lý tài khoản CMS. Quyền đọc lại mỗi lần mở từ PMS.
- PMS ký mã một lần (HMAC-SHA256, hết hạn 60 giây); website kiểm mã, tạo hoặc cập nhật tài khoản CMS theo mã nhân viên PMS
  (email nội bộ `pms-<mã>@sso.lecollection.vn`, mật khẩu ngẫu nhiên không ai biết) rồi đặt phiên đăng nhập. Mỗi lần mở ghi nhật ký `website.sso`.
- Tài khoản CMS tạo bằng email trước đây vẫn dùng được và giữ toàn quyền (dùng khi PMS không chạy).

## Quy trình duyệt nội dung

Trang thông tin, ưu đãi, bài cẩm nang, tin tuyển dụng có trạng thái **Bản nháp → Chờ duyệt → Đã duyệt**. Khách chỉ thấy bản
**Đã duyệt**; khi chưa có, website hiện nội dung mặc định đã kiểm. Trang pháp lý (chính sách, bảo mật dữ liệu) cần pháp chế đọc
trước khi duyệt. Ưu đãi phải có mã giá tương ứng trong PMS; giá thật luôn do PMS tính.

## Cập nhật, sao lưu

- Cập nhật: `git pull` rồi `docker compose --profile site up -d --build` (bảng mới tự tạo qua `site-migrate`).
- Sao lưu: nội dung nằm trong CSDL `lcpms` (schema `site`), nên bản sao lưu hằng đêm của PMS đã gồm website.
  Ảnh tải lên CMS nằm ở `SITE_MEDIA_DIR` (mặc định `deploy/site-media`): đưa thư mục này vào bản sao ngoài máy.
- Sau khi khôi phục bản sao lưu, chạy lại `docker compose --profile site up site-db-init` để trả quyền bảng website cho `lcsite`.
