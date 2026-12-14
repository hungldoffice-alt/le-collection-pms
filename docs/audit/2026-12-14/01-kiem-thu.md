# 01. Kết quả kiểm thử

Chạy ngày 14/12/2026 trên mã `main` 02a8205 (cộng các sửa trong PR kiểm toán), máy thử sạch: PostgreSQL 16, Redis 7, Node 22. Giống hệt các bước của CI.

## Tổng hợp

| Hạng mục | Kết quả |
|---|---|
| Quét khoá bí mật, rò sự kiện web, import client, định dạng ngày dd/mm/yyyy, console.log, bản in vi/en, phụ thuộc thừa, biến môi trường, giấy phép thư viện (9 cổng) | 9/9 ĐẠT |
| Prisma validate + generate | ĐẠT |
| Cổng migration (111 migration, không lệnh phá dữ liệu, schema khớp) | ĐẠT |
| Kiểm kiểu API, Web | ĐẠT |
| Unit test gói dùng chung (vitest) | 50 tệp, **410/410** ĐẠT |
| Test tích hợp API (jest, mỗi bộ một CSDL mới) | **116/116 bộ, 507/507 test** ĐẠT |
| Thử tải đồng thời (LOAD_TEST) | ĐẠT |
| Build API, build Web (Next production) | ĐẠT |
| E2E Playwright trên bản build thật (5 luồng doanh thu, nhận phòng, bản in A4, kéo thả lịch phòng) | **9/9** ĐẠT |
| Mở toàn bộ 159 trang (không tham số) bằng admin | 159/159 không lỗi |
| Mở 159 trang bằng lễ tân / buồng phòng Le Boutique | 5 / 11 trang báo lỗi 500 khi thiếu quyền → **đã sửa** (xem 03-phan-quyen.md) |
| Kiểm tra toàn vẹn CSDL sau E2E (sổ cái cân, không trùng phòng, trigger đủ) | ĐẠT (xem 04-ke-toan-nghiep-vu.md) |
| `pnpm audit --prod` | 60 cảnh báo (3 critical, 21 high) → xem 02-bao-mat.md |

## Chi tiết từng bộ test tích hợp API

| Bộ | Kết quả | Thời gian | Số test |
|---|---|---|---|
| access | ĐẠT | 39 s | 7 |
| accounting | ĐẠT | 13 s | 5 |
| admin-structure | ĐẠT | 14 s | 3 |
| ai-concierge | ĐẠT | 14 s | 4 |
| ai-copilot | ĐẠT | 16 s | 8 |
| ai-suite | ĐẠT | 18 s | 13 |
| announcements | ĐẠT | 16 s | 5 |
| ar | ĐẠT | 16 s | 5 |
| architecture | ĐẠT | 10 s | 4 |
| assets | ĐẠT | 15 s | 3 |
| auth | ĐẠT | 13 s | 7 |
| backup-status | ĐẠT | 13 s | 3 |
| booking | ĐẠT | 14 s | 5 |
| breakfast | ĐẠT | 15 s | 3 |
| cancel-fees | ĐẠT | 13 s | 3 |
| cashier | ĐẠT | 14 s | 2 |
| check-in-clean | ĐẠT | 16 s | 2 |
| compliance | ĐẠT | 15 s | 5 |
| concierge | ĐẠT | 14 s | 7 |
| config | ĐẠT | 14 s | 2 |
| dashboard | ĐẠT | 13 s | 2 |
| deposit-ledger | ĐẠT | 14 s | 1 |
| einvoice-vnpt | ĐẠT | 14 s | 8 |
| einvoice | ĐẠT | 14 s | 9 |
| export-standard | ĐẠT | 13 s | 4 |
| fnb | ĐẠT | 15 s | 5 |
| folio-routing | ĐẠT | 17 s | 2 |
| folio | ĐẠT | 18 s | 7 |
| front-desk | ĐẠT | 18 s | 4 |
| gift-vouchers | ĐẠT | 18 s | 2 |
| groups | ĐẠT | 21 s | 2 |
| guest-pii | ĐẠT | 18 s | 4 |
| guests | ĐẠT | 16 s | 5 |
| hardening-10 | ĐẠT | 17 s | 4 |
| hardening-11 | ĐẠT | 16 s | 5 |
| hardening-12 | ĐẠT | 16 s | 6 |
| hardening-13 | ĐẠT | 16 s | 4 |
| hardening-14 | ĐẠT | 16 s | 5 |
| hardening-15 | ĐẠT | 16 s | 4 |
| hardening-16 | ĐẠT | 14 s | 3 |
| hardening-17 | ĐẠT | 17 s | 5 |
| hardening-18 | ĐẠT | 16 s | 4 |
| hardening-19 | ĐẠT | 16 s | 4 |
| hardening-2 | ĐẠT | 15 s | 7 |
| hardening-20 | ĐẠT | 16 s | 4 |
| hardening-21 | ĐẠT | 15 s | 3 |
| hardening-22 | ĐẠT | 25 s | 3 |
| hardening-23 | ĐẠT | 17 s | 4 |
| hardening-24 | ĐẠT | 18 s | 4 |
| hardening-25 | ĐẠT | 16 s | 6 |
| hardening-26 | ĐẠT | 17 s | 5 |
| hardening-27 | ĐẠT | 16 s | 4 |
| hardening-28 | ĐẠT | 18 s | 4 |
| hardening-29 | ĐẠT | 19 s | 4 |
| hardening-3 | ĐẠT | 18 s | 3 |
| hardening-30 | ĐẠT | 21 s | 4 |
| hardening-31 | ĐẠT | 20 s | 4 |
| hardening-32 | ĐẠT | 21 s | 4 |
| hardening-33 | ĐẠT | 23 s | 4 |
| hardening-34 | ĐẠT | 20 s | 4 |
| hardening-35 | ĐẠT | 22 s | 4 |
| hardening-36 | ĐẠT | 19 s | 4 |
| hardening-37 | ĐẠT | 28 s | 4 |
| hardening-38 | ĐẠT | 18 s | 4 |
| hardening-39 | ĐẠT | 18 s | 4 |
| hardening-4 | ĐẠT | 18 s | 8 |
| hardening-40 | ĐẠT | 18 s | 4 |
| hardening-41 | ĐẠT | 18 s | 5 |
| hardening-42 | ĐẠT | 18 s | 3 |
| hardening-43 | ĐẠT | 17 s | 4 |
| hardening-44 | ĐẠT | 18 s | 4 |
| hardening-45 | ĐẠT | 20 s | 5 |
| hardening-46 | ĐẠT | 17 s | 4 |
| hardening-47 | ĐẠT | 20 s | 5 |
| hardening-5 | ĐẠT | 16 s | 4 |
| hardening-6 | ĐẠT | 17 s | 4 |
| hardening-7 | ĐẠT | 16 s | 3 |
| hardening-8 | ĐẠT | 17 s | 6 |
| hardening-9 | ĐẠT | 19 s | 5 |
| hk-room-checks | ĐẠT | 16 s | 6 |
| hotel-status | ĐẠT | 16 s | 2 |
| house-use | ĐẠT | 17 s | 4 |
| housekeeping | ĐẠT | 17 s | 7 |
| hr-development | ĐẠT | 18 s | 2 |
| hr | ĐẠT | 19 s | 4 |
| inbox | ĐẠT | 16 s | 2 |
| inventory | ĐẠT | 16 s | 3 |
| messaging | ĐẠT | 18 s | 5 |
| mice | ĐẠT | 17 s | 5 |
| minibar-inhouse | ĐẠT | 16 s | 3 |
| night-audit | ĐẠT | 20 s | 10 |
| org-structure | ĐẠT | 17 s | 4 |
| overbooking | ĐẠT | 16 s | 3 |
| payables | ĐẠT | 16 s | 3 |
| payments | ĐẠT | 17 s | 8 |
| payroll | ĐẠT | 18 s | 4 |
| pos-ar | ĐẠT | 15 s | 1 |
| pos-courses | ĐẠT | 16 s | 1 |
| pos-reopen | ĐẠT | 17 s | 1 |
| pos | ĐẠT | 16 s | 2 |
| property-setup | ĐẠT | 27 s | 3 |
| rates | ĐẠT | 20 s | 5 |
| report-center | ĐẠT | 16 s | 9 |
| reservations-plus | ĐẠT | 19 s | 4 |
| reservations | ĐẠT | 18 s | 9 |
| revenue | ĐẠT | 16 s | 4 |
| sales | ĐẠT | 18 s | 5 |
| sc-pool | ĐẠT | 16 s | 4 |
| spa | ĐẠT | 16 s | 6 |
| statements | ĐẠT | 16 s | 3 |
| tape-chart-drag | ĐẠT | 16 s | 3 |
| tentative | ĐẠT | 16 s | 6 |
| ui-audit | ĐẠT | 16 s | 5 |
| viewer | ĐẠT | 15 s | 4 |
| webhook-signature | ĐẠT | 11 s | 5 |
| workspace | ĐẠT | 14 s | 2 |
