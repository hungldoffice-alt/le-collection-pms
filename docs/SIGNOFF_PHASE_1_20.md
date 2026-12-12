# Bảng ký duyệt gia cố (Phase 1–24, bổ sung theo từng PR)

Trạng thái theo từng PR. Một dòng chỉ được ghi là **Đạt** khi đã có kiểm chứng: test tự động, ràng buộc trong CSDL, hoặc build. PR chưa gộp thì kiểm soát của PR đó chưa có trên `main`.

| PR | Phase | Trạng thái (12/12/2026) |
|---|---|---|
| #79 `fix/hardening-2` | 1–4 | Đã gộp |
| #80 `fix/hardening-5-8` | 5–8 | Chờ gộp |
| #81 `fix/hardening-9-12` | 9–12 | Chờ gộp |
| #82 `fix/hardening-13-16` | 13–16 | Chờ gộp |
| #83 `feat/controlled-overbooking` | Bán vượt có kiểm soát (quyết định riêng) | Chờ gộp |
| #84 `fix/hardening-17-20` | 17–20 | Chờ gộp |
| PR này `fix/hardening-21-24` (xếp sau #84) | 21–24 | Chờ gộp |

## Ma trận kiểm soát

| Phase | Kiểm soát | Cơ chế | Kiểm chứng |
|---|---|---|---|
| 1 | Thu hồi phiên khi đổi / khoá mật khẩu | `users.token_version`, guard so `tv` | `hardening-2.spec` |
| 1 | Redis có mật khẩu, cổng chỉ nội bộ | compose `requirepass`, bind 127.0.0.1 | compose config |
| 1 | Cách ly cơ sở (IDOR) | `@Allow(..., scope)` | `hardening-2.spec` (Garden không đọc / ghi Boutique) |
| 2 | Dòng folio, khoản thu đã chốt NA không sửa / xoá | trigger `folio_locked_guard` (FOLIO_LOCKED) | `hardening-2.spec` |
| 2 | ADR không bị phòng 0đ kéo xuống | NA summary tách phòng có thu | `night-audit.spec` |
| 2 | Không bán trùng phòng cuối | khoá cơ sở + `room_nights UNIQUE` | `hardening-2.spec` (5 song song → 1) |
| 3 | Phân biệt người / AI trong nhật ký | `audit_logs.actor_type`, `X-Actor-Type` | `hardening-2.spec` |
| 4 | Chỉ mục tra cứu đặt phòng, quét CCCD chắc chắn | index, parser | vitest `id-scan` |
| 5 | Webhook chuyển khoản: chữ ký, không ghi trùng, báo lệch tiền | HMAC `timingSafeEqual`, `bank_transactions UNIQUE`, `payment.mismatch` | `payments.spec`, `hardening-3.spec` |
| 6 | Xuất khai báo lưu trú / dữ liệu khách cần quyền | `FO.RESIDENCE`, `FO.GUEST.EXPORT` | `hardening-3.spec` |
| 7 | Dọn gấp sau trả phòng, kiểm minibar trước trả | `rooms.turnover_at`, `departure-check` | `hardening-3.spec`, `housekeeping.spec` |
| 8 | Bộ test hồi quy cho 1–7 | | các file trên |
| 9 | Khoá đăng nhập sai 5 lần / 15 phút, giới hạn webhook | Redis `login:user:*`, `WEBHOOK_RATE_LIMIT` | `hardening-4.spec` |
| 9 | Đổi phòng giữa chừng giữ đúng giá từng đêm | xoá giá đêm cũ khi có giá mới | `hardening-4.spec` |
| 10 | Ca thu ngân đã đóng không sửa được; lệch quỹ phải ghi chú | trigger `cashier_shift_closed_guard` (SHIFT_CLOSED) | `hardening-4.spec`, `cashier.spec` |
| 10 | Huỷ, giảm trừ, hoàn tiền mặt, giảm giá bill có lý do ≥ 10 ký tự | DTO + confirm `MONEY_REASON` | `hardening-4.spec` |
| 11 | Lịch sử khách toàn chuỗi, phòng trống cơ sở bạn | `guestHistory`, `sister-availability` | `hardening-4.spec` |
| 12 | Health check, sao lưu có sha256 và thử khôi phục | `/api/health`, `backup.sh`, `verify-restore.sh` | `hardening-4.spec`, script |
| 13 | OTA thu hộ vào folio riêng | `reservations.ota_collect`, `routeFolioTx` | `hardening-5.spec` |
| 13.1 | Đẩy tồn / giá lên OTA | **Không làm**: OneCMS chỉ đọc theo quy tắc của chủ đầu tư | |
| 14 | Hạn mức ghi nợ vào phòng, che tên ở POS / spa | `room_charge_limit`, `maskGuestName` | `hardening-5.spec`, `fnb.spec`, `spa.spec` |
| 15 | Chống bấm hai lần, khoá máy bỏ không | `Idempotency-Key` (Redis 24h), IdleLock 30 phút | `hardening-5.spec` |
| 16 | Kiểm tra trước go-live | `validate:cutover` (chỉ đọc), `GO_LIVE_CHECKLIST.md` | chạy trên CSDL test |
| 17 | Giá dưới sàn cần quản lý duyệt + lý do | `room_types.min_rate`, `FO.RES.RATE.FLOOR`, nhật ký `reservation.rate_floor_override` (tạo, đổi giá, đổi phòng) | `hardening-6.spec` |
| 17 | Báo cáo ngoại lệ giá và số khách | báo cáo `rate-exceptions` | `hardening-6.spec` |
| 18 | Kỳ đã khoá sổ không ghi thêm vào folio | trigger `folio_period_open_guard` (FOLIO_PERIOD_LOCKED) trên `folio_lines`, `payments` | `hardening-6.spec` |
| 18 | Tình trạng hoá đơn điện tử của folio, không xuất trùng | `einvoiceState()` + chỉ mục một hoá đơn gốc / folio (đã có) | `hardening-6.spec`, `einvoice.spec` |
| 18 | Tổng hợp doanh thu theo thuế suất | báo cáo `tax-summary` | `hardening-6.spec` |
| 19 | Không phục vụ ảnh giấy tờ qua URL công khai | PMS **không lưu ảnh** CCCD / hộ chiếu (quét xong chỉ lấy chữ) | rà mã: không có upload / lưu file |
| 19 | Xoá số giấy tờ quá hạn lưu | `IdRetentionService`, `POST privacy/purge-id-documents` (chạy thử mặc định), tự chạy hằng ngày khi đặt `ID_RETENTION_DAYS` | `hardening-6.spec` |
| 20 | Night Audit không chạy trùng, chạy lại an toàn | khoá Redis `lock:night-audit:<cơ sở>:<ngày>` + khoá cơ sở + `night_audits UNIQUE` + một transaction + `folio_lines.source_key UNIQUE` | `hardening-6.spec`, `night-audit.spec` |
| 21 | Đối tác có hạn mức còn hoá đơn quá hạn thì không chuyển thêm công nợ | `agentOverdueTx` trong `syncArInvoiceTx`; hàng chờ city ledger trả `overdue`, `blocked` | `hardening-7.spec`, `ar.spec` |
| 21 | Hoa hồng chỉ tính khi khách đã trả phòng, folio đóng và công nợ đã thu đủ; tính trên tiền phòng chưa SC / VAT | `sales.accrue` bỏ qua đặt phòng còn hoá đơn công nợ chưa cấn trừ đủ | `sales.spec` |
| 22 | Báo hỏng gắn số phiếu sửa; báo hỏng đè đặt phòng liệt kê đủ các đặt phòng vướng | `room_out_of_orders.ticket_ref`, 409 kèm `conflicts[]` | `hardening-7.spec`, `housekeeping.spec` |
| 22 | Tạm ngừng phòng cần lý do + ngày dự kiến xong; nhắc phòng hỏng / tạm ngừng quá hạn | `rooms.oos_reason`, `oos_until`, confirm `hk.oos`, `GET maintenance/overdue`, chuông HK `maint-overdue` | `hardening-7.spec` |
| 23 | Cảnh báo bất thường: sai mật khẩu liên tiếp, quản lý đăng nhập máy lạ, huỷ / hoàn / giảm giá dồn dập trong ca, xuất dữ liệu khách / cho ở nội bộ ngoài giờ | `AnomalyService` quét nhật ký đã commit mỗi 30 giây (ngoài giao dịch nghiệp vụ), bảng `security_alerts` chống trùng, realtime + `ALERT_WEBHOOK_URL`, trang `/security`, quyền `SYS.SECURITY`, chuông BO | `hardening-7.spec` |
| 24 | CI: migration không phá dữ liệu, không sửa migration cũ, schema khớp; kiểm kiểu; test từng bộ; build api + web | `.github/workflows/ci.yml`, `packages/db/scripts/check-migrations.mjs` (`-- allow-destructive: lý do` khi cố ý) | chạy script trên máy dev |
| 24 | Thử tải đồng thời: đọc sơ đồ phòng, tạo đặt phòng, ghi folio | `apps/api/test/load/pms-stress.spec.ts` (`LOAD_TEST=1`, p95 < `LOAD_P95_MS` 250 ms) | 100 lượt đọc p95 51 ms, không 5xx / deadlock |

## Lệnh kiểm chứng của PR này
- `prisma validate`, `tsc --noEmit` (api, web), `next build`, vitest `@lc/shared`.
- Jest từng bộ (chạy cả bộ một lần có lỗi chéo dữ liệu có từ trước, xem PR #79).

## Cần chủ đầu tư quyết
- Thời hạn lưu số giấy tờ (`ID_RETENTION_DAYS`). Chưa đặt thì không tự xoá; mặc định khi bấm tay là 730 ngày.
- Giá sàn từng hạng phòng (mặc định chưa đặt).
- Ngưỡng cảnh báo (`ALERT_VOID_REFUND_MAX` mặc định 5 lần / ca, `ALERT_LOGIN_FAIL_MAX` 5 lần / 15 phút, giờ yên lặng `ALERT_QUIET_HOURS` 22-6) và kênh nhận cảnh báo (`ALERT_WEBHOOK_URL`).
