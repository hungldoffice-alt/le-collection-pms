# E2E (Phase 88)

Kiểm thử đầu cuối bằng Playwright cho 5 luồng doanh thu chính, chạy trên API + web đã build:

1. Tạo đặt phòng trên giao diện; đặt trùng phòng và hai lệnh đặt cùng phòng cùng lúc: chỉ một lệnh thành công.
2. Ghi giấy tờ khách (CCCD) rồi nhận phòng: phòng chuyển từ trống sạch sang có khách.
3. Ghi dịch vụ vào folio, thu tiền: số dư về 0.
4. Trả phòng; folio đã đóng không ghi thêm được.
5. Chốt ngày (Night Audit): ngày kinh doanh sang ngày mới.

**Chỉ chạy trên CSDL thử mới seed.** Luồng 5 chạy kiểm toán đêm thật, đổi ngày kinh doanh. Không trỏ vào máy chủ đang dùng.

## Chạy trên máy dev

```bash
# CSDL thử
createdb lc_e2e
cd packages/db && DATABASE_URL=postgresql://.../lc_e2e npx prisma migrate deploy
SEED_ADMIN_PASSWORD='mat-khau-thu' DATABASE_URL=... npx tsx prisma/seed.ts
# API + web (bản build)
cd apps/api && npx tsc -p tsconfig.build.json && DATABASE_URL=... REDIS_URL=... JWT_SECRET=... API_PORT=4000 UPSELL_BUFFER_ROOMS=0 node dist/main.js
cd apps/web && NEXT_PUBLIC_API_URL=http://localhost:4000/api npx next build && COOKIE_SECURE=0 npx next start -p 3000
# E2E
cd e2e && npx playwright install chromium   # lần đầu
E2E_WEB_URL=http://localhost:3000 E2E_API_URL=http://localhost:4000/api E2E_ADMIN_PASSWORD='mat-khau-thu' npx playwright test
```

Biến: `E2E_PROPERTY` (mặc định LE_LODGE, cần ít nhất 2 phòng trống sạch), `E2E_ADMIN_USER` (mặc định admin),
`E2E_CHROMIUM_PATH` (dùng trình duyệt có sẵn). Lỗi thì xem `playwright-report/` và `test-results/` (ảnh, trace).

`UPSELL_BUFFER_ROOMS=0` trên API: test trang mời nâng hạng (`guest-pages.spec.ts`) cần tạo được một lời mời, mà dữ liệu seed
không có hạng cao hơn nào còn trống quá 2 phòng (mặc định giữ lại 2). Thiếu biến này thì trên máy dev test đó bị bỏ qua kèm lời
nhắc, còn trên CI thì báo đỏ.
