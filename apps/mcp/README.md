# MCP server cho OpenClaw (chỉ đọc)

Cầu nối giữa Le Collection PMS và trợ lý AI (OpenClaw, Claude Desktop, mọi client MCP).
Trợ lý hỏi được tình hình vận hành bằng tiếng Việt, ví dụ "Hôm nay Le Garden có bao nhiêu khách đến?",
"Phòng nào còn bẩn?", "Lịch spa chiều nay", "Báo cáo Night Audit hôm qua".

```
Nhân viên (Zalo / Telegram) → OpenClaw → MCP server (apps/mcp) → PMS REST API → PostgreSQL
```

## An toàn

- **Chỉ đọc, hai lớp.** MCP server chỉ có phương thức GET (ngoài đăng nhập), và tài khoản PMS của nó là
  vai trò `VIEWER`: API chặn mọi thao tác ghi của vai trò này, kể cả khi ai đó lấy được token.
- `VIEWER` **không** xem được: hồ sơ khách đầy đủ (giấy tờ, ngày sinh, số điện thoại), khai báo lưu trú công an,
  nhân sự và chia phí phục vụ, sổ sách kế toán, quản lý tài khoản.
- Khách đến/đi chỉ trả họ tên và quốc tịch. Lịch spa trả tên khách, không trả số điện thoại.
- Mật khẩu PMS nằm trong `apps/mcp/.env` trên máy chạy, không ghi vào cấu hình OpenClaw.
- Chế độ HTTP bắt buộc token Bearer, mặc định chỉ nghe `127.0.0.1`.

## Công cụ

| Tool | Trả lời câu hỏi |
| --- | --- |
| `list_properties` | Các cơ sở và ngày kinh doanh hiện tại |
| `daily_flash` | Báo cáo nhanh một cơ sở hoặc toàn chuỗi: đến/đi, công suất đêm nay, buồng phòng, tiệc trong ngày, Night Audit gần nhất; LE_HARMONY là lịch spa |
| `arrivals_departures` | Danh sách khách đến, đi, ở tiếp trong ngày |
| `housekeeping_board` | Phòng bẩn/đang dọn/sẵn sàng, người được giao, phòng hỏng |
| `room_availability` | Phòng bán lẻ còn trống và giá cho một kỳ lưu trú |
| `occupancy_forecast` | Công suất theo booking từng đêm (tối đa 31 đêm) |
| `night_audit_report` | Kết quả chốt ngày: công suất, ADR, RevPAR, doanh thu USALI, thanh toán |
| `spa_schedule` | Lịch hẹn spa trong ngày, doanh thu đã hoàn thành |
| `events_and_functions` | Sự kiện MICE/tiệc, hạn option, hạn trả khối phòng, lịch sảnh |
| `allotment_board` | Phòng giữ cho đại lý và đã lấy theo đêm |
| `guest_requests` | Yêu cầu khách từ QR trong phòng đang chờ, số phút chờ; đánh giá dưới 4 sao chưa xử lý |
| `list_reports` | Thư viện báo cáo của PMS mà tài khoản MCP xem được (mã, mô tả, tham số) |
| `run_report` | Chạy một báo cáo theo mã (flash, forecast, daily-revenue, ar-aging...): cột, tối đa 60 dòng, dòng tổng; kỳ tối đa 92 ngày |
| `search_records` | Tìm đặt phòng, phiếu kỹ thuật, đơn mua, sự kiện, hoá đơn công nợ theo mã / chữ (PMS kiểm quyền từng loại, tên khách chỉ có chữ cái đầu) |

Mã cơ sở nhận cả tên gần đúng ("garden", "jardin"). Bỏ trống ngày nghĩa là ngày kinh doanh hiện tại của cơ sở.

## Cài đặt

### 1. Tạo tài khoản VIEWER trên PMS

Đăng nhập admin rồi gọi API (hoặc nhờ quản trị tạo):

```bash
curl -X POST http://127.0.0.1:4000/api/users \
  -H "authorization: Bearer <token admin>" -H "content-type: application/json" \
  -d '{"username":"openclaw","fullName":"Trợ lý OpenClaw","password":"<mật khẩu mạnh>",
       "roles":[{"role":"VIEWER","propertyId":"LE_GARDEN"},{"role":"VIEWER","propertyId":"LE_HARMONY"}]}'
```

Chỉ cấp cơ sở mà nhóm chat được phép xem. Cấp `"propertyId": null` là xem toàn chuỗi.

### 2. Build và cấu hình

```bash
pnpm install
pnpm --filter @lc/mcp build
cp apps/mcp/.env.example apps/mcp/.env   # điền PMS_PASSWORD
```

### 3a. Kết nối OpenClaw qua stdio (cùng máy với PMS hoặc máy có mạng tới PMS)

OpenClaw tự khởi chạy MCP server. Trên Windows (PowerShell), thay đường dẫn cho đúng:

```powershell
openclaw mcp add le-collection-pms --command node --arg .\dist\index.js --cwd C:\le-collection-pms\apps\mcp
openclaw mcp doctor le-collection-pms --probe
```

Hoặc trong cấu hình OpenClaw:

```json5
{
  mcp: {
    servers: {
      "le-collection-pms": {
        transport: "stdio",
        command: "node",
        args: ["./dist/index.js"],
        cwd: "C:/le-collection-pms/apps/mcp",
        enabled: true,
        requestTimeoutMs: 20000,
      },
    },
  },
}
```

### 3b. Kết nối qua HTTP (MCP server chạy riêng, ví dụ trên máy chủ PMS)

```bash
# .env: MCP_TRANSPORT=http, MCP_HTTP_TOKEN=$(openssl rand -hex 24)
node dist/index.js --http        # http://127.0.0.1:4100/mcp, kiểm tra: GET /health
```

```powershell
openclaw mcp add le-collection-pms --url http://127.0.0.1:4100/mcp --transport streamable-http
```

Token Bearer cấp cho OpenClaw theo cơ chế secret của OpenClaw, không ghi thẳng vào file cấu hình.
Nếu MCP server ở máy khác, đặt sau reverse proxy có HTTPS; không mở cổng 4100 ra Internet.

### 4. Gợi ý cho agent OpenClaw

- Agent `ops` (nhóm quản lý): `daily_flash`, `night_audit_report`, `occupancy_forecast`, `events_and_functions`.
- Agent `frontdesk`: `arrivals_departures`, `room_availability`, `allotment_board`.
- Agent `housekeeping`: `housekeeping_board` (dùng `toolFilter.include` để giới hạn).
- Agent `spa`: `spa_schedule`.
- Cron 7:00 sáng: gọi `daily_flash` không tham số, gửi vào nhóm quản lý.

## Phát triển

```bash
pnpm --filter @lc/mcp test        # vitest: client, công cụ, HTTP token, cấu hình (PMS giả)
pnpm --filter @lc/mcp dev         # chạy từ mã nguồn bằng tsx
```
