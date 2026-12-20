# Hiến chương kiến trúc Le Collection PMS & ERP (Phase 80)

Tài liệu bàn giao: các chuẩn bắt buộc rút ra từ 80 phase gia cố. Mỗi mục ghi nơi kiểm chứng (test, ràng buộc CSDL, CI).
Chi tiết từng kiểm soát: `docs/SIGNOFF_PHASE_1_20.md`. Thay đổi trái hiến chương phải ghi lý do trong PR và được chủ đầu tư duyệt.

## 1. Cấu trúc

- Monorepo pnpm: `apps/api` (NestJS 11, Prisma 6, PostgreSQL 16, Redis), `apps/web` (Next.js 15, server actions; `apps/site` Next.js 16 + Payload CMS), `apps/mcp` (trợ lý AI, chỉ qua API), `packages/shared` (quy tắc nghiệp vụ thuần, có vitest), `packages/db` (schema, migration).
- Một pháp nhân (CÔNG TY TNHH LE COLLECTION), nhiều cơ sở; bảng `organizations` để sẵn cho pháp nhân riêng (Phase 56).
- Quy tắc tính toán thuần (giá, khuyến mãi, phân bổ hoá đơn, hoà vốn, điểm đặt hàng…) đặt trong `packages/shared`, có test; API chỉ đọc / ghi CSDL.
- Kiểm tra tự động (`apps/api/test/architecture.spec.ts`, chạy trong CI):
  - module NestJS không import vòng, không dùng `forwardRef`;
  - vòng phụ thuộc giữa thư mục nghiệp vụ không tăng (5 vòng cũ ghi trong test, sửa dần);
  - `prisma`, `redis` không import thư mục nghiệp vụ;
  - service ghi sổ cái, dòng folio, thanh toán phải tiêm `AuditService`;
  - controller không tự gắn guard riêng (mọi route qua `AuthGuard` chung).

## 2. Bảo mật, phân quyền

- Mọi route bắt buộc đăng nhập trừ `@Public`; route không khai `@Allow` chỉ ADMIN. Quyền theo chức danh (`@Perm`, `packages/shared/src/permissions.ts`, ma trận `docs/RBAC_PERMISSION_MATRIX.md`), theo cơ sở.
- Phiên: JWT + `token_version` + `user_sessions` (thu hồi từng máy); khoá đăng nhập sai nhiều lần (Redis); 2 lớp TOTP bắt buộc theo vai trò (`MFA_ENFORCE_ROLES`).
- Kiểm soát hai người chỉ ở đảo bút toán và duyệt lương (quyết định của chủ đầu tư); thao tác tiền khác hỏi lại theo mức (`packages/shared/src/confirm.ts`) và ghi nhật ký.
- Dữ liệu cá nhân: số giấy tờ luôn che, xem đầy đủ cần quyền + lý do; số thẻ bị xoá khỏi mọi phản hồi và nhật ký (`PanRedactInterceptor`); không lưu ảnh giấy tờ.
- Khoá API đối tác chỉ lưu SHA-256; webhook vào kiểm HMAC; webhook ra qua hàng đợi có thử lại.
- Trợ lý AI (`X-Actor-Type: AI_AGENT`): ghi / đọc hàng loạt cần người duyệt (202 + `X-AI-Approval`).
- Khoá khẩn cấp toàn hệ thống (Phase 76) và sổ tay `docs/CYBER_INCIDENT_PLAYBOOK.md`.
- CI: quét bí mật, giấy phép thư viện, `console.log`, phụ thuộc thừa.

## 3. Toàn vẹn tài chính

- Tiền là `BigInt` VND (không số thực); phân bổ, chia thuế bao gồm có test làm tròn.
- Sổ cái kép: CSDL kiểm cân Nợ = Có khi commit, cấm sửa / xoá bút toán, cấm ghi vào kỳ đã khoá, cấm ghi folio vào kỳ đã khoá.
- Night Audit khoá Redis + kiểm ngày kinh doanh; ca thu ngân đóng thì bất biến; hoá đơn điện tử duy nhất theo mẫu + ký hiệu + số.
- Nhật ký thao tác có chuỗi băm (`audit_chain_verify`), trigger chặn sửa / xoá.
- Khoá sổ tháng: đủ Night Audit, đối soát ngân hàng xong; lập bảng kê phí thương hiệu cùng lúc (Phase 78).
- Báo cáo quản trị tách nội bộ: P&L chuỗi loại trừ giao dịch `INTERCOMPANY`; phí thương hiệu là bảng kê, không ghi sổ.

## 4. Vận hành và dữ liệu

- Migration chỉ thêm (Phase 24), không khoá bảng lâu (Phase 79, `docs/ZERO_DOWNTIME_MIGRATIONS.md`); schema khớp chuỗi migration trong CI.
- Sao lưu có SHA-256, PITR (WAL) khi bật, bản dự phòng HTML cho lễ tân mỗi 4 giờ, `docs/DISASTER_RECOVERY_RUNBOOK.md`.
- Tắt máy êm, healthcheck `/api/health`, chạy nhiều bản sao API + worker qua Redis (`docs/SCALING.md`).
- Tác vụ nền chạy theo `API_ROLE` (`all` / `api` / `worker`), không chạy trong test.

## 5. Giao diện và phát hành

- Ngày luôn dd/mm/yyyy (`fmtDate`, `DateInput`, CI `check-date-format`); hỏi lại bằng `useConfirm` (không `window.confirm`); tải về Excel / CSV có tiêu đề công ty qua `ExportService`; in qua `PrintDocument`.
- Mỗi lần cập nhật máy có mục "Có gì mới" (`apps/web/lib/release-notes.ts`, `docs/RELEASE_NOTES.md`).
- Mỗi PR: test tự động của phần mới, kết quả kiểm chứng, danh sách "đã có sẵn", dòng ký duyệt trong `docs/SIGNOFF_PHASE_1_20.md`.

## 6. Ngoài phạm vi theo quy tắc dự án

- OneCMS chỉ đọc: không đẩy tồn phòng, giá, allotment lên OTA.
- ASTA Cloud chỉ đọc.
- Khoá cửa thông minh: chỉ giao diện, chưa chọn hãng.
- Không tự đặt các hệ số ngoài (CO₂, giá thị trường đối thủ…) khi chưa có nguồn số liệu do chủ đầu tư cung cấp.

## 7. Việc còn mở cho chủ đầu tư

Xem mục "Cần chủ đầu tư quyết" trong `docs/SIGNOFF_PHASE_1_20.md`.
