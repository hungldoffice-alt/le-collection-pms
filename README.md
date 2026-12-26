# Le Collection Multi-Property PMS

Hệ thống quản lý khách sạn (PMS) cho chuỗi Le Collection tại Phú Quốc, một pháp nhân, 5 cơ sở:

| Mã | Cơ sở |
|---|---|
| `LE_BOUTIQUE` | Le Boutique Hotel Phú Quốc |
| `LE_GARDEN` | Le Garden Resort & Spa |
| `LE_LODGE` | Le Lodge & Glamping Cây Sao |
| `LE_JARDIN` | Le Boutique Villa Jardin Phú Quốc (villa nguyên căn / theo phòng) |
| `LE_HARMONY` | Le Harmony Spa & Wellness (spa độc lập, liên kết mọi phòng) |

## Kiến trúc

```
apps/
  api/   NestJS + TypeScript + Prisma: REST, WebSocket
  mcp/   MCP server chỉ đọc cho OpenClaw và trợ lý AI (xem apps/mcp/README.md)
  web/   Next.js 15 App Router + Tailwind + shadcn/ui: lễ tân, sơ đồ phòng (tape chart)
packages/
  db/      Prisma schema, migration, seed 5 cơ sở
  shared/  Tiền tệ (bigint), ngày kinh doanh, mã bộ phận USALI, tài khoản TT99
```

Hạ tầng: PostgreSQL 16 và Redis 7 (`docker-compose.yml`).

## Cài máy chủ chạy thử (Docker)

Bộ cài đầy đủ cho Windows (Docker Desktop) hoặc Linux nằm ở [`deploy/README.md`](deploy/README.md):
`cd deploy && docker compose up -d --build`. Gồm PostgreSQL, Redis, API, web, cổng vào Caddy, sao lưu hằng đêm, MCP tuỳ chọn.

## Chạy trên máy

Yêu cầu: Node 22+, pnpm 10, Docker.

```bash
cp .env.example .env
cp .env.example packages/db/.env
docker compose up -d
pnpm install
pnpm db:deploy      # áp dụng migration
pnpm db:seed        # tạo 5 cơ sở, loại phòng, phòng
pnpm dev            # API http://localhost:4000/api, web http://localhost:3000
```

Kiểm thử: `pnpm test`. Test API tự tạo một CSDL tạm `lcpms_test_<thời gian>` nên không đụng dữ liệu thật (cần `psql` trong PATH).

## Đăng nhập và phân quyền

- Lần đầu chạy `pnpm db:seed` tạo tài khoản `admin` (mật khẩu theo `SEED_ADMIN_PASSWORD`, hoặc in ra màn hình). Đổi mật khẩu ngay sau khi đăng nhập.
- Đăng nhập `POST /api/auth/login` trả JWT (mặc định 12 giờ). Mọi API cần `Authorization: Bearer <token>`, trừ webhook ngân hàng và trang QR thanh toán của khách.
- Vai trò gán theo từng cơ sở (hoặc toàn chuỗi): `ADMIN`, `MANAGER`, `FRONT_OFFICE`, `ACCOUNTANT`, `HOUSEKEEPING`. Quyền được kiểm theo cơ sở của dữ liệu (đặt phòng, folio, Night Audit…), nên lễ tân Le Boutique không xem được folio Le Garden.
- Route chưa khai báo quyền mặc định chỉ ADMIN dùng được. Mọi thao tác ghi `audit_logs` kèm tên người làm.

| Chức năng | Lễ tân | Kế toán | Quản lý | Buồng phòng |
|---|---|---|---|---|
| Đặt, huỷ, nhận, trả phòng | ✓ | | ✓ | |
| Xem folio, ghi phát sinh, thu tiền, tạo QR | ✓ | ✓ | ✓ | |
| Giảm trừ / điều chỉnh | | ✓ | ✓ | |
| Night Audit | ✓ | ✓ | ✓ | |
| File MISA, giao dịch ngân hàng | | ✓ | ✓ | |
| Sơ đồ phòng | ✓ | ✓ | ✓ | ✓ |
| Quản lý tài khoản | chỉ ADMIN | | | |

Vai trò `VIEWER` (chỉ xem, dành cho trợ lý AI OpenClaw và ban giám đốc): đọc được mọi API `GET` của cơ sở được gán,
mọi thao tác ghi đều bị chặn. Không đọc được các route đánh dấu `@Sensitive()` (hồ sơ khách đầy đủ, khai báo lưu trú,
nhân sự, chia phí phục vụ, xuất dữ liệu cá nhân) và không đọc được sổ sách kế toán.

## API hiện có (PR1)

| Phương thức | Đường dẫn | Việc |
|---|---|---|
| POST | `/api/auth/login` | Đăng nhập, nhận JWT |
| GET | `/api/auth/me` | Tài khoản đang đăng nhập |
| POST | `/api/auth/change-password` | Đổi mật khẩu |
| GET/POST/PATCH | `/api/users` | Quản lý tài khoản, vai trò (ADMIN) |
| GET | `/api/properties` | Danh sách cơ sở và ngày kinh doanh |
| GET | `/api/properties/:id/grid?from&to` | Sơ đồ phòng theo đêm |
| GET | `/api/properties/:id/inventory?from&to` | Số phòng trống theo loại phòng |
| POST | `/api/reservations` | Đặt phòng (chống overbooking) |
| GET | `/api/reservations/:id` | Xem đặt phòng |
| POST | `/api/reservations/:id/cancel` | Hủy và trả phòng về kho |
| GET | `/api/folios/:id` | Folio và tổng tiền |
| POST | `/api/folios/:id/charges` | Ghi doanh thu (tách Net / SC 5% / VAT) |
| POST | `/api/folio-lines/:id/rebate` | Giảm trừ (Rebate) hoặc điều chỉnh (Adjustment) |
| POST | `/api/folios/:id/payments` | Thu tiền (số âm = hoàn tiền) |
| POST | `/api/reservations/:id/check-in` | Nhận phòng (đúng ngày đến) |
| POST | `/api/reservations/:id/check-out` | Trả phòng (folio phải hết số dư) |
| GET | `/api/properties/:id/night-audit/preview` | Việc còn tồn trước khi chốt ngày |
| POST | `/api/properties/:id/night-audit` | Chạy Night Audit 5 bước (`markNoShows`) |
| GET | `/api/properties/:id/night-audits` | Lịch sử chốt ngày |
| GET | `/api/night-audits/:id` | Báo cáo và bút toán của một ngày |
| GET | `/api/night-audits/:id/misa.csv` | File bút toán tổng hợp nhập MISA |
| POST | `/api/folios/:id/payment-requests` | Tạo mã VietQR động (mặc định = số dư folio) |
| GET | `/api/payment-requests/:ref` | Trạng thái một mã thanh toán |
| POST | `/api/webhooks/sepay` | Webhook SePay (API Key hoặc HMAC-SHA256) |
| POST | `/api/webhooks/casso` | Webhook Casso v2 (X-Casso-Signature) |
| GET | `/api/bank-transactions?status=UNMATCHED` | Giao dịch ngân hàng chưa khớp |
| POST | `/api/bank-transactions/:id/match` | Kế toán gán tay giao dịch vào folio |

WebSocket (socket.io) ở namespace `/realtime`: gửi `subscribe` với `{ rooms: ["pay:<ref>", "folio:<id>", "property:<id>"] }`, nhận sự kiện `payment.received`.

## Đặt phòng online (booking engine)

API công khai cho website, trang mẫu ở `/book`:

| Phương thức | Đường dẫn | Việc |
|---|---|---|
| GET | `/api/booking/availability?propertyId&checkIn&checkOut` | Hạng phòng còn trống cả kỳ, kèm giá |
| POST | `/api/booking/holds` | Giữ một phòng của hạng đã chọn trong `ONLINE_HOLD_SECONDS` (mặc định 600 giây) |
| GET | `/api/booking/holds/:token` | Còn giữ hay đã hết hạn |
| POST | `/api/booking/holds/:token/confirm` | Khách điền thông tin, đồng ý xử lý dữ liệu, xác nhận; trả mã VietQR tổng tiền |
| POST | `/api/booking/holds/:token/release` | Khách huỷ giữ chỗ |

Phòng giữ là đặt phòng `TENTATIVE` có đêm thật trong `room_nights`, nên không thể bán trùng với lễ tân hay OTA. Redis lưu mã giữ chỗ (băm SHA-256) với TTL, giới hạn số lần giữ theo IP (`HOLD_RATE_LIMIT`/phút), và khoá phân tán để chỉ một tiến trình chạy tác vụ dọn. Tác vụ dọn chạy mỗi `HOLD_SWEEP_INTERVAL_MS` (mặc định 30 giây), huỷ các hold quá hạn và nhả phòng.

## Thanh toán VietQR

1. Lễ tân tạo mã: hệ thống sinh `payment_ref` dạng `LCxxxxxxxx` và chuỗi VietQR chuẩn NAPAS (số tiền, nội dung) cho tài khoản trong `VIETQR_ACCOUNT_NO`.
2. Khách quét QR ở trang `/pay/<ref>` (quầy, gửi Zalo, hoặc QR trong phòng).
3. Ngân hàng báo tiền vào qua SePay hoặc Casso → `/api/webhooks/...`. Hệ thống tìm mã trong nội dung, ghi Payment VIETQR vào folio, cập nhật PAID/PARTIAL và đẩy sự kiện realtime.
4. Mỗi giao dịch ngân hàng chỉ xử lý một lần (`UNIQUE(provider, provider_txn_id)`). Giao dịch không có mã hoặc folio đã đóng nằm ở `UNMATCHED` để kế toán gán tay.

## Night Audit 5 bước

1. Kiểm tra: khách đến chưa nhận phòng (cho phép đánh no-show), khách đến hạn chưa trả phòng (chặn).
2. Ghi tiền phòng đêm nay cho mọi phòng có khách, chống ghi trùng bằng `source_key`.
3. Chốt sổ: gắn `night_audit_id` cho mọi dòng folio và thanh toán đến hết ngày.
4. Thống kê (công suất, ADR, RevPAR, doanh thu theo USALI) và bút toán tổng hợp.
5. Chuyển ngày kinh doanh.

Cả 5 bước chạy trong một transaction, khoá độc quyền dòng cơ sở. Ghi tiền, thu tiền, nhận và trả phòng khoá chia sẻ cùng dòng đó, nên thao tác đến giữa lúc chốt sẽ chờ rồi ghi vào ngày mới.

Bút toán mặc định (sửa ở `packages/shared/src/journal.ts`): doanh thu Nợ 131 / Có 511x hoặc 711; phí phục vụ Nợ 131 / Có 3388; VAT Nợ 131 / Có 33311; thu tiền Nợ 1111 hoặc 1121 / Có 131. Mã thống kê là bộ phận USALI.

## Buồng phòng (Housekeeping)

Màn hình điện thoại cho nhân viên: `/hk`. Night Audit tự chuyển phòng khách ở tiếp sang **Bẩn**.

Luồng trạng thái: `DIRTY → CLEANING → CLEAN → INSPECTED`, CLEAN/INSPECTED có thể trả về DIRTY (kiểm chưa đạt). `INSPECTED` chỉ HOUSEKEEPING/MANAGER; `OUT_OF_SERVICE` chỉ MANAGER/lễ tân. `OUT_OF_ORDER` chỉ đặt qua lệnh OOO (khóa phòng khỏi bán bằng `room_nights`, từ chối nếu phòng hoặc phòng liên kết đang có khách).

| Phương thức | Đường dẫn | Ghi chú |
|---|---|---|
| GET | `/api/properties/:propertyId/housekeeping?mine=1` | Bảng phòng: trạng thái dọn, trạng thái lễ tân (trống, có khách, khách đến, sắp trả…), độ ưu tiên, người được giao |
| POST | `/api/rooms/:id/hk-status` | `{ status }`, phát sự kiện `room.status` qua WebSocket |
| POST | `/api/properties/:propertyId/housekeeping/assign` | Phân phòng cho nhân viên trong ngày kinh doanh |
| POST | `/api/rooms/:id/out-of-order` | `{ from, to, reason }` (to không tính) |
| POST | `/api/out-of-orders/:id/return` | Trả phòng về sử dụng, phòng chuyển Bẩn |
| GET | `/api/properties/:propertyId/out-of-orders` | Danh sách phòng hỏng |

## Spa (Le Harmony)

Màn hình `/spa`: dòng thời gian theo kỹ thuật viên, đặt lịch theo giờ trống, đón khách, hoàn tất và thu tiền. Giờ mở cửa mặc định 09:00–22:00 (giờ Việt Nam); mỗi dịch vụ có thời gian dọn phòng (buffer) sau ca.

- Chống trùng lịch: exclusion constraint (btree_gist) trên khoảng `[starts_at, blocked_until)` cho từng kỹ thuật viên và từng phòng trị liệu, cộng khoá advisory theo spa để nhiều người đặt cùng lúc không bị deadlock.
- Tự xếp: chọn kỹ thuật viên rảnh ít lịch nhất trong ngày (theo giới tính nếu khách yêu cầu) và phòng trị liệu đúng loại (`resource_kind`: ROOM, FOOT…).
- Hoàn tất `ROOM`: ghi dòng bộ phận SPA (USALI SPA, TK 5113) vào folio đang mở của khách đang lưu trú ở bất kỳ cơ sở nào, theo ngày kinh doanh của cơ sở đó. `SPA`: mở folio vãng lai tại spa, thu tiền mặt/VietQR, thu đủ thì `POST /api/folios/:id/close`.
- Khuyến mãi: `discountPct` + `discountNote` khi đặt lịch; lễ tân tối đa 20%, cao hơn cần MANAGER.
- Vai trò mới `SPA` (lễ tân spa): đặt lịch, ghi tiền, thu tiền folio của spa; không xem được folio khách sạn.

| Phương thức | Đường dẫn | Ghi chú |
|---|---|---|
| GET | `/api/properties/:propertyId/spa/catalog` | Dịch vụ, kỹ thuật viên, phòng trị liệu |
| POST | `/api/properties/:propertyId/spa/services` · `PATCH /api/spa-services/:id` | Quản lý bảng giá (MANAGER) |
| POST | `/api/properties/:propertyId/spa/therapists` · `.../spa/resources` | MANAGER |
| GET | `/api/properties/:propertyId/spa/appointments?date=` | Lịch trong ngày + tổng doanh thu |
| GET | `/api/properties/:propertyId/spa/availability?serviceId=&date=&gender=` | Giờ trống mỗi 15 phút |
| POST | `/api/properties/:propertyId/spa/appointments` | `{ serviceId, startsAt, therapistId?, therapistGender?, reservationId? hoặc guestName }` |
| GET | `/api/properties/:propertyId/spa/in-house?q=` | Khách đang lưu trú (tên, số phòng) |
| POST | `/api/spa-appointments/:id/status` | CHECKED_IN, IN_PROGRESS, CANCELLED (cần lý do), NO_SHOW |
| POST | `/api/spa-appointments/:id/complete` | `{ settlement: ROOM \| SPA }`, ghi tiền đúng một lần |

## F&B (nhà hàng, bar, room service)

Màn hình `/fnb` cho máy tính bảng: sơ đồ bàn, thực đơn dạng nút bấm, order đang phục vụ, tính tiền. Thực đơn seed là dữ liệu mẫu.

- Mỗi bàn tối đa một order mở (partial unique index). Món chụp tên và giá lúc gọi.
- Báo bếp: đánh dấu món mới, phát sự kiện `fnb.ticket` qua WebSocket phòng `property:<id>` (cho màn hình bếp sau này).
- Huỷ món: chưa báo bếp thì phục vụ tự huỷ; đã báo bếp cần quản lý và lý do, ghi audit_logs (sensitive).
- Giảm giá theo order: phục vụ tối đa 20%, cao hơn cần quản lý; giảm giá chia theo bộ phận bằng phương pháp số dư lớn nhất.
- Tính tiền: mỗi bộ phận (đồ ăn, đồ uống, rượu VAT 10%) một dòng folio, đúng một lần (`sourceKey FNB:<order>:<bộ phận>`). `ROOM`: vào folio khách đang lưu trú ở bất kỳ cơ sở nào; `DIRECT`: folio vãng lai, thu tiền mặt/VietQR rồi đóng.
- Vai trò mới `FNB` (phục vụ, thu ngân).

| Phương thức | Đường dẫn | Ghi chú |
|---|---|---|
| GET | `/api/properties/:propertyId/fnb/outlets` | Điểm bán, bàn, order đang mở |
| GET | `/api/fnb-outlets/:id/menu` · POST `/api/fnb-outlets/:id/items` · PATCH `/api/fnb-items/:id` | Thực đơn (sửa: MANAGER) |
| POST | `/api/fnb-outlets/:id/checks` | Mở order `{ tableId?, covers?, reservationId?, guestName? }` |
| GET | `/api/fnb-checks/:id` | Order, món, tổng tiền theo bộ phận |
| POST | `/api/fnb-checks/:id/items` · `/send` · `/discount` · `/transfer` · `/void` · `/settle` | Gọi món, báo bếp, giảm giá, chuyển bàn, huỷ order, tính tiền |
| POST | `/api/fnb-check-items/:id/void` | Huỷ món `{ reason }` |
| GET | `/api/properties/:propertyId/fnb/in-house?q=` | Khách đang lưu trú trong chuỗi |

## Quỹ phí phục vụ 5% (SC) và nhân viên

Màn hình `/sc` (quản lý, kế toán): tab Chia quỹ phí phục vụ và tab Nhân viên.

- Quỹ tháng = tổng `service_charge` trên các dòng folio của cơ sở có `night_audit_id` (đã chốt sổ) trong tháng, gồm giảm trừ/điều chỉnh; trừ phần giữ lại (%, vd quỹ đền bù hư hỏng).
- Điểm = hệ số bậc × ngày công (bước 0,5) × KPI %; tiền = quỹ × điểm ÷ tổng điểm, chia theo số dư lớn nhất nên tổng khớp từng đồng.
- Kỳ mới tự đưa nhân viên đang làm (kể cả nghỉ phép, nghỉ việc trong tháng) với ngày công mặc định theo thời gian làm việc trong tháng.
- Duyệt (MANAGER) chỉ khi cả tháng đã qua Night Audit; duyệt xong khoá. Xuất CSV (UTF-8 BOM) cho kế toán lương, bút toán gợi ý Nợ 3388 / Có 334.
- Bậc mẫu B1–B5 (hệ số 0,8–2,0) trong seed: chỉnh theo quy chế lương của công ty.

| Phương thức | Đường dẫn | Ghi chú |
|---|---|---|
| GET | `/api/sc-grades` | Bậc, hệ số |
| GET/POST | `/api/properties/:propertyId/employees` · PATCH `/api/employees/:id` | Hồ sơ nhân viên (sửa: MANAGER) |
| GET/POST | `/api/properties/:propertyId/sc-periods` | Kỳ chia theo tháng `{ month, retainPct? }` |
| GET | `/api/sc-periods/:id` · `/export.csv` | Bảng chia, file lương |
| PATCH | `/api/sc-periods/:id/entries` | `{ entries: [{ employeeId, workDays, kpiPct, note? }] }` |
| POST | `/api/sc-periods/:id/recompute` · `/approve` | Cập nhật quỹ, duyệt và khoá |

## Kinh doanh B2B (LC-SALES)

Màn hình `/sales`, vai trò mới `SALES`.

- **Đối tác** (`/sales/agents`): đại lý lữ hành (TA), công ty lữ hành giá net (TO), OTA, doanh nghiệp, dùng chung cả chuỗi. Có mã số thuế, người liên hệ, hạn thanh toán.
- **Hợp đồng** (`/properties/:id/contracts`): mỗi hợp đồng thuộc một cơ sở và có:
  - thời hạn hiệu lực;
  - giá theo hạng phòng (đã gồm phí phục vụ và VAT);
  - loại giá: `NET` (không có hoa hồng) hoặc `COMMISSION` (có % hoa hồng);
  - số ngày cut-off để nhả allotment.
- **Allotment** (`PUT /contracts/:id/allotments`): số phòng giữ cho đối tác theo hạng phòng và theo đêm.
  - Tổng allotment của các hợp đồng không được vượt số phòng thật của hạng.
  - Không giảm được xuống dưới số phòng đối tác đã bán.
  - Phần chưa bán tự nhả khi ngày kinh doanh cộng số ngày cut-off vượt qua đêm đó. Mốc này tính từ ngày kinh doanh nên không cần tác vụ chạy nền.
  - Kênh bán online (`/booking`) không bán phần đang giữ cho đối tác.
  - **Mua đứt (hard block)**: hợp đồng `allotmentKind: HARD` không tự nhả. Chỉ quản lý được nhả bớt, phải ghi lý do, và không nhả được đêm đã qua. `GET /contracts/:id/hard-block-statement` lập bảng kê đêm phòng không dùng nhân giá hợp đồng để thu của đối tác.
- **Đặt phòng theo hợp đồng** (`POST /contracts/:id/reservations`):
  - Lấy giá hợp đồng, ghi đối tác và mã voucher vào đặt phòng.
  - Không được lấn vào allotment đang giữ cho đối tác khác.
  - Báo đặt phòng nằm trong hay ngoài allotment.
- **Bảng allotment** (`/properties/:id/allotment-board`): theo hạng phòng và đêm, gồm phòng trống, phòng đang giữ, phòng đã bán trên tổng allotment, và phòng còn bán công khai.
- **Hoa hồng**:
  - `POST /properties/:id/commissions/accrue` ghi nhận hoa hồng cho các đặt phòng đã trả phòng mà mọi folio đã đóng. Cơ sở tính là doanh thu phòng net (bộ phận ROOM). Chạy lại nhiều lần không ghi trùng.
  - Kế toán đánh dấu đã chi kèm số chứng từ.
  - Có xuất bảng kê CSV.
  - Quản lý huỷ được dòng hoa hồng chưa chi.

## Khai báo lưu trú và dữ liệu cá nhân khách

Màn hình `/residence` (lễ tân, quản lý) và `/privacy` (quản lý).

- **Người lưu trú**: mỗi đặt phòng có danh sách người ở thực tế (`stay_occupants`): họ tên, giới tính, ngày sinh, quốc tịch (mã ISO 2 chữ), CCCD 12 số hoặc hộ chiếu, nơi thường trú; khách nước ngoài thêm loại thị thực, ngày và cửa khẩu nhập cảnh. `GET/PUT /reservations/:id/occupants`. Khách chính được điền sẵn từ hồ sơ khách, và giấy tờ khách chính được lưu lại vào hồ sơ.
- **Danh sách theo ngày**: `GET /properties/:id/residence?date=` gồm mọi đặt phòng đã nhận phòng có đêm đó, báo người thiếu thông tin và phòng còn thiếu người so với số khách trên đặt phòng.
- **File khai báo**: `GET /properties/:id/residence.csv?date=&kind=VN|FOREIGN&pending=1`, CSV có BOM mở bằng Excel. Khách Việt Nam theo các trường thông báo lưu trú, khách nước ngoài theo mẫu NA17. Chỉ người đủ thông tin mới vào file; header `X-Skipped` cho biết số người bị bỏ qua. Mỗi lần xuất được ghi nhật ký.
- **Đánh dấu đã khai**: `POST /properties/:id/residence/declare`. Sửa bất kỳ thông tin nào của một người sau khi đã khai thì người đó quay về trạng thái chưa khai.
- Nhận phòng không bị chặn khi thiếu giấy tờ; danh sách báo đỏ cho tới khi khai xong.
- **Quyền của khách (Luật BVDLCN 2025)**:
  - `GET /privacy/guests?q=`: tìm khách, kết quả đã che bớt, chỉ trong các cơ sở người dùng quản lý.
  - `GET /privacy/guests/:id/export`: xuất toàn bộ dữ liệu của một khách (JSON).
  - `PUT /privacy/guests/:id/consent`: ghi nhận hoặc rút đồng ý.
  - `POST /privacy/guests/:id/anonymize`: ẩn danh, bắt buộc ghi lý do.
- **Ẩn danh**: gỡ tên, điện thoại, email, giấy tờ, ngày sinh, địa chỉ của khách và người đi cùng, cả trên lịch spa và phiếu F&B. Giữ lại số tiền, ngày ở và quốc tịch vì chứng từ kế toán phải lưu đủ thời hạn. Không ẩn danh được khi khách còn đặt phòng hiệu lực hoặc folio chưa đóng.
- **Hết thời hạn lưu trữ**: `POST /privacy/retention` (chỉ ADMIN, có `dryRun`) ẩn danh hàng loạt khách có lần ở cuối trước mốc `GUEST_RETENTION_MONTHS` (mặc định 36 tháng).

## Sổ kế toán TT99 (phần 1: sổ cái)

Màn hình `/accounting` (kế toán, quản lý): Sổ nhật ký chung, Sổ cái / sổ quỹ / sổ tiền gửi, Bảng cân đối phát sinh, Kỳ kế toán, Hệ thống tài khoản.

- **Hệ thống tài khoản** theo TT99/2025 (`CHART_TT99` trong `@lc/shared`), seed sẵn, kế toán mở thêm tài khoản chi tiết. Tài khoản cha có con thì không hạch toán trực tiếp.
- **Chứng từ**: PT, PC (tiền mặt), BC, BN (ngân hàng), TH (tổng hợp), NA (Night Audit), KC (kết chuyển). Số chứng từ `PT2612-0001` theo loại và tháng, không trùng, không nhảy số.
- **Không sửa, không xoá**: trigger PostgreSQL chặn UPDATE/DELETE, chặn bút toán lệch Nợ/Có, chặn ghi vào kỳ đã khoá. Sai thì lập bút toán đảo (`POST /accounting/entries/:id/reverse`).
- **Tự động ghi sổ**: Night Audit ghi chứng từ NA trong cùng giao dịch; duyệt quỹ SC ghi Nợ 3388 / Có 334; hoa hồng đối tác ghi Nợ 6417 / Có 331 khi phát sinh và chứng từ BN khi chi. Mỗi nguồn chỉ ghi một lần (`source_ref`). `POST /accounting/backfill-night-audits` (ADMIN) ghi bù các Night Audit cũ.
- **Khoá sổ tháng**: `POST /accounting/periods/:yyyy-mm/close` kết chuyển doanh thu, chi phí sang 911 theo từng cơ sở rồi 911 sang 4212. Chỉ khoá khi mọi cơ sở đã qua Night Audit hết tháng và các tháng trước đã khoá. ADMIN mở lại được, bút toán kết chuyển bị đảo.
- **Báo cáo**: `GET /accounting/journal`, `/ledger?account=`, `/trial-balance?from&to`, đều có bản `.csv` mở bằng Excel.

### Công nợ, nhà cung cấp, hoá đơn đầu vào

Tab **Công nợ** và **Mua vào** trong `/accounting`.

- **Chuyển công nợ (city ledger)**: thu folio bằng `CITY_LEDGER` phải có đối tác (mặc định đối tác của đặt phòng, hoặc `agentId`). Night Audit ghi Nợ 131 chi tiết theo đối tác / Có 131 khách lẻ.
- **Nhà cung cấp**: `GET/POST /accounting/suppliers`, `PATCH /accounting/suppliers/:id` (mã số thuế, hạn thanh toán, tài khoản ngân hàng).
- **Hoá đơn đầu vào**: `POST /accounting/purchase-invoices` ghi Nợ TK chi phí/vật tư (152, 153, 156, 242, 627, 632, 641, 642…) + Nợ 1331, Có 331 theo nhà cung cấp. Thuế tự tính theo thuế suất 0/5/8/10% hoặc không chịu thuế; được nhập tiền thuế in trên hoá đơn nếu lệch làm tròn tối đa 1.000 đ. Một hoá đơn (NCC, ký hiệu, số) chỉ nhập một lần. Huỷ = bút toán đảo. Bảng kê `purchase-invoices.csv`.
- **Trả nhà cung cấp**: `POST /accounting/settlements` lập phiếu chi/báo nợ (Nợ 331 NCC, Có 111/112). Có `purchaseInvoiceIds` thì số tiền phải bằng tổng các hoá đơn đó, hoá đơn được ghi đã trả, hoá đơn đã trả bị từ chối, và phần mềm hỏi lại khi sổ cái cho thấy nhà cung cấp đang có tiền đã trả chưa gắn hoá đơn; không có thì là khoản trả trước, không hoá đơn nào bị đánh dấu. `GET /accounting/suppliers/:id/payables` cho hoá đơn chưa trả và vị thế so với sổ cái; `POST /accounting/settlements/:entryId/attach-invoices` ghi nhận hoá đơn đã trả bằng khoản chi ghi từ trước, không ghi thêm tiền; đảo phiếu chi thì hoá đơn trở lại chưa trả. Xem `docs/AP_PAYMENTS.md`. Thu tiền đối tác không ghi ở đây (`partnerType: AGENT` trả `409 AR_RECEIPT_ONLY`): lập phiếu thu ở Công nợ phải thu (`POST /ar/receipts`) để hoá đơn công nợ được cấn trừ; huỷ phiếu thu bằng `POST /ar/receipts/:id/cancel`. Xem `docs/AR_RECEIPTS.md`.
- **Báo cáo**: tổng hợp công nợ theo đối tượng `GET /accounting/partners?account=131|331|334|3388|1388|141`, sổ chi tiết công nợ `GET /accounting/partner-ledger`, tuổi nợ `GET /accounting/aging?account=131|331&asOf=` (khoản thu/trả trừ vào khoản nợ cũ nhất trước, quá hạn tính từ ngày chứng từ + hạn thanh toán). Có bản CSV.

### Báo cáo tài chính và tờ khai thuế GTGT

Tab **Báo cáo tài chính** và **Thuế GTGT** trong `/accounting`.

- **B01-DN Báo cáo tình hình tài chính** (`GET /accounting/statements/b01?asOf=`): đủ mã số chỉ tiêu theo Phụ lục IV TT99 (280 tổng tài sản, 440 tổng nguồn vốn), cột số đầu năm. Ánh xạ tài khoản trong `apps/api/src/accounting/statements.ts`. Công nợ 131/331 tách dư Nợ / dư Có theo từng đối tượng (người mua trả trước 312, trả trước người bán 132). Lãi lỗ chưa kết chuyển vào 420b. Báo tài khoản có số dư chưa thuộc chỉ tiêu nào. Mọi khoản đang trình bày ngắn hạn.
- **B02-DN Báo cáo kết quả hoạt động kinh doanh** (`GET /accounting/statements/b02?from&to`): mã 01–60, cột cùng kỳ năm trước. Không tính bút toán kết chuyển; bút toán đảo trừ vào bên gốc.
- Lọc theo cơ sở được (báo cáo quản trị nội bộ). Báo cáo pháp lý là toàn công ty. Có CSV.
- **Tờ khai 01/GTGT** (`GET /accounting/vat-returns/:period`, kỳ `2026-12` hoặc `2026-Q4`):
  - Bán ra lấy từ dòng folio đã qua Night Audit, theo thuế suất. 8% kê cùng dòng 10% kèm phụ lục giảm thuế (2%). Dòng 0% thuế suất vào [29]; dòng không tính thuế vào [32a].
  - Mua vào lấy từ hoá đơn đầu vào.
  - [22] lấy từ [43] của tờ khai đã chốt gần nhất.
  - Đối chiếu với sổ 33311 / 133.
  - Chặn chốt khi còn cơ sở chưa Night Audit hết kỳ.
  - `POST .../file` chốt và ghi bù trừ Nợ 33311 / Có 1331. `POST .../revoke` (ADMIN) huỷ chốt, đảo bút toán.
  - CSV để nhập HTKK / eTax.

## Sự kiện, MICE và BEO

Màn hình `/mice`: pipeline sự kiện, lịch không gian (function diary) 7 ngày, danh mục không gian. Chi tiết `/mice/:id`, bản in BEO `/mice/:id/beo` (`?prices=0` ẩn giá cho bản phát xuống bộ phận, `?v=` xem bản đã phát hành).

- **Trạng thái**: Mới hỏi (INQUIRY, chưa giữ gì) → Giữ chỗ (TENTATIVE, có hạn giữ chỗ) → Đã chốt (DEFINITE, mở folio tổng) → Hoàn tất. Huỷ hoặc Không chốt được cần lý do, nhả không gian và khối phòng ngay.
- **Không gian**: sức chứa theo kiểu bố trí (rạp hát, lớp học, bàn tròn, chữ U, bàn họp, tiệc đứng). Buổi đang giữ chỗ không chồng giờ trên cùng không gian: ràng buộc `EXCLUDE USING gist` trong CSDL, không chỉ kiểm ở ứng dụng.
- **BEO**: dòng theo buổi, giá đã gồm phí phục vụ 5% và VAT. Bộ phận doanh thu: đồ ăn, đồ uống `BANQUET`, bia rượu `BANQUET_ALCOHOL` (VAT 10%), thuê không gian `FUNCTION_ROOM`, thiết bị `BANQUET_AV`, trang trí `BANQUET_OTHER`, đều thuộc USALI F&B. Phát hành BEO lưu ảnh chụp có số phiên bản; màn hình báo khi BEO thay đổi sau bản đã phát hành.
- **Ghi doanh thu**: Night Audit tự ghi các dòng BEO của buổi có ngày ≤ ngày kinh doanh vào folio tổng (`EVT:<item>`, không ghi trùng). Thu ngân có thể ghi sớm khi tiệc kết thúc. Dòng đã ghi không sửa ở BEO, muốn giảm thì giảm trừ trên folio. Dòng giá 0 (tặng kèm) chỉ để vận hành.
- **Khối phòng đoàn**: giữ theo hạng phòng và đêm với giá đoàn; khi sự kiện giữ chỗ hoặc đã chốt, khối trừ vào phòng bán online và phòng bán theo hợp đồng đại lý; qua hạn nhả khối thì phần chưa đặt tự nhả. Đặt phòng cho khách trong đoàn lấy giá khối, gắn `event_id`, kênh `GROUP`.
- **Ai trả cho phòng đoàn**: mỗi sự kiện chọn Khách tự trả, Tiền phòng vào folio tổng (phòng, giường phụ, nhận sớm, trả muộn), hoặc Mọi khoản vào folio tổng (cả nhà hàng, spa ghi vào phòng). Từng phòng đổi riêng được (trưởng đoàn, VIP). Night Audit, F&B và spa ghi thẳng vào folio tổng, mô tả kèm tên khách và số phòng; khi sự kiện chưa chốt hoặc folio tổng đã đóng thì về folio của khách. Khoản đã ghi trước khi đổi quy tắc giữ nguyên chỗ cũ.
- Không gian, sức chứa, giá thuê trong seed là dữ liệu mẫu.

## QR concierge trong phòng

Mỗi phòng có một mã QR riêng (màn hình `/requests` → tab "Mã QR phòng" để in, quản lý bấm "Đổi mã" khi QR bị lộ).
Khách quét mở `/stay/<mã>` (tiếng Việt/Anh, không cần đăng nhập): gọi khăn, dọn phòng, báo hỏng, gọi món,
đặt spa, trả phòng muộn, taxi, báo thức, và chấm sao kỳ nghỉ trong ngày.

- Chỉ nhận khi phòng (hoặc villa nguyên căn chứa phòng) đang có khách đã nhận phòng; trả phòng xong QR không gửi được gì.
  Trang khách không hiện tên khách. Giới hạn 12 yêu cầu/10 phút mỗi phòng, bấm trùng không tạo thêm.
- Nhân viên (lễ tân, buồng phòng, F&B, spa, quản lý) thấy ở `/requests`, có thông báo realtime; "Nhận việc" và "Xong"
  hiện ngay trên điện thoại khách. Yêu cầu đặt spa hiện ở bảng Le Harmony cho cả chuỗi.
- Đánh giá dưới 4 sao báo ngay cho lễ tân/quản lý, phải ghi cách xử lý. Ẩn danh hoá khách xoá cả lời nhắn và bình luận.
- Trình duyệt nghe realtime bằng vé WebSocket 2 phút (`POST /api/auth/socket-ticket`), không cầm token đăng nhập.

## Hoá đơn điện tử khởi tạo từ máy tính tiền

Màn hình `/invoices` (NĐ 70/2025; NĐ 254/2026 và TT 91/2026 từ 01/7/2026):

- Lập cho từng lần thanh toán khi folio đóng (trả phòng, spa, nhà hàng vãng lai). Lễ tân nhập thông tin người mua nếu khách cần:
  công ty (tên, MST, địa chỉ, mã ĐVQHNS nếu có), cá nhân (họ tên + số định danh, hoặc hộ chiếu + quốc tịch), hoặc "Bán cho người tiêu dùng".
- Khách không lấy thông tin thì sau `EINVOICE_AUTO_DELAY_MIN` (30) phút hệ thống tự xuất cho người tiêu dùng;
  folio chuyển công nợ cho đối tác có MST thì tự xuất cho đối tác.
- Dòng hoá đơn gộp theo bộ phận và thuế suất (giá chưa thuế), phí phục vụ 5% là dòng riêng chịu thuế; bồi thường (TK 711) không đưa vào.
  Có dòng 8% thì ghi chú giảm thuế theo NQ 204/2025/QH15.
- Ký hiệu `1C26M` + 2 chữ của cơ sở (mặc định BT, GD, LD, JD, HM; sửa ở tab Cài đặt). Số liên tục theo ký hiệu.
- Hoá đơn đã có mã không sửa, không xoá (trigger CSDL). Sai người mua thì lập hoá đơn thay thế; sai tiền thì kế toán lập hoá đơn điều chỉnh.
- Bản thể hiện cho khách: `/invoice/<mã tra cứu>` có QR, số tiền bằng chữ, in được. Kế toán tải bảng kê hoá đơn bán ra (CSV) để đối chiếu 01/GTGT.
- Nhà cung cấp chọn theo từng cơ sở ở tab Cài đặt: `DEMO` (thử nghiệm, mã cơ quan thuế giả, ghi rõ "không có giá trị pháp lý") hoặc `VNPT`.
- **VNPT Invoice**: nhập vào `.env` của API các thông tin VNPT cấp khi ký hợp đồng: `VNPT_URL` (địa chỉ web service,
  vd `https://<mst>-tt78admin.vnpt-invoice.com.vn`), `VNPT_ACCOUNT`, `VNPT_ACPASS` (tài khoản quản trị), `VNPT_USERNAME`, `VNPT_PASSWORD`
  (tài khoản gọi dịch vụ), `VNPT_PORTAL_URL` (trang tra cứu cho khách). Sau đó chọn VNPT cho cơ sở và nhập mẫu số đúng như VNPT cấp.
  - Phát hành bằng `ImportAndPublishInvMTT` (đặt `VNPT_MTT=0` để dùng `ImportAndPublishInv`), thay thế `replaceInv`, điều chỉnh `adjustInv`;
    mã tra cứu của PMS dùng làm `fkey`. Số hoá đơn do VNPT cấp; mã của cơ quan thuế khách xem trên cổng VNPT.
  - Mất kết nối giữa chừng: lượt sau PMS hỏi VNPT theo `fkey` trước khi gửi lại, nên không phát hành trùng. Lỗi mạng thử lại tối đa 5 lần;
    lỗi tài khoản, sai mẫu số/ký hiệu, hết số hoá đơn thì báo "Lỗi" kèm lý do để nhân viên sửa rồi bấm "Gửi lại".
  - Tên thẻ XML theo tài liệu tích hợp VNPT công khai, nằm gọn trong `apps/api/src/einvoice/providers/vnpt.ts`.
    **Trước khi bật thật**: đối chiếu với bộ tài liệu VNPT gửi kèm hợp đồng và phát hành thử vài hoá đơn trên tài khoản thử nghiệm của VNPT.
- **Gửi hoá đơn cho khách qua email** (dùng `SMTP_URL` chung với tin nhắn khách): hoá đơn có email người mua được gửi ngay khi có số,
  kèm liên kết xem/in và bản PDF của VNPT. Khách không lấy thông tin vẫn nhận qua email đã để lại khi đặt phòng.
  Lỗi thì thử lại ở lượt sau (tối đa 3 lần, trong 7 ngày); nhân viên có nút "Gửi email" để gửi lại hoặc gửi tới địa chỉ khác.

## Tin nhắn khách: Zalo ZNS, WhatsApp, email

Màn hình `/messages`. Hệ thống tự chạy mỗi 10 phút (quản lý có nút "Chạy ngay"):

- **Trước khi đến**: đặt phòng đã xác nhận, nhận phòng trong 2 ngày tới (`PRE_ARRIVAL_DAYS`).
- **Sau khi đi**: khách trả phòng trong 3 ngày gần nhất, kèm liên kết khảo sát `/survey/<mã>` (5 sao, điểm giới thiệu 0–10, góp ý; hạn 30 ngày).
  Chỉ gửi khi khách đã đồng ý nhận tin (luật bảo vệ dữ liệu cá nhân); chưa đồng ý thì ghi "Bỏ qua".
- Kênh: khách Việt có số di động → Zalo ZNS; khách quốc tế có số → WhatsApp; có email → thêm email.
  Zalo và WhatsApp chỉ gửi từ 8 giờ đến 21 giờ; tin ngoài giờ chờ đến sáng.
- Mỗi đặt phòng chỉ nhận một tin mỗi loại mỗi kênh. Lỗi tạm thời thử lại 3 lần; lễ tân bấm "Gửi lại" sau khi sửa số/email.
- Khảo sát dưới 4 sao hoặc điểm giới thiệu từ 6 trở xuống báo ngay cho lễ tân, quản lý và phải ghi cách xử lý. Có điểm trung bình và NPS 30 ngày.
- Mẫu tin (tab "Mẫu tin", quản lý): email soạn trực tiếp có biến `{{guest_name}}`, `{{survey_url}}`...;
  ZNS và WhatsApp chỉ nhập mã mẫu đã được Zalo, Meta duyệt (tên tham số trùng tên biến). Mẫu ZNS/WhatsApp mặc định đang tắt.
- Cấu hình trong `.env`: `ZALO_APP_ID`, `ZALO_APP_SECRET`, `ZALO_REFRESH_TOKEN` (token tự làm mới), `WHATSAPP_PHONE_NUMBER_ID`,
  `WHATSAPP_TOKEN`, `SMTP_URL`, `MAIL_FROM`, `PUBLIC_WEB_URL`, `GUEST_HOTLINE`.

## MCP server cho OpenClaw

Thư mục `apps/mcp`: 11 công cụ chỉ đọc (báo cáo nhanh, khách đến/đi, buồng phòng, phòng trống, dự báo công suất,
Night Audit, lịch spa, sự kiện, allotment, yêu cầu khách từ QR). Chạy qua stdio (OpenClaw tự khởi chạy) hoặc HTTP có token Bearer.
API mới `GET /api/properties/:id/movements?date=` trả khách đến, đi, ở tiếp của một ngày (chỉ họ tên khách).
Hướng dẫn cài đặt: [apps/mcp/README.md](apps/mcp/README.md).

## Quy tắc lập trình bắt buộc

1. **Tiền tệ**: chỉ dùng `BigInt` (VNĐ nguyên) trong DB và mã. Cấm `Float`/`Double`. Chia tiền bằng `splitInclusive` / `allocate` trong `@lc/shared` (phần lẻ dồn vào Net).
2. **Ngày kinh doanh**: `created_at` lưu UTC; `properties.business_date` chỉ tăng sau khi Night Audit 5 bước hoàn tất. Không đặt phòng trước ngày kinh doanh.
3. **Không sửa dòng folio**: hủy hoặc sửa là thêm dòng âm. Trước audit là `REBATE`, sau audit là `ADJUSTMENT` ở ngày mới, kèm `audit_logs`.
4. **Chống overbooking**: bảng `room_nights` có `UNIQUE(room_id, night)`; giao dịch `SERIALIZABLE` có thử lại; khóa `SELECT … FOR UPDATE` các phòng liên quan (theo thứ tự id) ngay đầu giao dịch.
5. **Linked Room (LE_JARDIN)**: đặt nguyên villa sinh dòng `VIRTUAL_BLOCK` cho các phòng con; đặt phòng con làm villa `LINKED_UNAVAILABLE`.
6. **Kế toán**: sổ pháp lý giữ ngay trong PMS theo TT99/2025, kèm mã bộ phận USALI 12. Chứng từ đã ghi không sửa, chỉ đảo. File MISA chỉ còn là tuỳ chọn xuất.
7. **Pháp lý 2026**: xuất file khai báo lưu trú (tbltkbtt.bocongan.gov.vn), hóa đơn điện tử từ máy tính tiền (NĐ 70/2025), ẩn danh/xóa dữ liệu cá nhân (Luật BVDLCN 2025).

## Lộ trình

- [x] PR1: monorepo, CSDL, đặt phòng chống overbooking, Linked Room, folio tách thuế phí, tape chart
- [x] Night Audit 5 bước, chuyển ngày kinh doanh, xuất bút toán MISA, nhận/trả phòng, thu tiền
- [x] VietQR động theo `payment_ref` + webhook ngân hàng (SePay, Casso) + WebSocket
- [x] Đăng nhập và phân quyền theo cơ sở
- [x] Đặt phòng online: giữ phòng 10 phút (Redis + PostgreSQL), tự nhả khi hết hạn, xác nhận ra mã VietQR
- [x] Buồng phòng: màn hình điện thoại `/hk`, phân phòng, OOO/OOS, realtime
- [x] Spa: lịch hẹn theo kỹ thuật viên/phòng trị liệu, chống trùng lịch trong CSDL, ghi vào phòng hoặc thu tại spa
- [x] F&B: gọi món theo bàn (máy tính bảng), báo bếp, huỷ món có kiểm soát, giảm giá, ghi vào phòng hoặc thu tại quầy
- [x] Chia quỹ phí phục vụ 5% theo tháng, hồ sơ nhân viên (tối thiểu)
- [x] LC-SALES B2B: đối tác, hợp đồng TA/TO, allotment tự nhả, đặt phòng theo hợp đồng, hoa hồng
- [x] Sổ kế toán TT99 phần 1: sổ nhật ký chung, sổ cái, sổ quỹ, cân đối phát sinh, khoá sổ kết chuyển
- [x] Công nợ theo đối tượng, city ledger, nhà cung cấp, hoá đơn đầu vào, tuổi nợ
- [x] Báo cáo tài chính B01-DN/B02-DN theo TT99, tờ khai 01/GTGT, chốt và bù trừ thuế
- [x] MICE/BEO: sự kiện, hội nghị, tiệc cưới, lịch không gian, khối phòng đoàn, phiếu BEO có phiên bản
- [x] Khai báo lưu trú (file khách Việt Nam + NA17), quyền của khách và ẩn danh dữ liệu cá nhân
- [x] MCP server cho OpenClaw (chỉ đọc, vai trò VIEWER)
- [x] QR concierge trong phòng (yêu cầu, đánh giá giữa kỳ lưu trú)
- [x] Tin nhắn khách: Zalo ZNS, WhatsApp, email trước khi đến và sau khi đi, kèm khảo sát
- [x] Hoá đơn điện tử khởi tạo từ máy tính tiền (NĐ 70/2025), kết nối VNPT Invoice, gửi hoá đơn qua email
- [x] Chuyển tiền phòng đoàn MICE vào folio tổng của sự kiện
