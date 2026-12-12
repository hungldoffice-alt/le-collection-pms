# Bảng ký duyệt gia cố (Phase 1–100, bổ sung theo từng PR)

Trạng thái theo từng PR. Một dòng chỉ được ghi là **Đạt** khi đã có kiểm chứng: test tự động, ràng buộc trong CSDL, hoặc build. PR chưa gộp thì kiểm soát của PR đó chưa có trên `main`.

| PR | Phase | Trạng thái (12/12/2026) |
|---|---|---|
| #79 `fix/hardening-2` | 1–4 | Đã gộp |
| #80 `fix/hardening-5-8` | 5–8 | Đã gộp |
| #81 `fix/hardening-9-12` | 9–12 | Đã gộp |
| #82 `fix/hardening-13-16` | 13–16 | Đã gộp |
| #83 `feat/controlled-overbooking` | Bán vượt có kiểm soát (quyết định riêng) | Đã gộp |
| #84 `fix/hardening-17-20` | 17–20 | Đã gộp |
| #85 `fix/hardening-21-24` | 21–24 | Đã gộp |
| #86 `fix/hardening-25-28` | 25–28 | Đã gộp |
| #87 `fix/hardening-29-32` | 29–32 | Đã gộp |
| #88 `fix/hardening-33-36` | 33–36 | Đã gộp |
| #89 `fix/hardening-37-40` | 37–40, thông báo "Có gì mới" | Chờ gộp |
| #90 `fix/date-format`, #91 `feat/brand-logos`, #92 `feat/print-standard` | Yêu cầu 12/12: ngày dd/mm/yyyy, logo, chuẩn in / tải về | Chờ gộp |
| #93 `fix/hardening-41-44` | 41–44 | Chờ gộp (sau #92) |
| #94 `fix/hardening-45-48` | 45–48 | Chờ gộp (sau #93) |
| #95 `fix/hardening-49-52` | 49–52 | Chờ gộp (sau #94) |
| #96 `fix/hardening-53-56` | 53–56 | Chờ gộp (sau #95) |
| #97 `fix/hardening-57-60` | 57–60 | Chờ gộp (sau #96) |
| #98 `fix/hardening-61-64` | 61–64 | Chờ gộp (sau #97) |
| #99 `fix/hardening-65-68` | 65–68 | Chờ gộp (sau #98) |
| #100 `fix/hardening-69-72` | 69–72 | Chờ gộp (sau #99) |
| #101 `fix/hardening-73-76` | 73–76 | Chờ gộp (sau #100) |
| #102 `fix/hardening-77-80` | 77–80 | Chờ gộp (sau #101) |
| #103 `fix/hardening-81-84` | 81–84 | Chờ gộp (sau #102) |
| #104 `fix/hardening-85-88` | 85–88 | Chờ gộp (sau #103) |
| #105 `fix/hardening-89-92` | 89–92 | Chờ gộp (sau #104) |
| #106 `fix/hardening-93-96` | 93–96 | Chờ gộp (sau #105) |
| PR này `fix/hardening-97-100` | 97–100, mục lục kiểm định 100 phase | Chờ gộp (sau #106) |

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
| 25 | Giao nhận đồ vải với xưởng giặt: phiếu gửi, đếm khi nhận, lệch phải ghi lý do | `linen_manifests` / `linen_manifest_lines` (CHECK số lượng), `POST linen-manifests/:id/receive` khoá FOR UPDATE, nhật ký `linen.receive_shortage`, quyền `HK.LINEN`, trang `/hk/linen`, chuông HK phiếu chờ nhận / thiếu | `hardening-8.spec` |
| 25 | Chi phí vật tư mỗi phòng có khách (CPOR) so định mức | `stock_items.par_per_occ_room`, báo cáo `cpor`, `linen-variance`, việc BO `cpor-over` | `hardening-8.spec` |
| 26 | Hợp đồng thuê mặt bằng: tiền thuê theo bậc tăng, cọc, sắp hết hạn | `property_leases` (CHECK), `rentAt()` làm tròn đồng từng bậc, quyền `GL.LEASE`, trang `/property-costs` | `hardening-8.spec` |
| 26 | Chỉ số điện nước theo thứ tự ngày; đồng hồ mới không tính tiêu thụ | `utility_readings` UNIQUE(cơ sở, đồng hồ, mã, ngày); chặn ghi lùi và chỉ số nhỏ hơn kỳ trước | `hardening-8.spec` |
| 26 | Phân bổ nội bộ giữa các cơ sở, P&L chuỗi loại trừ nội bộ | `POST intercompany-charges` (Nợ 632 cơ sở nhận / Có 5113 cơ sở cung cấp, nguồn `INTERCOMPANY`, cần quyền kế toán ở cả hai), báo cáo `chain-pnl` | `hardening-8.spec` |
| 27 | Trợ lý AI không tự ghi hay đọc hàng loạt: cần nhân viên khác duyệt, mã dùng một lần, khớp đúng nội dung, hết hạn 24 giờ | `ai_action_requests`, `aiGate` trong guard (sau kiểm quyền), `X-AI-Approval`, quyền `SYS.AI.APPROVE`, trang `/ai-approvals`, cấm tự duyệt | `hardening-8.spec` |
| 27 | Chống chèn lệnh qua dữ liệu khách (ghi chú, tên, phản hồi) | MCP bọc văn bản tự do trong `«UNTRUSTED_TEXT»`, bỏ ký tự điều khiển, cắt 500 ký tự; hướng dẫn AN TOÀN trong MCP | `apps/mcp` vitest |
| 28 | Bản dự phòng lễ tân khi PMS ngừng | `ContingencyService` mỗi 4 giờ: khách ở + số dư, đến / đi 48 giờ, sơ đồ phòng; HTML tự chứa, quyền tệp 0600, giữ 48 giờ, thư mục ngoài git; `GET properties/:id/contingency` có nhật ký `contingency.view` | `hardening-8.spec` |
| 28 | Quy trình khôi phục sau sự cố | `docs/DISASTER_RECOVERY_RUNBOOK.md`: CSDL, Redis, webhook ngân hàng, nhập lại thao tác ghi tay | tài liệu; diễn tập khôi phục 12/12 (0 lỗi) |
| 29 | Nhân viên điều động: giờ làm ghi theo cơ sở làm thực tế, chi phí nhân công chia theo nơi làm | `attendance.worked_property_id`; chấm công chọn cơ sở (theo ca hoặc quyền ở cơ sở đó); báo cáo `labor-allocation` (bảng lương đã duyệt × phút làm từng cơ sở) | `hardening-9.spec` |
| 29 | Chấm công chỉ trong mạng / vùng của cơ sở | `clock_policies` (dải IP, toạ độ + bán kính, bật / tắt), web chuyển IP thật và vị trí điện thoại; lần bị từ chối ghi `hr.clock_rejected` | `hardening-9.spec` |
| 29 | Tăng ca và làm đêm chỉ vào bảng lương khi quản lý duyệt | chấm ra ghi `ot_requested_minutes` (quá ca ≥ 15 phút), `night_requested_minutes` (22:00–06:00); nhân sự nhập tay cũng chỉ là đề nghị; `POST attendance/:id/decide-ot` (quản lý, không tự duyệt, nhật ký `hr.ot.decide`); khoá bảng công bị chặn khi còn đề nghị; phụ cấp làm đêm 30% miễn thuế (`payroll_lines.night_pay`) | `hardening-9.spec`, `hr.spec`, `payroll.spec` |
| 30 | Sự cố trong kỳ ở: Mới → Đang xử lý → Đã xử lý (ghi cách bù đắp) | `stay_incidents`, trang đặt phòng mục Sự cố, tab Sự cố ở Yêu cầu khách, việc FO `incidents` | `hardening-9.spec` |
| 30 | Còn sự cố chưa xử lý thì trả phòng phải xác nhận | trả phòng trả 409 `OPEN_INCIDENTS` nếu thiếu `ackOpenIncidents`; màn hình trả phòng hiện cảnh báo đỏ + ô xác nhận; nhật ký ghi `openIncidentsAcknowledged` | `hardening-9.spec` |
| 30 | Khảo sát: hài lòng mời đánh giá công khai, không hài lòng báo riêng quản lý | 4–5 sao (và giới thiệu 9–10 nếu có) trả `reviewLinks` (`properties.review_links`, chỉ https); điểm thấp: realtime, nhật ký `survey.escalated`, `GUEST_ALERT_WEBHOOK_URL`, việc FO `survey-low` | `hardening-9.spec` |
| 31 | Thẻ phòng có thời hạn; thu hồi ngay khi đổi phòng, trả phòng, huỷ, không đến | `SmartLockProvider` + `NoopLockProvider` (chưa chọn hãng), `key_credentials` (một thẻ hiệu lực / phòng, CHECK hạn), nhật ký `key.issue` / `key.revoke`, `docs/SMART_LOCK.md` | `hardening-9.spec` |
| 32 | Không dùng thư viện copyleft | `scripts/check-licenses.mjs` (pnpm licenses), chạy trong CI. Kết quả 12/12/2026: 899 thư viện, không có GPL / AGPL / SSPL; `jszip` giấy phép kép MIT hoặc GPL → dùng MIT; `buffers` MIT/X11 (đã xem nguồn) | CI |
| 32 | Chặn đưa khoá bí mật vào git | `scripts/check-secrets.mjs` (tệp .env, khoá riêng, token GitHub / AWS / Slack / Stripe / Google / Anthropic / OpenAI, JWT, chuỗi kết nối có mật khẩu), bước CI đầu tiên, `.githooks/pre-commit` (`pnpm hooks:install`) | CI; thử với tệp giả: chặn đúng 3 chỗ |
| 33 | Mã khuyến mãi không cộng dồn thì không dùng chung; cộng dồn áp theo thứ tự ưu tiên | `rate_promotions` (`stackable`, `priority`, khoảng đêm ở, số đêm tối thiểu, CHECK giá trị); `@lc/shared` `applyPromotions` / `promoStackingError`; đặt phòng nhận `promoCodes`, lưu `reservations.promo_codes`, giá từng đêm sau khuyến mãi, nhật ký `reservation.promo`; báo giá `rate-quote?promo=`; tab Giá → Khuyến mãi | `promo.test.ts`, `hardening-10.spec` |
| 33 | Khuyến mãi không phá giá sàn | giá sau khuyến mãi bị kéo lên `room_types.min_rate` (trả bớt phần giảm của mã áp sau); giá tay và mã không đi chung (bán dưới sàn vẫn phải quản lý duyệt, Phase 17) | `promo.test.ts`, `hardening-10.spec` |
| 33 | Gói trọn (phòng + ăn sáng / spa / đưa đón) tách doanh thu theo bộ phận | Night Audit tách gói sang bộ phận của gói (VAT, phí phục vụ theo bộ phận), tổng đúng giá trọn gói; mới: `rate_plan_packages.per_stay` (đưa đón tính một lần, ghi đêm đầu); gói không chọn được bộ phận hệ thống | `hardening-10.spec`, `night-audit.spec` |
| 34 | Đặt phòng ngoại tệ lưu đủ: tiền tệ, số tiền gốc, tỷ giá áp dụng, VND quy đổi | `reservations.source_currency / source_amount / source_exchange_rate / source_vnd_amount` (CHECK đủ bộ hoặc trống); tỷ giá bỏ trống = tỷ giá ngày; form đặt phòng mục "Đặt phòng bằng ngoại tệ" | `hardening-10.spec` |
| 34 | Thẻ / chuyển khoản ngoại tệ ghi đúng số VND ngân hàng | `vndAmount` khi thu ngoại tệ bằng thẻ, chuyển khoản; tỷ giá suy ra lưu vào `payments.exchange_rate`, lệch > 5% tỷ giá ngày bị chặn; tiền mặt luôn theo tỷ giá ngày | `hardening-10.spec` |
| 34 | Chênh lệch tỷ giá khép folio về 0 đúng tài khoản | bộ phận `FX_GAIN_LOSS` (chỉ hệ thống ghi), `POST folios/:id/fx-adjust` (quyền `CH.FX.ADJUST`, lý do ≥ 10 ký tự, nhật ký `folio.fx_adjust`): khách trả thiếu → Nợ 635 / Có 131, trả thừa → Nợ 131 / Có 515; không VAT, không phí phục vụ, không vào doanh thu, không lên hoá đơn; chỉ folio có ngoại tệ, trần `FX_ADJUST_MAX_VND` (mặc định 200.000 ₫) | `hardening-10.spec` |
| 35 | Danh mục đã dùng thì lưu trữ, không xoá | không có API xoá hạng phòng, phòng, mã giá, dịch vụ; mới: `room_types.is_active / archived_at`, `rate_plans.archived_at`, `rate_promotions.archived_at` (CHECK ngừng thì phải có thời điểm lưu trữ); khoá ngoại lịch sử chuyển SET NULL → RESTRICT (đặt phòng → mã giá / đại lý / hợp đồng, thanh toán → đại lý, sự kiện → đại lý, phiếu kho → nhà cung cấp, người ở → phòng) | `hardening-10.spec` |
| 35 | Không ngừng hạng phòng / mã giá khi còn đặt phòng chưa đến | mã giá còn đặt phòng CONFIRMED / TENTATIVE: 409, chọn mã để chuyển (`migrateToRatePlanId`, giữ giá từng đêm, nhật ký `rate_plan.migrate`); hạng phòng còn phòng đang dùng, đặt phòng chờ xếp, hợp đồng, khối sự kiện: 409; hạng lưu trữ không thêm / chuyển phòng vào, không hiện khi tìm phòng | `hardening-10.spec` |
| 35 | Mã danh mục viết hoa, không trùng trong cơ sở | `@@unique([propertyId, code])` có sẵn; mới: CHECK `code = upper(code)` trên `room_types`, `rate_plans`, `special_services`, `rate_promotions` (dữ liệu cũ được đổi sang in hoa khi không trùng) | `hardening-10.spec` |
| 36 | WebSocket không nhân đôi, không rò khi mở cả ca | `lib/realtime.ts` `useRealtime`: một hàm bọc cố định mỗi sự kiện, `socket.off(event, fn)` + ngắt khi rời màn hình, hàm xử lý mới đọc qua ref; 3 chỗ dùng (Yêu cầu khách, trang thanh toán QR, trang khách lưu trú) chuyển sang; `scripts/check-web-listeners.mjs` trong CI chặn mở socket trực tiếp, listener / interval không gỡ | CI; 246 tệp, 0 lỗi |
| 36 | Không mất dữ liệu đang nhập | `components/pms/unsaved.tsx`: `beforeunload` + hỏi lại khi bấm sang màn hình khác (quy định `sys.discard_changes`); dùng ở Đặt phòng mới / khách vãng lai, Thu tiền + ghi dịch vụ folio (cả khi thu gọn folio), Night Audit đang chạy | `tsc`, `next build` |
| 37 | Đặt online chờ chuyển khoản có hạn, quá hạn trả phòng | xác nhận online đặt `hold_expires_at` = `BOOKING_PAYMENT_TTL_MINUTES` (mặc định 20 phút), trả `payBy`; bộ dọn (khoá Redis) huỷ đặt phòng WEB chưa có khoản thu nào, huỷ mã VietQR chờ, trả đêm phòng, nhật ký `reservation.hold_released`; tiền về: xoá hạn; tiền về sau khi huỷ: vẫn ghi folio + nhật ký `reservation.late_payment` | `hardening-11.spec`, `booking.spec` |
| 37 | Đóng bán / CTA / CTD / số đêm tối thiểu, tối đa được thực thi | tạo đặt phòng kiểm `checkRestrictions` từng hạng: vi phạm → 409; quyền mới `FO.RES.RESTRICTION` (quản lý) + lý do ≥ 5 ký tự để vượt, nhật ký nhạy cảm `reservation.restriction_override`; nội bộ, đoàn hợp đồng, khối sự kiện không áp; form đặt phòng hiện ô lý do cho người có quyền | `hardening-11.spec` |
| 38 | Phiếu quà tặng không tiêu trùng | khoá `FOR UPDATE` khi thu bằng phiếu (có sẵn); mới: CHECK `gift_vouchers_balance_chk` (0 ≤ số dư ≤ mệnh giá); hai lần dùng đồng thời chỉ một thành công | `hardening-11.spec`, `gift-vouchers.spec` |
| 38 | Nợ phiếu chưa dùng theo dõi như doanh thu chưa thực hiện | bán phiếu Có 3387, dùng phiếu Nợ 3387 (có sẵn); mới: báo cáo `voucher-liability` (số dư tại ngày tính lại từ lượt dùng, phiếu hết hạn còn dư tách riêng, đối chiếu số dư TK 3387 sổ cái) | `hardening-11.spec` |
| 39 | Nhật ký chống sửa có thể kiểm chứng | `audit_logs.chain_seq / prev_hash / entry_hash`; hàm CSDL `audit_chain_seal` (mỗi phút, ngoài giao dịch nghiệp vụ) băm SHA-256(băm trước, số thứ tự, nội dung); `audit_chain_verify()`; trigger `audit_logs_guard`: không xoá, không sửa nội dung, dòng đã niêm phong bất biến; `pnpm --filter @lc/db verify:audit-chain [--seal] [--at=seq:hash]`; trang Cảnh báo hiện tình trạng + mốc đầu chuỗi | `hardening-11.spec` (sửa khi tắt trigger bị phát hiện) |
| 39 | Vai trò kiểm toán độc lập chỉ đọc | `Role.EXTERNAL_AUDITOR`; `AuthGuard`: chỉ GET trong `AUDITOR_READ_ROUTES`, không route `@Sensitive`; nhật ký chỉ thực thể tài chính; menu chỉ trang sổ sách | `hardening-11.spec` |
| 40 | Tài liệu bàn giao | `docs/RBAC_PERMISSION_MATRIX.md` (quy tắc, ngưỡng duyệt, bảng quyền sinh bằng `scripts/gen-rbac-matrix.mjs`), `docs/UAT_ACCEPTANCE_SCRIPT.md` (38 ca cho 7 nhóm, bảng ký) | đọc duyệt |
| (yêu cầu 12/12) | Thông báo "Có gì mới" sau mỗi lần cập nhật | `apps/web/lib/release-notes.ts`, hộp thoại một lần / tài khoản theo vai trò, trang `/whats-new`, `users.last_seen_release`, `GET/POST auth/me/release`; quy tắc viết ở `docs/RELEASE_NOTES.md` | `hardening-11.spec`, `next build` |
| 41 | Hợp đồng chủ sở hữu, hạn mức tự ở | bảng `owner_contracts` (phòng thuộc chủ, phí quản lý %, quỹ FF&E %, đêm miễn phí / năm, khoảng cấm tự ở, phí dọn mỗi lượt); quyền `GL.OWNER` (kế toán, quản lý); đặt phòng Nội bộ gắn `owner_contract_id`: kiểm đúng phòng, trong thời hạn, ngoài ngày cấm, không vượt số đêm miễn phí năm (kiểm lại khi đổi ngày); trang `/owners` | `hardening-12.spec` |
| 41 | Quyết toán chủ sở hữu không lộ dữ liệu khách | `GET owner-contracts/:id/settlement?month=`: doanh thu phòng thuần (dòng ROOM Night Audit, tính cả dòng đảo) − hoa hồng − vật tư buồng phòng phân bổ theo đêm bán − phí quản lý − FF&E − phí dọn; chỉ số tổng hợp, không tên / liên hệ khách; nhật ký `owner.settlement.view`; báo cáo `owner-settlement`; bản in có khung công ty + ô ký | `hardening-12.spec` |
| 42 | Tin xác nhận đặt phòng, nhắc cọc | loại tin `BOOKING_CONFIRMED` (đặt trong 48 giờ, chưa đến) và `DEPOSIT_REMINDER` (đến trong `DEPOSIT_REMINDER_DAYS` ngày, không phải OTA thu hộ / đại lý, chưa có khoản thu); khoá chống gửi trùng gồm `milestone` (ngày đến); mẫu email vi/en + ZNS/WhatsApp tạo sẵn ở trạng thái tắt | `hardening-12.spec`, `messaging.spec` |
| 42 | Không lộ đường dẫn nội bộ, số điện thoại chuẩn | `stripDeepLinks`: email chỉ giữ đường dẫn công khai có mã (`/survey`, `/stay`, `/invoice`, `/book`); `toE164` (+84…) / `e164` (định dạng gửi ZNS, WhatsApp) | `hardening-12.spec` |
| 43 | Đánh giá khách, phân loại | bảng `guest_reviews` (kênh, điểm quy về thang 5, chống trùng `source + external_id`); phân loại từ khoá vi/en: an toàn, vệ sinh, nhân viên, tiếng ồn, ăn uống, giá trị, wifi; quyền `SM.REVIEW`; trang `/reviews` có điểm trung bình theo kênh | `hardening-12.spec` |
| 43 | Phản hồi rủi ro phải được duyệt, không tự đăng | điểm < 4/5 hoặc nhắc an toàn / vệ sinh → `PENDING_MANAGER_APPROVAL`; duyệt cần `SM.REVIEW.APPROVE` (quản lý), không phải người soạn, không phải tài khoản AI; chỉ đánh dấu "Đã đăng" sau khi duyệt; hệ thống không gọi API đăng lên kênh | `hardening-12.spec` |
| 44 | Hàng có hạn dùng theo lô, FEFO | `stock_items.perishable`; `stock_lots` + `stock_lot_moves`; nhập phải có hạn dùng, không nhập lô đã hết hạn (cả nhận hàng theo đơn mua); xuất dùng / chuyển kho lấy lô hết hạn sớm nhất trước, không xuất lô hết hạn (409 nêu lô); kiểm kê thiếu huỷ lô hết hạn trước; huỷ phiếu trả lại lô, chặn khi lô đã xuất một phần; báo cáo `stock-expiry` (`STOCK_EXPIRY_ALERT_DAYS`, mặc định 15) | `hardening-12.spec`, `inventory.spec` |
| 44 | Định mức món, chênh lệch food cost | `menu_recipe_lines`; `GET/PUT fnb-items/:id/recipe` (sửa: quản lý + `POS.MENU`, nhật ký `fnb.recipe.update`); trang `/fnb/recipes`; báo cáo `food-cost-variance`: món đã thanh toán × định mức so với xuất kho bộ phận F&B, theo giá bình quân | `hardening-12.spec` |
| 45 | Đưa đón gắn đặt phòng, không trùng xe / tài xế, không quá chỗ | bảng `vehicles` (số chỗ, số kiện), `transfer_jobs` (đón / tiễn, sân bay / bến tàu, số hiệu chuyến, giờ, số khách, hành lý, xe, tài xế = nhân viên cơ sở); ràng buộc CSDL `transfer_jobs_vehicle_no_overlap`, `transfer_jobs_driver_no_overlap` (exclusion trên [giờ chạy, giờ rảnh)); API báo lỗi rõ trước; quá số chỗ / hành lý → 409; quyền `FO.TRANSFER`, `FO.TRANSFER.CONFIG`; trang `/transfers` | `hardening-13.spec` |
| 45 | Phí đưa đón vào folio, miễn phí theo gói | hoàn tất chuyến có phí: ghi folio đặt phòng (hoặc folio riêng nếu không có folio mở) bộ phận `TRANSFER`, khoá chống trùng `TRANSFER:<id>`; gói giá có dịch vụ bộ phận TRANSFER → tự miễn phí; miễn phí ngoài gói cần `FO.TRANSFER.COMP` (quản lý) + lý do, nhật ký nhạy cảm | `hardening-13.spec` |
| 46 | Chống trùng phòng trị liệu + kỹ thuật viên có thời gian dọn | đã có từ trước: exclusion `spa_appt_no_overlap_therapist / _resource` trên [bắt đầu, kết thúc + buffer) | `spa.spec` |
| 46 | Hoa hồng kỹ thuật viên chỉ khi hoàn tất và tiền chắc chắn | `spa_therapists.commission_bp`; lịch hoàn tất ghi phòng khách đang ở → ghi nhận ngay (`ROOM_IN_HOUSE`); thu tại spa → khi folio thu đủ (`PAID`, quét định kỳ `SPA_COMMISSION_INTERVAL_MS`); cơ sở tính = dòng folio trừ giảm trừ; mỗi lịch một lần; CHECK CSDL chỉ lịch COMPLETED có hoa hồng; tỷ lệ ẩn khỏi màn hình đặt lịch; báo cáo `spa-commission`, trang `/spa/therapists` | `hardening-13.spec` |
| 47 | Kho giấy phép, bảo hiểm, hợp đồng bảo trì | `compliance_documents` (PCCC, ANTT, ATTP, nước, giấy phép kinh doanh, bảo hiểm, hợp đồng bảo trì; số, nơi cấp, ngày cấp, hết hạn, số ngày báo trước); gia hạn tạo bản mới, bản cũ ngừng; quyền `SYS.COMPLIANCE` (quản lý, kế toán); trang `/licenses` | `hardening-13.spec` |
| 47 | Cảnh báo leo thang 60 / 30 / 7 ngày | kiểm định kỳ (`COMPLIANCE_CHECK_INTERVAL_MS`, khoá Redis): chạm mốc thì tạo `compliance_alerts` (mỗi mốc một lần, `UNIQUE(document_id, stage)`), gửi `COMPLIANCE_WEBHOOK_URL` hoặc `ALERT_WEBHOOK_URL`; hết hạn = mốc 0 | `hardening-13.spec` |
| 48 | Bảng điều hành chuỗi | `GET bi/executive`: OTB 30 / 60 / 90 ngày (đêm phòng, công suất, doanh thu theo giá đặt, ADR) so cùng kỳ (cùng thứ, đặt phòng có trước cùng ngày năm trước); TRevPAR 30 ngày (phòng, ăn uống, spa, đưa đón, giặt là, khác, doanh thu thuần); tiền thu trong ngày theo hình thức (tiền mặt, VietQR, chuyển khoản, thẻ, công nợ OTA); chỉ cơ sở người xem được giao; trang `/executive` | `hardening-13.spec` |
| 49 | Đối chiếu 3 chiều PO / phiếu nhập / hoá đơn | `purchase_invoices.purchase_order_id`, `match_status` (NOT_APPLICABLE / MATCHED / VARIANCE / VARIANCE_APPROVED), `match_detail`; nhận hàng theo PO có hoá đơn → so đơn giá với PO, số lượng hoá đơn với số nhận, tiền hàng với giá trị nhận theo giá PO; hoá đơn nhập tay gắn PO → so với phiếu nhập chưa có hoá đơn; ngưỡng `PO_MATCH_PRICE_TOL_BP` (200 = 2%), `PO_MATCH_QTY_TOL_BP` (0), `PO_MATCH_AMOUNT_TOL_VND` (10.000) | `hardening-14.spec` |
| 49 | Chặn thanh toán khi lệch, quản lý ký duyệt | trả NCC: không vượt công nợ 331 trừ tổng hoá đơn đang lệch; chỉ định hoá đơn thì hoá đơn phải sẵn sàng thanh toán; `POST accounting/purchase-invoices/:id/approve-variance` quyền `AP.MATCH.APPROVE` (quản lý), lý do ≥ 10 ký tự, người lập hoá đơn không tự duyệt, nhật ký nhạy cảm; CHECK CSDL `purchase_invoices_variance_approval_chk`; trang `/accounting/match` | `hardening-14.spec` |
| 50 | Chống trùng không gian tính cả thời gian dựng / dọn | `event_sessions.setup_minutes / teardown_minutes` (mặc định theo `function_spaces`), trigger tính `block_starts_at / block_ends_at`; exclusion `event_session_no_overlap` chuyển sang [bắt đầu − dựng, kết thúc + dọn); CHECK 0–720 phút | `hardening-14.spec` |
| 50 | BEO tách việc theo bộ phận | phát hành BEO sinh `event_tasks`: dựng (hạn = giờ dựng), bếp / F&B (kèm món, ghi chú), kỹ thuật AV, dọn; phát hành lại thay việc chưa xong, giữ việc đã xong; `POST event-tasks/:id/done` quyền `SM.EVENT.TASK`; trang `/mice/tasks` | `hardening-14.spec` |
| 50 | Mốc cọc gắn folio tổng | `event_deposit_milestones` (thứ tự, hạn, số tiền > 0); tiền thu trên folio tổng trả dần từng mốc → PAID / PARTIAL / DUE / OVERDUE; tổng mốc = tiền cọc yêu cầu | `hardening-14.spec` |
| 51 | Chứng chỉ SOP của nhân viên | `sop_certifications` (mã SOP, ngày cấp, hết hạn, người cấp, thu hồi); một chứng chỉ đang dùng mỗi SOP (unique một phần); quyền `HR.SOP.CERTIFY` (quản lý), không tự cấp, nhật ký nhạy cảm; tab Nhân sự > Chứng chỉ SOP | `hardening-14.spec` |
| 51 | Chặn thao tác rủi ro cao khi chưa có chứng chỉ | `@RequireSopCert` trong AuthGuard: Night Audit (`SOP_NIGHT_AUDIT`); hoàn tiền mặt (`SOP_CASHIER`); duyệt giá dưới sàn (`SOP_RATE_OVERRIDE`); chỉ chặn khi `SOP_CERT_ENFORCE` bật mã đó (mặc định tắt để không khoá người đang làm); quản trị chuỗi bỏ qua | `hardening-14.spec` |
| 52 | Tách việc nặng khỏi API lễ tân | BullMQ (`JOB_QUEUE=redis`): Night Audit `{ async: true }` → 202 + `GET jobs/:id`; bản dự phòng, báo cáo định kỳ đẩy vào hàng đợi; `API_ROLE=api` tắt tác vụ nền ở bản sao HTTP, `dist/worker.js` chạy tác vụ nền; compose dịch vụ `worker` (profile `scale`, mặc định tắt) | `hardening-14.spec` (chế độ trong tiến trình), build |
| 52 | Realtime nhiều bản sao | `REALTIME_ADAPTER=redis`: socket.io Redis adapter (`@socket.io/redis-adapter`); worker phát qua `@socket.io/redis-emitter`; web chỉ dùng websocket nên không cần sticky session | build |
| 53 | Tài sản theo nhóm, phòng, bảo hành | `assets.category` (FFE, OSE, IT, VEHICLE, BUILDING, OTHER, CHECK CSDL), `room_id` (phòng cùng cơ sở), `serial_no`, `warranty_expires_at` | `hardening-15.spec` |
| 53 | Điều chuyển tài sản giữa cơ sở | `POST assets/:id/transfer` quyền `FA.TRANSFER` (kế toán, quản lý, nhạy cảm): một bút toán chuyển nguyên giá 211 và hao mòn 214 (công cụ / trả trước chuyển giá trị còn lại 242) theo cơ sở; chặn khi đã chạy khấu hao từ tháng điều chuyển; khoá cùng khoá chạy khấu hao của hai cơ sở; bảng `asset_transfers` (CHECK hai cơ sở khác nhau) | `hardening-15.spec` |
| 53 | Khấu hao dưới GOP | báo cáo `chain-pnl`: dòng khấu hao TSCĐ (bút toán `DEPRECIATION`, dòng "Khấu hao") tách khỏi chi phí hoạt động, cột Khấu hao TSCĐ và Sau khấu hao; phân bổ CCDC / trả trước vẫn là chi phí hoạt động | `hardening-15.spec` |
| 54 | Cảnh báo điện, nước, gas, dầu tăng bất thường | mỗi lần ghi chỉ số: tiêu thụ / đêm phòng có khách (phòng bán, không tính Nội bộ) trong khoảng giữa hai lần đọc, không có khách thì / ngày; so trung bình `UTILITY_BASELINE_READINGS` (4) kỳ trước cùng đồng hồ, cần ít nhất `UTILITY_BASELINE_MIN` (2); vượt `UTILITY_SPIKE_PCT` (20%) → `utility_alerts` (một cảnh báo mỗi lần đọc), gửi `UTILITY_WEBHOOK_URL` / `ALERT_WEBHOOK_URL`; đồng hồ `FUEL` (dầu máy phát) | `hardening-15.spec` |
| 54 | Kỹ thuật ghi kết quả kiểm tra | `POST utility-alerts/:id/ack` quyền `HK.UTILITY.ALERT`, ghi chú ≥ 3 ký tự, nhật ký `utility.alert_ack`; trang Chi phí cơ sở hiện cảnh báo chưa xử lý | `hardening-15.spec` |
| 55 | Mời nâng hạng trước khi đến | `upgrade_offers`: đặt phòng đã xác nhận, đến trong `UPSELL_MIN_DAYS`–`UPSELL_MAX_DAYS` (1–2) ngày, không Nội bộ / sự kiện / bán vượt; hạng kế tiếp theo giá công bố; chỉ mời khi hạng đó trống nhiều hơn `UPSELL_BUFFER_ROOMS` (2) cho mọi đêm; phụ thu = chênh lệch × (100 − `UPSELL_DISCOUNT_PCT` 50)% làm tròn `UPSELL_ROUND_VND`; mỗi dòng phòng mời một lần; CHECK tổng = giá × đêm, chỉ một lời mời mở mỗi dòng phòng (unique một phần); quyền `FO.UPSELL`; trang `/upsell`; tự tạo theo lịch khi đặt `UPSELL_INTERVAL_MS` | `hardening-15.spec` |
| 55 | Khách nhận qua link, nguyên tử | trang công khai `/upgrade/<mã 32 ký tự>` không hiện tên / liên hệ khách; nhận: khoá lời mời `FOR UPDATE`, kiểm hạn, đặt phòng chưa đổi, chọn phòng trống (ưu tiên sạch), chuyển mọi đêm, ghi folio bộ phận `ROOM_UPGRADE` (doanh thu phòng, chỉ hệ thống ghi, khoá `UPSELL:<id>`) trong một giao dịch; nhận lần hai 409 | `hardening-15.spec` |
| 56 | Khung pháp nhân theo cơ sở (mặc định một công ty) | bảng `organizations` (mã, MST duy nhất, địa chỉ, loại OWNED / MANAGED / FRANCHISE, tài khoản VietQR, logo, đã có hoá đơn điện tử riêng); `properties.organization_id` (trống = công ty chính, RESTRICT); chỉ quản trị chuỗi thêm / sửa / gắn, lý do, nhật ký nhạy cảm; không đổi MST khi pháp nhân đã có hoá đơn | `hardening-15.spec` |
| 56 | Chứng từ theo pháp nhân | `legalEntityFor`: tiêu đề in, file tải về, tài khoản VietQR theo pháp nhân của cơ sở; hoá đơn điện tử bị chặn cho cơ sở thuộc pháp nhân riêng chưa bật hoá đơn riêng (không xuất dưới MST công ty chính) | `hardening-15.spec`, `einvoice.spec`, `payments.spec` |
| 57 | Giá theo công suất | bảng `yield_rules` (theo cơ sở hoặc hạng phòng, ngưỡng công suất [từ, đến), điều chỉnh −50%…+100%, chỉ N ngày tới; CHECK CSDL); công suất tính từ đêm phòng bán có khách (không tính Nội bộ); áp trong `planNightlyRates` nên báo giá, đặt phòng, đặt online, lịch giá, gợi ý giá đều cùng một giá; làm tròn 1.000 ₫; quy tắc giảm chỉ cho hạng có giá sàn và không xuống dưới giá sàn; quyền `RM.YIELD` (quản lý, nhạy cảm) | `hardening-16.spec`, `rates.spec`, `revenue.spec` |
| 57 | Khoá giá ngày đã hứa | bảng `rate_locks` (CHECK từ ≤ đến): đêm bị khoá không áp quy tắc; lễ tân / kinh doanh khoá được (`RM.YIELD|SM.RATE`), chỉ quản lý gỡ; trang `/revenue/yield` | `hardening-16.spec` |
| 58 | Phí cà thẻ (MDR) | khoản thu thẻ ghi loại thẻ (`card_scheme`), phí ước tính theo `CARD_MDR_BP_<LOẠI>` / `CARD_MDR_BP` (CHECK chỉ thẻ); đối soát `POST payments/:id/card-settlement` quyền `CH.CARD.SETTLE`: bảng riêng `card_settlements` (khoản thu đã qua Night Audit không sửa được), CHECK phí + thực nhận = khách trả, một lần mỗi khoản, phí > `MDR_MAX_BP` (5%) bị chặn, bút toán BN Nợ 6427 / Có 1121; trang `/accounting/cards` | `hardening-16.spec`, `folio.spec`, `payments.spec` |
| 58 | Hồ sơ khiếu nại thẻ (chargeback) | `GET reservations/:id/chargeback-evidence` quyền `CH.CHARGEBACK` (kế toán, quản lý), nhật ký nhạy cảm: đặt phòng, giờ nhận / trả thực tế từ nhật ký chuỗi băm, điều kiện giá / huỷ, thẻ phòng, folio, thanh toán, dòng thời gian; số giấy tờ, email, điện thoại, tham chiếu thẻ đều che; bản in song ngữ `/reservations/<id>/chargeback` | `hardening-16.spec` |
| 59 | Thuế nhà thầu nước ngoài | đối tác `is_foreign`, tỷ lệ VAT / TNDN (mặc định 5% / 5%), gộp thuế (gross-up) hay không (CHECK CSDL); trích hoa hồng hoặc ghi hoá đơn OTA tự ghi `fct_entries` (khoá `source_ref` duy nhất) và bút toán Nợ 1331 / Có 33311 (VAT), Nợ 6417 / Có 3338 (TNDN); hoá đơn trùng số 409; bảng kê tháng theo OTA và cơ sở (`GET fct/schedule`, mẫu 01/NTNN); quyền `TAX.FCT`; trang `/accounting/fct` | `hardening-16.spec`, `sales.spec` |
| 60 | Khôi phục theo thời điểm (PITR) | bật được lưu WAL (`PG_ARCHIVE_MODE=on`): `wal-archive.sh` không ghi đè, ghi tạm rồi đổi tên; `base-backup.sh` tạo bản gốc hằng tuần có SHA256, giữ `PITR_KEEP_BASE` bản, dọn WAL cũ; `backup.sh` cảnh báo khi quá 8 ngày không có bản gốc hoặc 15 phút không có WAL; `verify-backup-sandbox.sh --pitr --target` khôi phục vào container tách mạng, kiểm số bảng, migration, sổ cái cân, không trùng đêm phòng; runbook mục 2.5 | diễn tập khôi phục PG16 tới thời điểm đích (dòng sau mốc bị loại), `bash -n` |
| 61 | Đối soát sao kê ngân hàng | bảng `bank_statement_lines` (khoá trùng `bank_account + transaction_ref`, một dòng sổ chỉ khớp một dòng sao kê `gl_line_id UNIQUE` + FK, CHECK trạng thái: khớp phải có dòng sổ, giải trình ≥ 10 ký tự); nhập sao kê CSV / dán từ Excel; khớp tự động với dòng sổ cái 112x (mọi nguồn: chuyển khoản khách / VietQR, thu công nợ, trả nhà cung cấp, phí) theo số chứng từ / tham chiếu rồi theo số tiền ± `BANK_RECON_WINDOW_DAYS` (3) ngày, mơ hồ thì để treo; khớp tay cùng số tiền, giải trình, bỏ khớp (kỳ chưa khoá), nhật ký; quyền `GL.BANK.RECON`; trang `/accounting/bank-recon` | `hardening-17.spec`, `accounting.spec` |
| 61 | Khoản treo chặn khoá sổ | khoá sổ tháng (`closePeriod`) từ chối khi còn dòng sao kê `UNMATCHED` có ngày trong tháng, liệt kê tài khoản và số dòng | `hardening-17.spec` |
| 62 | Không lưu số thẻ / CVV | `PanRedactInterceptor` toàn cục chạy trước validate: bỏ trường CVV / CVC, che số thẻ (đầu số Visa / Master / Amex / JCB / UnionPay / Discover / Napas + Luhn) còn 4 số cuối trong mọi trường văn bản, kể cả webhook (chữ ký vẫn kiểm trên rawBody gốc); số thẻ trên địa chỉ (query) bị từ chối 400; nhật ký (`AuditService`) làm sạch lần nữa; `GET security/pan-scan` quét các cột văn bản tự do, chỉ trả vị trí và 4 số cuối; thẻ quét trên trang `/security` | `hardening-17.spec`, `pan.test.ts` (vitest) |
| 62 | Che thông tin cá nhân | danh sách / tìm khách đã che điện thoại, email (có từ trước); hồ sơ khách nay luôn che số giấy tờ, kể cả quản lý; xem đầy đủ phải bấm `POST guests/:id/pii` có lý do, quyền `FO.GUEST.PII`, nhật ký nhạy cảm `guest.pii_access` | `guests.spec` |
| 63 | Dự báo dòng tiền 13 tuần | tuần từ thứ Hai; đầu kỳ = số dư 111x + 112x; thu: công nợ phải thu còn mở theo hạn, khách tự trả khi trả phòng (trừ OTA thu hộ, Nội bộ, đại lý công nợ), mốc cọc sự kiện chưa thu; chi: hoá đơn nhà cung cấp còn nợ (FIFO theo hạn, bỏ hoá đơn lệch 3 chiều chưa duyệt), tiền thuê có tăng giá theo kỳ, lương (đã duyệt chưa trả + ước theo tháng gần nhất ngày `PAYROLL_PAY_DAY`), thuế 3331x / 3334 / 3338 nộp ngày `TAX_PAY_DAY`; khoản quá hạn dồn tuần đầu; theo cơ sở và pháp nhân; quyền `FIN.CASHFLOW`; trang `/accounting/cash-forecast` | `hardening-17.spec` |
| 63 | Cảnh báo thanh khoản | `properties.min_cash_reserve`, `organizations.min_cash_reserve` (CHECK ≥ 0), công ty chính `COMPANY_MIN_CASH_RESERVE`; tuần đầu tiên dưới mức hiện trên trang dự báo và `bi/executive.liquidity` (bảng điều hành) | `hardening-17.spec` |
| 64 | Xác thực 2 lớp (TOTP) | RFC 6238 (HMAC-SHA1, 6 số, 30 giây, lệch ±1 bước), không thư viện ngoài; mã bí mật mã hoá AES-256-GCM (`TOTP_ENC_KEY`); đăng nhập 2 bước (vé chờ mã 5 phút không gọi API được), một mã chỉ dùng một lần (Redis), sai nhiều lần khoá như mật khẩu; 8 mã khôi phục băm SHA-256 dùng một lần; bật / tắt đăng xuất mọi máy khác; quản trị đặt lại có lý do; `MFA_ENFORCE_ROLES` (ví dụ ADMIN,MANAGER,ACCOUNTANT) bắt buộc: chưa bật chỉ vào được trang tài khoản; trang `/me/security` | `hardening-17.spec` (gồm véc-tơ thử RFC) |
| 64 | Thu chi trong mạng nội bộ cơ sở | `properties.allowed_ip_cidrs` (chỉ quản trị sửa, có lý do); `@OnPremise` trên thu tiền, huỷ phí / huỷ thu, giảm trừ, chuyển folio, khép tỷ giá, thanh toán / huỷ / chuyển phiếu nhà hàng, huỷ phiếu quà tặng; tải Excel / CSV / tệp ngân hàng cũng bị kiểm; áp cho `ONPREM_ROLES` (mặc định lễ tân, nhà hàng, spa) không có vai trò quản lý tại cơ sở; miễn theo tài khoản `users.ip_exempt` (quản trị, lý do); chặn ghi nhật ký `security.network_block`; web chuyển IP thật (`X-Forwarded-For`), API cần `TRUST_PROXY=1` | `hardening-17.spec` |
| 65 | Sự kiện bất khả kháng | bảng `force_majeure_events` (quản lý khai báo, quyền `FO.FM.DECLARE`; tối đa 31 ngày, không khai lùi quá 7 ngày; CHECK ngày, căn cứ ≥ 10 ký tự, trần giá hỗ trợ, số ngày giữ cọc 1–730; kết thúc ghi người / lúc); trang `/force-majeure` | `hardening-18.spec` |
| 65 | Miễn phí, giữ cọc, giá hỗ trợ có gắn nhãn | chỉ khi sự kiện ACTIVE và ngày kinh doanh / ngày đến nằm trong khoảng; quyền `FO.FM.ACTION` (lễ tân, quản lý), lý do ≥ 10 ký tự: huỷ / không đến có `forceMajeureEventId` được thu thấp hơn chính sách không cần `FO.FEE.WAIVE`; `defer-deposit` giữ cọc trên folio làm tín dụng đến `deposit_credit_until` (không vào danh sách phải hoàn); `extend` gia hạn khách đang ở, giá ≤ giá đang ở và ≤ trần sự kiện, được dưới giá sàn, ghi giá từng đêm gia hạn cùng transaction; mỗi thao tác một dòng `force_majeure_actions` (số tiền miễn / giữ / chênh lệch) + nhật ký `force_majeure.*`; báo cáo theo sự kiện | `hardening-18.spec`, `cancel-fees.spec` |
| 66 | Khoá truy cập khi đình chỉ / nghỉ việc | trạng thái mới `SUSPENDED`; đổi sang `SUSPENDED` / `TERMINATED`: khoá tài khoản + tăng `token_version` (mọi JWT cũ hết hiệu lực), ngắt socket realtime phòng `user:<id>` (cả qua Redis emitter), gỡ lịch ca từ hôm nay, nhật ký `hr.employee.offboard`; xếp ca cho người đình chỉ / nghỉ hoặc sau ngày nghỉ việc bị chặn; khoá tài khoản tay cũng ngắt socket | `hardening-18.spec`, `hr.spec`, `auth.spec` |
| 66 | Định biên, hợp đồng, BHXH | `headcount_budgets` theo cơ sở + bộ phận (quyền `HR.HEADCOUNT`), `employees.si_enrolled`; quét 6 giờ / lần (`HR_ALERT_INTERVAL_MS`): hợp đồng hết hạn trong `HR_CONTRACT_ALERT_DAYS` (30) ngày, bộ phận vượt định biên (mỗi tháng / mỗi mức một lần), đi làm quá `HR_SI_GRACE_DAYS` (30) ngày chưa BHXH; `hr_alerts.ref_key UNIQUE` chống báo trùng; gửi `HR_ALERT_WEBHOOK_URL` qua hàng đợi (chỉ mã nhân viên); trang `/hr/headcount` | `hardening-18.spec` |
| 67 | Quét ngoại lệ ngay sau Night Audit | `ExceptionScannerService.scan` chạy sau khi Night Audit commit (lỗi quét không làm hỏng Night Audit): (1) phòng có khách đêm đó giá 0 không phải Nội bộ / chủ ở / giá hỗ trợ bất khả kháng; (2) trả phòng quá 24 giờ còn số dư folio (trừ folio OTA thu hộ); (3) cùng người ≥ 2 lần giảm trừ / điều chỉnh / hoàn / đảo thu, mỗi lần dưới `SPLIT_ACTION_THRESHOLD_VND` (1.000.000) mà tổng vượt; ≥ 3 bill giảm giá trong 5 điểm % sát trần nhân viên; `audit_exceptions UNIQUE(rule, ref_key)` không lặp lại; `night_audits.exception_count` | `hardening-18.spec`, `night-audit.spec` |
| 67 | Báo cáo cho điều hành / kiểm toán | bản tóm tắt không tên khách gửi `AUDIT_DIGEST_WEBHOOK_URL` / `ALERT_WEBHOOK_URL`; `bi/executive.auditExceptions` đếm đang mở theo cơ sở; trang `/audit-exceptions` (kiểm toán độc lập đọc được); giải trình ≥ 10 ký tự, quyền `SYS.AUDIT.EXCEPTION`, người bị nêu tên không tự giải trình | `hardening-18.spec` |
| 68 | Hàng đợi webhook gửi đi + hàng chết | `webhook_deliveries` (CHECK URL http/https); mọi webhook cũ (cảnh báo bảo mật, giấy phép, điện nước, khảo sát điểm thấp) chuyển qua `OutboundWebhookService.enqueue`; gửi ngay một lần, lỗi thì thử lại 30 giây × 2ⁿ (trần 6 giờ, nhiễu 10%), quá `WEBHOOK_MAX_ATTEMPTS` (8) vào `DEAD`; nhận việc bằng `FOR UPDATE SKIP LOCKED` (nhiều worker không gửi trùng); chữ ký `X-LC-Signature` HMAC-SHA256 trên `timestamp.body` (`WEBHOOK_SIGNING_SECRET`), `X-LC-Delivery` để đối tác chống trùng; xem / gửi lại một hoặc hàng loạt (quản trị chuỗi, nhật ký `webhook.replay`); danh sách ẩn query của URL; trang `/admin/integrations` | `hardening-18.spec` |
| 68 | Khoá API đối tác xoay không gián đoạn | `api_keys` (chỉ lưu SHA-256, so sánh hằng thời gian), gắn tài khoản dịch vụ (không gắn tài khoản quản trị) nên dùng chung phân quyền; header `X-API-Key` / `Authorization: ApiKey`; xoay: khoá mới dùng ngay, khoá cũ còn hiệu lực `graceHours` (mặc định `API_KEY_GRACE_HOURS` 24, tối đa 168), tắt sớm được; thu hồi có lý do; khoá hiện một lần; không dùng cho realtime; không áp bắt buộc 2 lớp cho khoá máy | `hardening-18.spec` |
| 69 | Hiệu suất mẻ sản xuất | `production_batches` (giặt / nước, CHECK số lượng ≥ 0, hiệu suất 0–10000 phần vạn): hiệu suất = thành phẩm / (thành phẩm + phế phẩm) làm tròn xuống; mục tiêu theo mẻ hoặc `PRODUCTION_TARGET_YIELD_BP_WATER` (9800) / `_LAUNDRY` (9700); dưới mục tiêu đánh dấu `below_target` và báo `production.yield` qua hàng đợi webhook `PRODUCTION_ALERT_WEBHOOK_URL`; nguyên liệu có mặt hàng kho thì lập phiếu xuất kho (TK 632 hoặc nhóm chi phí hợp lệ) cùng transaction, xuất quá tồn thì không ghi mẻ; số mẻ `SXN/SXG yymmdd-nnn` khoá theo cơ sở; quyền `IV.PRODUCTION`; báo cáo hiệu suất gộp theo tổng số lượng; trang `/production` | `hardening-19.spec` |
| 69 | Sổ vỏ bình 20L ký quỹ | `container_accounts` (một nơi nhận: cơ sở trong chuỗi hoặc khách sỉ, CHECK đúng một; UNIQUE theo xưởng + loại vỏ + nơi nhận), `container_moves` (giao / nhận / mất, CHECK số lượng > 0); khoá sổ `FOR UPDATE` mỗi lần ghi; nhận vỏ / ghi mất không vượt số vỏ nơi nhận đang giữ; ký quỹ giao theo đơn giá hiện hành, hoàn theo bình quân đang giữ; mất vỏ cần lý do (xác nhận mức 2 `iv.container_loss`), ký quỹ phần đó chuyển sang giữ lại; ngừng sổ chặn giao, vẫn nhận vỏ; quyền `IV.CONTAINER`; báo cáo ký quỹ phải hoàn / giữ lại (không tự ghi sổ cái) | `hardening-19.spec` |
| 70 | Chặn chấm công giả vị trí | `clock_policies` thêm `allowed_bssids`, `require_checkpoint`, `max_accuracy_m` (CHECK 5–5000 m): khi bật kiểm tra, ứng dụng báo vị trí giả lập luôn bị từ chối; khớp BSSID Wi-Fi của cơ sở là đạt; bắt buộc mã điểm chấm công thì IP / vùng không còn đủ; định vị có sai số 0 hoặc lớn hơn mức cho phép không tính là trong vùng; lần bị từ chối ghi nhật ký `hr.clock_rejected` (có cờ giả lập, sai số, BSSID, đã nhập mã) | `hardening-19.spec`, `hr.spec` |
| 70 | Mã điểm chấm công đổi mỗi phút | HMAC-SHA256(`CLOCK_CHECKPOINT_SECRET`, hoặc `JWT_SECRET`) của cơ sở + phút → 6 số; nhận mã phút hiện tại và phút trước (hết hạn sau 2 phút), riêng từng cơ sở, so sánh hằng thời gian; `GET properties/:id/clock-checkpoint` cho quản lý / nhân sự có `HR.ATTENDANCE`; màn hình `/hr/checkpoint` tự đổi mã; ô nhập mã trên nút chấm công | `hardening-19.spec` |
| 70 | Phiên đăng nhập theo thiết bị, thu hồi từng máy | `user_sessions` (mỗi lần đăng nhập một phiên, JWT mang `sid`; mã thiết bị ngẫu nhiên cookie `lc_did` → `X-Device-Id`, trình duyệt / IP / lần hoạt động cuối cập nhật tối đa 5 phút một lần); phiên bị thu hồi thì token đó bị từ chối ngay và socket realtime phòng `session:<sid>` bị ngắt, các máy khác không ảnh hưởng; tự thu hồi / đăng xuất máy khác tại `/me/security`; quản lý (`SYS.SESSION`) / CNTT (`SYS.USER`) xem và thu hồi tại `/admin/users/<id>/sessions` (lý do, xác nhận mức 2 `sys.session_revoke`, nhật ký nhạy cảm), không đụng tài khoản quản trị; khoá tài khoản / nghỉ việc / đổi hoặc đặt lại mật khẩu / bật tắt 2 lớp đánh dấu mọi phiên khác đã thu hồi; token cũ không có `sid` hết hạn tự nhiên | `hardening-19.spec`, `auth.spec`, `access.spec`, `hardening-17.spec` |
| 71 | Gắn nguồn tiếp thị cho đặt phòng | `reservations.utm_source / utm_medium / utm_campaign / referral_code` (chuẩn hoá viết thường, giá trị lạ bị bỏ; chỉ mục theo chiến dịch); trang đặt phòng `/book?utm_…&ref=` chuyển vào giữ phòng; form / API đặt phòng nhận các trường này | `hardening-19.spec`, `@lc/shared attribution.test` |
| 71 | Lợi nhuận ròng theo kênh / chiến dịch | `marketing_campaigns` (mã = utm_campaign, CHECK chữ thường), `campaign_spends` (CHECK > 0); quyền `SM.CAMPAIGN` (quản lý, kinh doanh), chiến dịch chung chuỗi chỉ tài khoản toàn chuỗi; `GET marketing/roi`: theo ngày đến, đặt phòng đã xác nhận / đang ở / đã đi, không tính Nội bộ; doanh thu = giá từng đêm + giường phụ; hoa hồng = bảng hoa hồng đã ghi nhận; giảm giá khuyến mãi từ nhật ký áp mã; ròng = doanh thu − hoa hồng − quảng cáo; hiệu quả = ròng / (hoa hồng + giảm giá + quảng cáo); trang `/marketing` | `hardening-19.spec` |
| 72 | Dọn mã, phụ thuộc, chỉ mục | `scripts/check-console.mjs` (không sót `console.log` / `debugger`), `scripts/check-unused-deps.mjs` (dependencies khai mà không dùng) chạy trong CI; thêm 27 chỉ mục cho khoá ngoại bảng nhiều dòng (đặt phòng, thanh toán, kho, lịch ca…); `packages/db/scripts/check-fk-indexes.mjs` liệt kê 32 khoá ngoại còn lại (bảng cấu hình nhỏ) | CI, `check-migrations.mjs` |
| 73 | Điểm đặt hàng động theo phòng đã đặt | `stock_items.transit_lead_days` (CHECK 0–60, null = `ISLAND_TRANSIT_LEAD_DAYS`), `stock_season_buffers` (CHECK ngày, hệ số 50–300%); nhu cầu trong (ngày đi đường + `REORDER_SAFETY_DAYS`) = định mức × phòng có khách đã đặt (room_nights) hoặc bình quân xuất 30 ngày, nhân hệ số mùa cao nhất; trừ tồn và PO chưa nhận đủ; quyền `IV.REORDER` cho mùa đệm; `GET stock/dynamic-reorder`, trang `/inventory/reorder`; chỉ đề xuất | vitest `reorder.test.ts`; jest `hardening-20` P73 |
| 74 | Giá hợp đồng theo mùa | `contract_rate_seasons` (CHECK ngày, giá ≥ 0): mùa phải trong hạn hợp đồng, hạng phải có giá hợp đồng, cùng hạng không chồng ngày; đặt phòng theo hợp đồng ghi giá từng đêm (`reservation_night_rates`); audit `sales.contract.seasons` | jest `hardening-20` P74 |
| 74 | Job nhả allotment, tắt hợp đồng hết hạn | `AllotmentReleaseService` mỗi giờ (`ALLOTMENT_RELEASE_INTERVAL_MS`, 0 = tắt; chạy tay `POST allotments/release`): ghi `allotments.released_at / released_rooms` (CHECK ≤ số giữ) cho phần SOFT quá cut-off, một lần; hợp đồng có đêm cuối < ngày kinh doanh bị tắt; audit `allotment.release`, `sales.contract.expire` | jest `hardening-20` P74 (chạy lại không ghi trùng) |
| 75 | Báo cáo ESG | `GET esg`: điện (kWh), nước (m³) mỗi đêm khách / phòng có khách từ `utility_readings`; chai nhựa tránh được = thành phẩm nước × `production_batches.plastic_avoided_per_unit` (CHECK 0–1000) hoặc `ESG_BOTTLES_PER_WATER_UNIT`; CO₂ chỉ khi đặt `ESG_GRID_KG_CO2_PER_KWH`; quyền `SM.ESG`; trang `/esg` | jest `hardening-20` P75 |
| 75 | Khách chọn sống xanh | `eco_opt_ins` (UNIQUE đặt phòng + đêm + loại): chỉ khách đang ở, đêm trong kỳ lưu trú; quyền `HK.ECO` (buồng, lễ tân, quản lý); tiết kiệm ước tính theo `ESG_LINEN_REUSE_*`, `ESG_SKIP_SERVICE_*` | jest `hardening-20` P75 |
| 76 | Khoá khẩn cấp toàn hệ thống | `system_lockdowns` (chỉ một bản đang bật: chỉ mục duy nhất từng phần); chỉ ADMIN (`SYS.LOCKDOWN`, hỏi lại mức 3, gõ KHOA): ảnh chụp pháp chứng (kiểm chuỗi audit, phiên mở, khoá API, cảnh báo gần nhất, đăng nhập 24 giờ), tăng `token_version` mọi tài khoản trừ người bật, thu hồi mọi phiên, ngắt mọi socket; trong lúc khoá: chỉ ADMIN đăng nhập / gọi API, khoá API và route công khai (webhook thanh toán, đặt phòng trực tuyến) trả 503, hàng đợi webhook ra ngoài dừng; audit `security.lockdown.start/end`, cảnh báo `LOCKDOWN` | jest `hardening-20` P76 |
| 76 | Sổ tay sự cố an ninh mạng | `docs/CYBER_INCIDENT_PLAYBOOK.md`: phân loại, 15 phút đầu, giữ chứng cứ, khôi phục, thông báo (Nghị định 13/2023 về dữ liệu cá nhân: 72 giờ), bài học | tài liệu |
| 77 | Mô phỏng mở cơ sở mới | `GET strategy/benchmarks` (12 tháng: công suất, giá bình quân, doanh thu khác, chi phí trực tiếp, cố định / phòng, điện nước / phòng-đêm từ sổ cái và đêm phòng), `POST strategy/feasibility` (36–120 tháng, tăng dần công suất, công suất hoà vốn, tháng thu hồi vốn, ma trận giá × công suất); hàm thuần `simulateFeasibility` / `sensitivityMatrix`; chỉ đọc; quyền `FIN.FEASIBILITY`; trang `/strategy/feasibility` | vitest `feasibility.test.ts`; jest `hardening-21` P77 |
| 78 | Phí thương hiệu / tiếp thị / công nghệ / quản lý | `brand_fee_rules` (một quy tắc / cơ sở, CHECK ≤ 20%, số tiền ≥ 0), `brand_fee_statements` (UNIQUE cơ sở + tháng, CHECK cộng đúng, trigger cấm sửa / xoá); tính từ 511/521 bộ phận ROOMS và tổng doanh thu thuần, bỏ bút toán kết chuyển và nội bộ; lập trong transaction khoá sổ tháng; không lùi hiệu lực về tháng đã lập; chỉ tài khoản toàn chuỗi, quyền `GL.BRANDFEE`; trang `/accounting/brand-fees`, tải Excel / CSV | jest `hardening-21` P78; `accounting` (khoá sổ) |
| 79 | Tắt máy êm | `enableShutdownHooks` (API, worker), `ShutdownService`: SIGTERM → `/api/health` 503 `draining`, chờ `SHUTDOWN_DRAIN_MS`, rồi đóng HTTP / BullMQ / tác vụ nền / Prisma; compose `init: true`, `stop_grace_period`; keep-alive 65 giây | jest `hardening-21` P79; `docker compose config` |
| 79 | Migration không khoá bảng | `check-migrations.mjs` (từ migration `20270131…`): ALTER bảng lớn cần `SET lock_timeout`, CREATE INDEX bảng lớn phải CONCURRENTLY, ADD COLUMN NOT NULL phải có DEFAULT; `-- allow-blocking: <lý do>`; `docs/ZERO_DOWNTIME_MIGRATIONS.md` | CI; thử với migration vi phạm (3 lỗi) |
| 80 | Kiểm tra kiến trúc tự động | `test/architecture.spec.ts`: module NestJS không vòng / không forwardRef; vòng thư mục không tăng (5 vòng cũ ghi nhận); hạ tầng không import nghiệp vụ; service ghi tiền phải có `AuditService`; controller không tự gắn guard | jest `architecture` 4/4 (CI) |
| 80 | Hiến chương kiến trúc | `docs/ENTERPRISE_ARCHITECTURE_CHARTER.md`: cấu trúc, bảo mật, toàn vẹn tài chính, vận hành, phát hành, ngoài phạm vi | tài liệu |
| 81 | Giới hạn kết nối CSDL | Compose `DATABASE_URL` thêm `connection_limit=${DB_POOL_SIZE:-20}&pool_timeout=${DB_POOL_TIMEOUT:-10}` (Prisma); số bản sao × pool < `max_connections` | `docker compose config` |
| 81 | Giám sát sức khoẻ máy chủ | `/api/health`: bộ nhớ tiến trình (rss, heap), ổ đĩa vùng app / media (`statfs`, không lộ đường dẫn), số kết nối CSDL / `max_connections`; 503 khi ổ đĩa > `HEALTH_DISK_MAX_PCT` (90%), CSDL > `HEALTH_DB_MAX_MS`, Redis > `HEALTH_REDIS_MAX_MS`, kết nối > `HEALTH_DB_CONN_MAX_PCT`; Docker healthcheck dùng sẵn | jest `hardening-22` P81 |
| 81 | Xoay vòng nhật ký, dọn tệp tạm | `x-logging` json-file 20m × 5 cho cả 9 dịch vụ; `TempCleanupService` mỗi giờ xoá tệp cũ hơn `TEMP_MAX_AGE_HOURS` trong `MEDIA_DIR/.tmp` và `lcpms-*` ở thư mục tạm (chỉ tệp thường, không theo symlink) | jest `hardening-22` P81 |
| 82 | Kho ảnh / tài liệu (DAM) | `media_assets` (cơ sở, hạng phòng, loại HERO / ROOM_GALLERY / SPA_MENU / BRAND_KIT / FLOOR_PLAN / INSPECTION; CHECK sha256, đường dẫn không `..`, từ chối phải có lý do); tệp ở volume `MEDIA_DIR` (ghi tệp tạm rồi đổi tên); MIME xác định bằng magic bytes (JPEG / PNG / WebP / PDF; SVG, HTML, đổi đuôi bị 415), cỡ tối đa `MEDIA_MAX_BYTES` chặn ngay ở multer; chặn trùng theo SHA-256; ảnh thu nhỏ JPEG bằng thư viện JS thuần (pngjs, jpeg-js; không libvips LGPL); quyền `SM.MEDIA` (quản lý, kinh doanh), duyệt `SM.MEDIA.APPROVE` (quản lý); audit `media.upload/approve/reject/archive/update`; trang `/media`; sao lưu hằng ngày nén `MEDIA_DIR` (bỏ `.tmp`) kèm SHA-256 cạnh bản CSDL | vitest `media.test.ts`; jest `hardening-22` P82 |
| 82 | Chỉ ảnh đã duyệt ra ngoài | `GET public/media/:id` chỉ APPROVED, không bao giờ ảnh kiểm tra; `nosniff`, CSP chặn mã; trang đặt phòng `/book` (ảnh cơ sở, ảnh hạng phòng) đọc `booking/properties` / `availability` chỉ gồm ảnh APPROVED | jest `hardening-22` P82 |
| 83 | Kiểm tra PCCC, thiết bị bằng QR | `inspection_checkpoints` (mã QR bí mật ≥ 16 ký tự, UNIQUE; tần suất ca / ngày / tuần / tháng theo giờ VN), `inspection_logs` (trigger cấm sửa / xoá, `qr_verified`, kỳ, số đo, ảnh), `inspection_alerts` (UNIQUE điểm + loại + kỳ); quét tem → ghi kết quả; ảnh bắt buộc phải do chính người kiểm tải lên trong `INSPECTION_PHOTO_MAX_AGE_MIN` phút, mỗi ảnh dùng một lần, không công khai; số đo hồ bơi (pH, clo), nhiên liệu máy phát, áp suất bình ngoài ngưỡng tự thành BẤT THƯỜNG; quyền `HK.INSPECT` (buồng, lễ tân, kỹ thuật, quản lý), danh mục / tem / xử lý cảnh báo `HK.INSPECT.CONFIG` (quản lý; người kiểm không xem được mã QR qua danh sách); đổi tem làm tem cũ vô hiệu (hỏi lại mức 2) | vitest `media.test.ts` (kỳ, ngưỡng); jest `hardening-22` P83 |
| 83 | Cảnh báo bất thường / bỏ sót | Bất thường: cảnh báo ngay; bỏ sót: quét kỳ vừa hết mỗi `INSPECTION_SCAN_INTERVAL_MS` (khoá Redis, mỗi điểm mỗi kỳ một lần, điểm tạo giữa kỳ không tính); gửi realtime `property:<id>` và webhook `INSPECTION_WEBHOOK_URL` / `ALERT_WEBHOOK_URL` qua hàng đợi Phase 68; quản lý ghi cách xử lý để đóng; nhật ký tải Excel; trang `/inspections`, tem `/inspections/labels`, trang quét điện thoại `/inspections/scan/<mã>` | jest `hardening-22` P83 |
| 84 | Bản in cho khách vi / en | Từ điển kiểu chặt `packages/shared/src/print-i18n.ts` (`PRINT_EN: PrintDict` bắt buộc đủ khoá), `printLabel` vi / en / song ngữ, đọc số tiền tiếng Anh `vndWordsEn`; `PrintDocument` nhận `lang` (MST, Số, Ngày, ô ký, In lúc, tên công ty tiếng Anh); folio tạm tính viết lại theo từ điển; mới: phiếu đăng ký lưu trú (không in số giấy tờ đã lưu), phiếu thu cọc (mỗi khoản một phiếu, số tiền bằng chữ); `?lang=vi|en|both`, mặc định theo quốc tịch khách | vitest `media.test.ts` (đủ khoá, không rỗng); `next build` |
| 84 | Chặn chữ gõ cứng trong bản in cho khách | `scripts/check-print-i18n.mjs` trong CI: khung in chung và 3 bản in cho khách không được có chữ tiếng Việt ngoài từ điển (bỏ qua chú thích, dòng `i18n-ok` là thông báo cho nhân viên) | CI; thử chèn chữ cứng (bị chặn) |
| 85 | Dự án cải tạo theo mốc nghiệm thu | `capex_projects` (ngân sách, nhà thầu, kỳ; CHECK ngân sách > 0, ngày kết thúc ≥ bắt đầu), `capex_milestones` (tổng mốc không vượt ngân sách; gắn một hoá đơn nhà thầu, UNIQUE; CHECK nghiệm thu phải đủ số biên bản, người ký nhà thầu, bản scan, người nghiệm thu); bản scan lưu kho ảnh loại `CERTIFICATE` (không bao giờ công khai); quyền `FA.CAPEX` (kế toán, quản lý), nghiệm thu `FA.CAPEX.CERTIFY` (chỉ quản lý, hỏi lại mức 2, không đảo ngược); trang `/capex` | jest `hardening-23` P85 |
| 85 | Chặn trả nhà thầu khi chưa nghiệm thu | `PayablesService.assertPayable`: hoá đơn gắn mốc chưa nghiệm thu bị giữ như hoá đơn lệch đối chiếu (trả đích danh → 409; tổng trả không vượt công nợ trừ phần bị giữ) | jest `hardening-23` P85, `hardening-14` |
| 85 | Phòng thi công / phòng sát công trình | `capex_rooms` (WORK_ZONE / NOISE_BUFFER); `assertConstructionClear` gọi trong `InventoryService.hold` (mọi đường xếp phòng): phòng thi công không xếp khách nào trong kỳ dự án; phòng sát công trình không xếp khách VIP, khách có thẻ / sở thích / yêu cầu "yên tĩnh"; bắt đầu thi công: còn đặt phòng vướng thì từ chối, phòng thi công chuyển OOS kèm lý do; hoàn tất / huỷ: phòng về Bẩn để dọn | jest `hardening-23` P85; vitest `ops.test.ts` |
| 86 | Giữ lô nước chờ kiểm tra | `production_batches.qc_status` (WATER bắt buộc QC_PENDING → QC_PASSED / QC_REJECTED, CHECK), pH, TDS, cách tiệt trùng UV / ozone, kết quả; ngưỡng `WATER_QC_*` (mặc định QCVN 6-1:2010/BYT: pH 6,5–8,5, TDS ≤ 500 ppm); kết luận một lần; loại lô báo webhook `production.qc_reject`; quyền `IV.WATER.QC` (kho, quản lý) | jest `hardening-23` P86; vitest `ops.test.ts` |
| 86 | Chỉ giao bình đầy từ lô đạt | Giao vỏ bình (DELIVER) phải chọn lô đạt, không vượt số còn lại (`dispatched_qty`, CHECK ≤ sản lượng và chỉ khi QC_PASSED, khoá dòng lô) | jest `hardening-23` P86, `hardening-19` |
| 86 | Sổ kiểm thực 3 bước, lưu mẫu 24 giờ | `food_safety_logs` (bước trước / trong chế biến / trước khi ăn, theo bữa và bếp; trigger cấm sửa / xoá FOOD_SAFETY_LOG_IMMUTABLE; mục không đạt phải ghi cách xử lý), `food_samples` (CHECK lưu ≥ 24 giờ, không huỷ trước hạn), `food_safety_alerts` (FAILED_STEP ngay khi có mục không đạt; MISSING_STEPS / MISSING_SAMPLE sau giờ kết thúc bữa `FOOD_MEAL_END_*` cho bếp đã dùng sổ bữa đó trong 7 ngày; mỗi bữa mỗi loại một lần; realtime + webhook `FOOD_SAFETY_WEBHOOK_URL`); quyền `POS.HACCP`; quản lý ghi cách xử lý để đóng cảnh báo; trang `/haccp` | jest `hardening-23` P86 |
| 87 | Sổ giao ca điện tử | `shift_log_entries` (khách VIP đến, folio chưa xong, kỹ thuật, sự cố với khách, khác; mức Thấp / Bình thường / Cao / Khẩn; không xoá, đóng phải ghi cách xử lý, CHECK); quyền `HK.SHIFTLOG` (lễ tân, buồng, nhà hàng, quản lý); trang `/shift-log` | jest `hardening-23` P87 |
| 87 | Xác nhận bàn giao khi mở ca | Mở ca thu ngân lễ tân (không gắn điểm bán) phải gửi đủ id các việc Cao / Khẩn đang mở, thiếu → 409 `HANDOVER_ACK_REQUIRED` kèm danh sách; ghi `shift_log_acks` (việc, ca, người, giờ) cùng transaction mở ca; hộp mở ca trên `/front-desk` bắt tick từng việc | jest `hardening-23` P87; thử trên trình duyệt |
| 88 | E2E 5 luồng doanh thu | Playwright `e2e/` trên API + web bản build thật: (1) tạo đặt phòng trên giao diện, đặt trùng và hai lệnh cùng phòng cùng lúc chỉ một thành công; (2) ghi CCCD rồi nhận phòng, phòng từ trống sạch sang có khách; (3) ghi dịch vụ, thu tiền, số dư 0; (4) trả phòng, folio đóng không ghi thêm được; (5) Night Audit, ngày kinh doanh sang ngày mới; job `e2e` trong CI (CSDL thử seed mới, lưu báo cáo khi lỗi) | `npx playwright test` 5/5; CI `e2e` |
| 88 | Bản build API khởi động được | E2E chạy `node dist/main.js` nên bắt được lỗi chỉ có ở bản build (đã bắt và sửa: import trực tiếp `multer` không khai báo, đẩy lên PR #103) | CI `e2e` |
| 89 | Tuổi nợ theo pháp nhân, cơ sở, đối tác | `GET ar/aging`: hoá đơn công nợ còn mở chia chưa đến hạn, 0–30, 31–60, 61–90, trên 90 ngày quá hạn; nhóm theo pháp nhân (`legalEntityFor`: MST riêng hoặc công ty chính), cơ sở, đối tác; trang `/ar/dunning`; kiểm toán độc lập đọc được | jest `hardening-24` P89; vitest `finance-ops.test.ts` |
| 89 | Nhắc nợ theo mốc T-3, T+1, T+15 | `DunningService` chạy định kỳ (`AR_DUNNING_INTERVAL_MS`, khoá Redis) hoặc bấm tay (`AR.DUNNING`): gửi sao kê (hoá đơn đến hạn + tổng dư nợ, quá hạn) qua email nhận sao kê của đối tác; `ar_dunning_notices` UNIQUE(hoá đơn, mốc) nên không nhắc trùng; chỉ mốc đang hiệu lực (hoá đơn cũ không nhận 3 thư một lúc); chưa có email / SMTP thì ghi SKIPPED, lỗi gửi ghi FAILED và thử lại lượt sau | jest `hardening-24` P89 |
| 89 | Khoá tín dụng quá 30 ngày | `assertAgentCreditTx`: đối tác còn hoá đơn quá hạn > `AR_CREDIT_HOLD_DAYS` (30) → 409 `CREDIT_HOLD` khi chuyển công nợ (folio, thu ngân nhà hàng, trả phòng) và khi tạo đặt phòng gắn đối tác (hợp đồng, sự kiện, đoàn); tính theo dữ liệu hiện tại nên thu đủ là hết khoá ngay; lượt quét đặt / gỡ cờ `credit_hold_at` và ghi nhật ký `ar.credit_hold` / `ar.credit_release` | jest `hardening-24` P89 |
| 89 | Quản trị cho vượt khoá | `AR.CREDIT.OVERRIDE` (nhóm SYS, không vị trí nào có sẵn, chỉ quản trị hệ thống toàn chuỗi); bắt buộc lý do ≥ 10 ký tự, tối đa 30 ngày, hỏi lại mức 2, nhật ký nhạy cảm; huỷ cho vượt sớm được | jest `hardening-24` P89 |
| 90 | Gọi buồng phòng kiểm phòng khi trả phòng | `POST reservations/:id/checkout-inspection` (lễ tân, `FO.CHECKOUT`): ghi giờ gọi, phát `CHECKOUT_INSPECTION_REQUEST` tới màn hình buồng phòng của cơ sở và người được phân công dọn phòng đó hôm nay (`user:<id>`); phòng đã kiểm thì không gọi lại; nút "Gọi kiểm phòng" trên danh sách khách đi; thẻ "Kiểm phòng khách trả" có chuông trên `/hk` | jest `hardening-24` P90; thử trên trình duyệt |
| 90 | Một chạm "Không dùng gì" hoặc kê minibar / bồi thường kèm ảnh | `departure-check` thêm `noConsumption`, `damages` (bộ phận DAMAGE, TK 711, không VAT), `photoId` (kho ảnh nhóm `DAMAGE`, riêng tư, tải qua route handler); không được vừa "không dùng gì" vừa kê; kết quả `departure_result` (CHECK NO_CONSUMPTION / CHARGED); ghi bồi thường hỏi lại mức 2; quyền `HK.CHECKOUT.INSPECT` (buồng, quản lý); lễ tân thấy kết quả trước khi thu tiền | jest `hardening-24` P90, `hardening-3` |
| 91 | Ánh xạ tài khoản theo TT99/2025 | `coa_mappings` (phần mềm ALL / MISA / FAST, TK PMS, bộ phận USALI tuỳ chọn → TK chi tiết bên phần mềm; CHECK mã; UNIQUE); ưu tiên đúng phần mềm + bộ phận → phần mềm → chung + bộ phận → chung; không có dòng thì giữ số PMS; TK PMS phải có trong hệ thống tài khoản; quyền `GL.EXPORT`, nhật ký `gl.coa_mapping` | jest `hardening-24` P91; vitest `finance-ops.test.ts` |
| 91 | Chứng từ ghi sổ cân, xuất MISA / FAST | `GET accounting/journal-vouchers`: lấy sổ cái (`gl_entries`, đã cân bằng trigger), tách cặp Nợ / Có (`entryToPairs`), theo ngày hoặc gộp tháng `CTGS-yyyymm`; tổng cặp = tổng Nợ = tổng Có, lệch thì 400; CSV (dòng 1 là tiêu đề cột, nhập thẳng) hoặc Excel có tiêu đề công ty; cột theo mẫu MISA / FAST; trang `/accounting/journal-export` | jest `hardening-24` P91 |
| 92 | KPI tháng từ số liệu thật | `GET properties/:id/kpi`: lễ tân (doanh thu nâng hạng do mình chào, ca thu ngân lễ tân khớp tiền, điểm khảo sát khách mình làm nhận phòng), buồng phòng (số lần dọn xong, dọn phòng vừa trả trong `KPI_HK_TURNAROUND_MIN` từ `turnoverMin` ghi vào nhật ký, tỉ lệ phòng mình dọn được kiểm đạt), xưởng (phiếu đồ vải nhận về đúng hạn + lô kiểm chất lượng đúng hạn, lô đạt hiệu suất + phiếu không thiếu); chỉ tiêu không số liệu bỏ khỏi điểm; mục tiêu `KPI_*`; quyền `HR.KPI`; trang `/hr/kpi`, tải Excel / CSV | jest `hardening-24` P92; vitest `finance-ops.test.ts` |
| 92 | Chốt KPI để tính thưởng | `kpi_scorecards`: chỉ chốt tháng đã kết thúc; trigger `KPI_SCORECARD_IMMUTABLE` cấm sửa số / xoá; một bản còn hiệu lực mỗi người mỗi tháng (UNIQUE có điều kiện); quản lý huỷ chốt có lý do rồi chốt lại; hỏi lại mức 2 | jest `hardening-24` P92 |
| 93 | Dòng hoá đơn theo nhóm thuế, không thuế suất bình quân | `buildLines` gộp theo bộ phận + thuế suất; mỗi dòng có `taxCategory` (ROOM_SERVICES, SPA_WELLNESS, FNB_STANDARD, ALCOHOL_EXCISE, SERVICE_CHARGE, OTHER_SERVICES; CHECK trong CSDL); `lineVatConsistent` từ chối dòng có thuế lệch thuế suất của chính nó (ngoài sai số làm tròn từng dòng folio) | hardening-25 |
| 93 | Lưu XML đã gửi, mốc gửi, mã CQT | `einvoice_xml_archives` (nguyên văn XML gửi VNPT / bản thử nghiệm, sha256, lần gửi; trigger `EINVOICE_XML_ARCHIVE_IMMUTABLE` cấm sửa / xoá); `einvoices.submitted_at`, `xml_sha256`, `cqt_received_at`; `GET einvoices/:id/xml` (kế toán) | hardening-25 |
| 93 | Cảnh báo gửi trễ trong ngày | `einvoiceSla`: chưa có mã sau `EINVOICE_ALERT_AFTER_MIN` (60) phút = trễ, lỗi, sang ngày (giờ VN); tác vụ hoá đơn báo một lần mỗi hoá đơn (`alerted_at`) qua sự kiện `EINVOICE_ALERT` và webhook `EINVOICE_ALERT_WEBHOOK_URL` / `ALERT_WEBHOOK_URL`; `GET properties/:id/einvoices/late`, khung đỏ ở /invoices | hardening-25 |
| 94 | GOP trước phân bổ và lợi nhuận sau phân bổ | Quy tắc phân bổ có sẵn (FIXED = FIXED_SPLIT, ROOMS = ROOM_COUNT_PRO_RATA, REVENUE = REVENUE_SHARE); báo cáo `chain-pnl` tách bút toán phân bổ (nguồn ALLOC và bút toán đảo của nó) khỏi GOP: cột GOP trước phân bổ, phân bổ, sau phân bổ, lợi nhuận sau phân bổ; toàn chuỗi cộng phân bổ = 0 | hardening-25, hardening-8, hardening-15 |
| 95 | Tài sản số: tên miền, chữ ký số, SSL, thuê bao OTA, email | `ComplianceKind` thêm DOMAIN_NAME, DIGITAL_SIGNATURE_CA, SSL_CERT, OTA_SUBSCRIPTION, WORKSPACE_TENANT; `renewal_cost`, `owner_role`, `auto_renew`; mốc báo 45 / 15 / 0 ngày (giấy phép giữ 60 / 30 / 7); `GET digital-assets/renewal-budget` chi phí gia hạn 12 tháng; không lưu mật khẩu, PIN, khoá bí mật | hardening-25 |
| 96 | Hoá đơn mua từ 5 triệu phải trả không dùng tiền mặt | `purchase_invoices.tax_deductibility` (NOT_REQUIRED / PENDING_PAYMENT / DEDUCTIBLE / NON_DEDUCTIBLE_TAX_ADJUSTMENT); trả qua ngân hàng thiếu số chứng từ → 400; trả tiền mặt phải xác nhận (409 `CASH_NON_DEDUCTIBLE`), ghi Nợ TK hoá đơn / Có 1331 phần thuế và chỉ tiêu [25] tờ khai trừ tương ứng; CHECK `purchase_invoices_noncash_ref_chk`; bổ sung chứng từ `POST purchase-invoices/:id/non-cash-ref` | hardening-25, hardening-23 |
| 96 | Gói đối chiếu thuế năm | `GET accounting/tax-audit-pack?year=` (`TAX.AUDIT`, json / xlsx / csv): doanh thu PMS đã qua Night Audit = hoá đơn có mã trong năm ± doanh thu năm trước / sau, chưa xuất đến 31/12, phát sinh trên hoá đơn năm trước, hoá đơn lệch folio, hoá đơn không gắn folio; chênh lệch không giải thích được phải = 0; tiền khách trả trước tại 31/12; hoá đơn mua trả tiền mặt; trang /accounting/tax-audit | hardening-25 |
| 97 | Sổ yêu cầu của khách về dữ liệu cá nhân | `privacy_requests` (xoá / xem / rút đồng ý, kênh, người nhận, hạn = nhận + `PRIVACY_REQUEST_SLA_HOURS` 72 giờ); hoàn tất yêu cầu xoá gọi ẩn danh có sẵn (khách còn đặt phòng / folio mở → 409, phải chờ hoặc từ chối có lý do); trigger `PRIVACY_REQUEST_IMMUTABLE` cấm xoá và cấm sửa sau khi đóng; quyền `SYS.PRIVACY.REQUEST` (quản lý), nhật ký nhạy cảm; mục trên `/privacy`, quá hạn tô đỏ | jest `hardening-26` P97 |
| 97 | Dấu thời gian giấy tờ, đánh dấu đã xoá | trigger `id_verified_stamp` ghi `id_verified_at` khi nhập / đổi số giấy tờ (khách và người ở cùng), `id_verified_by` từ người nhập; xoá quá hạn (`IdRetentionService`) ghi `id_purged_at`, giữ mốc xác minh | jest `hardening-26` P97 |
| 98 | Điểm sức khoẻ thiết bị trọng yếu | tài sản `is_critical`, `equipment_type` (CHECK danh mục), `service_interval_days`, `last_serviced_at`; `healthScore` = 100 − tuổi / thời gian khấu hao (≤30) − quá hạn bảo dưỡng (≤35) − hỏng 90 ngày ×10 (≤35); `GET properties/:id/equipment-health`; trang `/maintenance` | jest `hardening-26` P98; vitest `governance.test.ts` |
| 98 | Tự mở phiếu kiểm tra phòng ngừa | quét định kỳ (`EQUIPMENT_HEALTH_INTERVAL_MS` 6 giờ, khoá Redis) hoặc bấm tay; dưới `EQUIPMENT_HEALTH_THRESHOLD` (60) mở `work_orders` PREVENTIVE_INSPECTION, chỉ mục duy nhất có điều kiện nên mỗi thiết bị tối đa một phiếu đang mở; báo `maintenance.preventive` + webhook; hoàn tất phiếu bảo dưỡng / kiểm tra cập nhật ngày bảo dưỡng; quyền `HK.MAINT` | jest `hardening-26` P98 |
| 99 | Bản tin điều hành 07:30 | `GET bi/morning-briefing`: doanh thu thuần hôm qua theo dòng so chỉ tiêu ngày (`revenue_targets` tháng / số ngày), tiền thu theo hình thức, khách đến / đi / VIP / đoàn hôm nay, cờ đỏ (phòng hỏng quá ngày dự kiến, sự cố chưa đóng, hàng dưới mức đặt hàng, ngoại lệ sau NA, hoá đơn điện tử trễ); gửi email `MORNING_BRIEFING_TO` + webhook lúc `MORNING_BRIEFING_AT`, một lần mỗi ngày (nhật ký `bi.briefing_sent` + khoá Redis); quyền `BI.BRIEFING`; trang `/executive/briefing` | jest `hardening-26` P99 |
| 100 | Biến môi trường đủ trong `.env.example` | `scripts/check-env-example.mjs` quét `process.env.*` ở api, web, mcp, shared; thiếu thì CI đỏ; bổ sung 54 biến trước đây chưa ghi | CI; jest `hardening-26` P100 |
| 100 | Mục lục kiểm định 100 phase | `docs/MASTER_100_PHASE_AUDIT_INDEX.md`: 5 trụ cột (kiến trúc, tài chính thuế, vận hành nhiều cơ sở, ERP, bảo mật), PR, trạng thái, kiểm chứng; bảng ký chứng nhận | tài liệu |
| 72 | Thẻ thao tác nhanh | `docs/OPERATIONAL_QUICK_CARDS.md`: lễ tân, thu ngân, buồng phòng, kỹ thuật, xưởng giặt / nước, kế toán; có bảng ký của trưởng bộ phận | tài liệu |

### Đã có sẵn trước Phase 25–28 (không làm lại)
- MCP chỉ có công cụ đọc; tài khoản AI dùng vai trò VIEWER và không có quyền ghi.
- Nhật ký tách thao tác AI (`X-Actor-Type: AI_AGENT`, cột `actor_type`).
- Sao lưu có SHA-256, `restore.sh`, `verify-restore.sh` (Phase 11).
- Giao dịch ngân hàng không ghi trùng khi webhook gửi lại (`UNIQUE(provider, provider_txn_id)`).
- Kho có phiếu xuất dùng theo bộ phận (`ISSUE`, `usaliDept`); P&L theo USALI từng cơ sở.

### Đã có sẵn trước Phase 97–100 (không làm lại)
- Ẩn danh khách (giữ chứng từ kế toán), xuất toàn bộ dữ liệu một khách, ghi / rút đồng ý, ẩn danh hàng loạt hết hạn lưu trữ (`GUEST_RETENTION_MONTHS`); xoá số giấy tờ quá hạn (Phase 19); PMS không lưu ảnh CCCD / hộ chiếu.
- Kiểm tra PCCC / máy phát bằng QR (Phase 83), báo hỏng phòng gắn số phiếu (Phase 22), cảnh báo điện nước (Phase 54), tài sản có nhóm, phòng, bảo hành (Phase 53).
- Bảng điều hành chuỗi (OTB, TRevPAR, tiền thu, thanh khoản, ngoại lệ NA) và báo cáo gửi email hằng ngày.
- 97 "hồ sơ quét mã hoá" trong đặc tả: PMS không giữ tệp ảnh giấy tờ nên chỉ có trường chữ để xoá; không thêm kho tệp.
- 98 không có bảng thiết bị riêng: dùng tài sản cố định có sẵn, đánh dấu trọng yếu. Không đọc cảm biến (rung, nhiệt): điểm tính từ tuổi, bảo dưỡng, số lần hỏng.
- 99 không gửi Zalo trực tiếp: gửi email và webhook (gắn được Zalo OA / Slack qua webhook). Chỉ tiêu theo tháng, chưa tách theo dòng doanh thu.

### Đã có sẵn trước Phase 93–96 (không làm lại)
- Dòng hoá đơn điện tử đã gộp theo bộ phận + thuế suất, phí phục vụ tách dòng theo thuế suất, bồi thường / phiếu quà tặng / chênh lệch tỷ giá không lên hoá đơn; hoá đơn có mã không sửa, không xoá (trigger); hỏi VNPT trước khi gửi lại để không phát hành trùng.
- Quy tắc phân bổ chi phí chung công ty (tỷ lệ cố định, theo số phòng, theo doanh thu) ghi bút toán ALLOC; báo cáo lãi lỗ toàn chuỗi loại trừ giao dịch nội bộ (Phase 26), khấu hao dưới GOP (Phase 53).
- Kho giấy phép, bảo hiểm, hợp đồng bảo trì có mốc cảnh báo, gia hạn, webhook (Phase 47).
- Tờ khai 01/GTGT từ dữ liệu, hoá đơn đầu vào, đối chiếu sổ 133 / 33311; bảng kê hoá đơn bán ra; tiền cọc đang giữ (báo cáo deposits).

### Đã có sẵn trước Phase 89–92 (không làm lại)
- Hoá đơn công nợ khi chuyển City Ledger, hạn thanh toán theo đối tác, phiếu thu cấn trừ, sao kê, chặn chuyển công nợ khi đối tác có hạn mức còn hoá đơn quá hạn (Phase 22); báo cáo tuổi nợ theo đối tác (`ar-aging`); pháp nhân theo cơ sở (Phase 56); gửi email SMTP.
- Buồng phòng kiểm phòng / minibar trước khi trả phòng ghi vào folio, cờ "đã kiểm" cho lễ tân (Phase 7); bộ phận DAMAGE (TK 711); kho ảnh riêng tư (Phase 82).
- Bút toán tổng hợp kiểm toán đêm theo TT99/2025 và file MISA của từng đêm (`night-audits/:id/misa.csv`); sổ cái, sổ nhật ký chung, bảng cân đối phát sinh xuất CSV.
- Ca thu ngân, nâng hạng phòng có người chào (Phase 55), khảo sát sau lưu trú, nhật ký đổi trạng thái phòng, phiếu đồ vải (Phase 25), lô sản xuất (Phase 69).

### Đã có sẵn trước Phase 85–88 (không làm lại)
- Tài sản cố định, khấu hao, điều chuyển (Phase 53); công nợ nhà cung cấp, đối chiếu 3 chiều giữ thanh toán (Phase 49); phòng OOO / OOS có lý do và hạn (Phase 21).
- Xưởng nước: mẻ, hiệu suất, sổ vỏ bình ký quỹ (Phase 69); kho FEFO và lô hàng hạn dùng (Phase 44).
- Ca thu ngân mở / đóng, ca đã đóng không sửa (Phase 10); nhật ký sự cố khách (Phase 30); thẻ khách VIP, sở thích.
- Jest tích hợp từng bộ cho API (CI Phase 24); chưa có E2E trình duyệt trước PR này.

### Đã có sẵn trước Phase 81–84 (không làm lại)
- `/api/health` kiểm CSDL, Redis, trạng thái tắt máy (Phase 11, 79); Docker healthcheck cho api, web, mcp.
- Sao lưu hằng ngày có SHA-256, PITR (Phase 60); bản dự phòng lễ tân tự dọn sau 48 giờ.
- Font Unicode tiếng Việt (Be Vietnam Pro, Lora, subset latin + vietnamese) cho mọi trang và bản in; in ra PDF bằng trình duyệt.
- Khung in chuẩn `PrintDocument`, logo cơ sở (PR #91–#92); hoá đơn công khai đọc số tiền bằng chữ tiếng Việt.
- Giấy phép PCCC, hợp đồng bảo trì và cảnh báo hết hạn (Phase 47); nhật ký sự cố khách (Phase 30).

### Đã có sẵn trước Phase 77–80 (không làm lại)
- Báo cáo lãi lỗ chuỗi theo cơ sở có loại trừ nội bộ (Phase 27), BI điều hành (Phase 48), hợp đồng chủ sở hữu có phí quản lý (Phase 41).
- Khoá sổ tháng có kiểm Night Audit, đối soát ngân hàng; bút toán kết chuyển theo cơ sở.
- Worker đã `enableShutdownHooks`, BullMQ đóng khi tắt; healthcheck Docker; cổng migration không phá dữ liệu (Phase 24).
- Sổ tay khôi phục thảm hoạ, nhân rộng (SCALING), thẻ thao tác nhanh, kịch bản nghiệm thu, ma trận phân quyền.

### Đã có sẵn trước Phase 73–76 (không làm lại)
- Mức tồn tối thiểu tay (`reorder_level`), định mức / phòng có khách (Phase 25), PO và nhận hàng một phần.
- Hợp đồng đại lý có hạn hiệu lực, cut-off, allotment SOFT / HARD; nhả SOFT tính động theo ngày kinh doanh (đã chặn bán ngoài hạn).
- Chỉ số đồng hồ điện / nước / gas, cảnh báo tăng bất thường (Phase 54); mẻ nước đóng chai (Phase 69).
- Khoá từng tài khoản, thu hồi phiên từng máy (Phase 66, 70), chuỗi băm audit (Phase 39), cảnh báo bất thường (Phase 23), sổ tay khôi phục thảm hoạ.

### Đã có sẵn trước Phase 69–72 (không làm lại)
- Phiếu xuất kho theo bộ phận và tài khoản chi phí, khoá tồn chống xuất âm; giao nhận đồ vải với xưởng giặt (Phase 25).
- Dải IP / vùng toạ độ chấm công (Phase 29); nhật ký lần chấm công bị từ chối; `token_version` huỷ mọi phiên khi khoá / đổi mật khẩu.
- Kênh đặt phòng (`channel`), đại lý, hoa hồng ghi nhận khi trả phòng; mã khuyến mãi có nhật ký giá trước / sau.
- Kiểm tra bí mật, giấy phép thư viện, ngày dd/mm/yyyy, rò sự kiện web trong CI; sổ tay khôi phục, kịch bản nghiệm thu (UAT).

### Đã có sẵn trước Phase 65–68 (không làm lại)
- Phí huỷ / không đến theo chính sách mã giá, miễn giảm cần `FO.FEE.WAIVE`; danh sách cọc đang giữ; giá sàn và nhật ký ghi đè giá (Phase 18).
- Nghỉ việc đã khoá vĩnh viễn tài khoản gắn nhân viên và tăng `token_version` (PR 41); hợp đồng lao động có ngày kết thúc; chấm công chặn người nghỉ việc.
- Báo cáo kiểm soát huỷ / hoàn / ghi đè giá (PR 70), cảnh báo huỷ / hoàn dồn dập trong ca (Phase 22), báo cáo khách đã đi còn nợ.
- Webhook nhận vào (SePay / Casso) có HMAC và chống trùng; hàng đợi việc nặng BullMQ (Phase 52).

### Đã có sẵn trước Phase 61–64 (không làm lại)
- Webhook VietQR (SePay / Casso) khớp tự động khoản chuyển khoản với yêu cầu thanh toán, chống ghi trùng `UNIQUE(provider, provider_txn_id)`, gán tay giao dịch chưa khớp.
- Danh sách / tìm khách che điện thoại, email; quyền `FO.GUEST.PII`, `FO.GUEST.EXPORT` (Phase 73).
- Khoá đăng nhập sai nhiều lần theo tài khoản và IP (Phase 10); dải IP chấm công (Phase 29).
- Hợp đồng thuê mặt bằng có tăng giá, bảng lương, công nợ phải thu / phải trả theo hạn.

### Đã có sẵn trước Phase 57–60 (không làm lại)
- Giá sàn từng hạng phòng (`min_rate`, Phase 17) và chặn giá dưới sàn; giá theo mùa, giới hạn bán (CTA / CTD / min stay), gợi ý giá RMS (chỉ gợi ý).
- Trích hoa hồng đại lý Nợ 6417 / Có 331 theo đặt phòng; công nợ phải trả đối tác.
- Sao lưu hằng ngày có SHA-256, `restore.sh`, `verify-restore.sh` (Phase 11), sổ tay khôi phục (Phase 28).
- Nhật ký chuỗi băm không sửa được (Phase 40) làm chứng cứ thời điểm nhận phòng.

### Đã có sẵn trước Phase 53–56 (không làm lại)
- Sổ tài sản (TSCĐ, CCDC, trả trước), khấu hao đường thẳng theo tháng có khoá chống chạy trùng, huỷ lần chạy, thanh lý (`assets`, `asset_depreciations`).
- Chỉ số điện nước theo đồng hồ, tiêu thụ, thành tiền (`utility_readings`, Phase 26); lãi lỗ toàn chuỗi có GOP, loại trừ nội bộ.
- Đổi phòng giữ nguyên số đêm, khoá phòng, `UNIQUE(room_id, night)`; folio ghi theo bộ phận có khoá chống ghi trùng `source_key`.
- Thông tin công ty (company_profile), ký hiệu hoá đơn theo cơ sở; VietQR theo `VIETQR_*`.

### Đã có sẵn trước Phase 49–52 (không làm lại)
- Đề nghị mua → duyệt → đơn mua → nhận hàng theo dòng PO, chặn nhận vượt số đặt (khoá `FOR UPDATE`), huỷ phiếu nhập trả lại số đã nhận.
- MICE: chống trùng không gian bằng exclusion constraint, folio tổng mở khi chốt, BEO có số phiên bản và so thay đổi, dòng BEO ghi doanh thu theo bộ phận.
- Hồ sơ đào tạo, chứng chỉ có hạn (`training_records`); quyền chi tiết theo chức danh, kiểm soát hai người cho đảo sổ và duyệt lương.
- Khoá Redis cho Night Audit và mọi tác vụ nền; Redis có mật khẩu trong compose.

### Đã có sẵn trước Phase 45–48 (không làm lại)
- Đặt phòng đã ghi giờ đến / đi, chuyến bay, cần đón / tiễn (`eta`, `arrival_flight`, `pickup`, `dropoff`); bộ phận folio `TRANSFER`; gói giá tính một lần cho cả kỳ ở (`per_stay`).
- Spa chống trùng kỹ thuật viên và phòng trị liệu kể cả thời gian dọn bằng exclusion constraint; hoàn tất ghi folio một lần (`SPA:<id>`).
- Báo cáo hiệu quả doanh thu phòng so cùng kỳ (`revenue-pace`), lãi lỗ toàn chuỗi (`chain-pnl`), bảng điều khiển hôm nay.

### Đã có sẵn trước Phase 41–44 (không làm lại)
- Đặt phòng Nội bộ giá 0 không tính phòng bán (PR #76), quyền `FO.RES.HOUSE_USE`.
- Tin trước ngày đến / sau lưu trú, khung giờ gửi, ZNS / WhatsApp / email, đồng ý nhận tin (Phase 30).
- Khảo sát sau lưu trú, mời khách hài lòng đánh giá công khai, cảnh báo điểm thấp (Phase 30).
- Kho giá bình quân, phiếu nhập / xuất / chuyển / kiểm kê có bút toán, xuất theo bộ phận USALI, định mức vật tư mỗi phòng (Phase 25).

### Đã có sẵn trước Phase 37–40 (không làm lại)
- Giữ phòng online TENTATIVE có hạn (`ONLINE_HOLD_SECONDS` 600) và bộ dọn có khoá Redis; tìm phòng online đã bỏ hạng bị đóng bán / vi phạm giới hạn.
- Phiếu quà tặng: khoá `FOR UPDATE`, hoàn số dư khi huỷ thu, doanh thu chưa thực hiện TK 3387, hoá đơn khi dùng phiếu.
- Nhật ký có `actor_type`, cảnh báo bất thường đọc nhật ký đã commit; vai trò `VIEWER` chỉ đọc.
- Chưa có chương trình điểm thưởng khách (loyalty): không xây khi chưa có chính sách; khuyến mãi theo mã không giới hạn số lần dùng nên không có chuyện tiêu trùng.

### Đã có sẵn trước Phase 33–36 (không làm lại)
- Gói trong giá (`rate_plan_packages`) đã được Night Audit tách sang bộ phận của gói, mỗi bộ phận tính VAT / phí phục vụ riêng.
- Thu ngoại tệ (tiền mặt, thẻ, chuyển khoản) đã lưu `currency`, `foreign_amount`, `exchange_rate`, tiền VND là số nguyên.
- Phòng, mã giá, dịch vụ đặc biệt đã ngừng dùng bằng `is_active`; đổi hạng / ngừng phòng đã bị chặn khi còn đêm đặt.
- Mã viết hoa đã được kiểm ở API; `@@unique([propertyId, code])` đã có.
- Ctrl K (⌘K) tìm khách / phòng / đặt phòng cả chuỗi (PR #67); Esc đóng hộp thoại (Radix Dialog); hộp thoại Night Audit không đóng được khi đang chạy; hộp thoại sửa tài khoản, chức danh đã hỏi trước khi bỏ thay đổi.

### Đã có sẵn trước Phase 29–32 (không làm lại)
- Chấm công tự phục vụ, ca qua đêm, khoá bảng công, bảng lương có tăng ca (PR 35–40).
- Phản hồi giữa kỳ ở và khảo sát sau lưu trú có cờ cần xử lý (`stay_feedback`, `stay_surveys`).
- `.gitignore` đã chặn `.env`, `deploy/import/`, `deploy/backups/`.

## Không làm theo quy tắc dự án
- 13.1 đẩy tồn phòng lên OTA: OneCMS chỉ đọc.
- 31: chưa nối hãng khoá cụ thể; chỉ có giao diện và nhật ký.
- 43 lấy đánh giá tự động từ Google / OTA và đăng phản hồi qua API: chưa có kết nối kênh (OneCMS chỉ đọc); đánh giá nhập tay, phản hồi đăng tay rồi đánh dấu.
- 45 gửi lịch cho tài xế qua ứng dụng / tin nhắn: chưa làm (chưa có kênh); tài xế xem trên trang Đưa đón.
- 46 hoa hồng vào bảng lương tự động: chưa nối, báo cáo để kế toán nhập.
- 44 trừ kho tự động khi bán món theo định mức: không làm, bếp vẫn xuất kho theo phiếu; định mức chỉ dùng để đối chiếu hao hụt.
- 34 webhook OTA: không có kết nối OTA ghi (OneCMS chỉ đọc), nên tiền tệ gốc nhập ở form đặt phòng / sửa đặt phòng; tiền vẫn là BigInt VND, không dùng Decimal cho số tiền VND.
- 35 `ChargeCode`, `PaymentMethod`: trong hệ thống là danh mục cố định trong mã nguồn (`DEPARTMENTS`, enum), không có bảng để xoá.
- 49 `GoodsReceiptNote`, `VendorInvoice`: dùng bảng có sẵn (`stock_docs` loại RECEIPT, `purchase_invoices`); hoá đơn nhập tay không có dòng chi tiết nên chỉ so tổng tiền hàng với giá trị nhận kho theo giá PO. Hoá đơn cũ trước PR này giữ `NOT_APPLICABLE` (không chặn công nợ cũ).
- 50 `GroupMasterFolio`: là folio tổng của sự kiện có sẵn (`events.folio_id`).
- 51 `SUPER_ADMIN`: hệ thống dùng `ADMIN`; quản trị chuỗi được bỏ qua kiểm chứng chỉ (tài khoản kỹ thuật, không gắn nhân viên).
- 52 đồng bộ OTA hàng loạt: không có (OneCMS chỉ đọc). Xuất PDF / Excel theo yêu cầu vẫn chạy ngay (nhỏ); báo cáo định kỳ và bản dự phòng đi hàng đợi. Chạy nhiều bản sao API cần cân bằng tải phía trước (Caddy) — mặc định vẫn một máy chủ.

- 53 `AssetTag` / mã vạch: dùng mã tài sản có sẵn và số serial; chưa in nhãn.
- 54 đọc đồng hồ tự động (IoT, BMS): chưa có thiết bị; chỉ số vẫn nhập tay.
- 55 đẩy giá nâng hạng lên OTA / kênh: không (OneCMS chỉ đọc); gửi link cho khách qua tin nhắn chưa tự động (mẫu tin đang tắt), lễ tân chép link gửi.
- 56 tách sổ kế toán theo pháp nhân (sổ cái, báo cáo thuế, MISA riêng): không làm theo quyết định 11/12 "Chung một công ty"; chỉ có khung, mặc định mọi cơ sở thuộc công ty chính.
- 57 đẩy giá động lên OTA / kênh: không (OneCMS chỉ đọc); giá động áp trong PMS và trang đặt phòng trực tuyến. Đặt phòng không theo mã giá (giá công bố hạng phòng) không đổi theo công suất. Chưa có giá đối thủ (không có nguồn dữ liệu).
- 58 lấy phí và báo có tự động từ cổng thanh toán / ngân hàng: chưa có API cổng thẻ, kế toán nhập theo sao kê; chữ ký điện tử trên phiếu đăng ký chưa có (hồ sơ dùng nhật ký chuỗi băm); nhật ký mở cửa chưa có (chưa nối khoá cửa).
- 59 nộp tờ khai thuế điện tử: không; chỉ lập bảng kê để kế toán khai trên cổng thuế / MISA.
- 61 kéo sao kê tự động qua API ngân hàng (Open Banking): chưa có kết nối ngân hàng; nhập CSV / dán từ internet banking. Không tự ghi bút toán cho khoản treo (phí, lãi): kế toán ghi rồi khớp.
- 62 `paymentToken` của cổng thanh toán: hệ thống không nhận thẻ trực tuyến (không có cổng thẻ), chỉ lưu loại thẻ và 4 số cuối; số thẻ OTA (thẻ ảo) không lấy về vì OneCMS chỉ đọc. Hồ sơ khách vẫn hiện điện thoại, email đầy đủ cho lễ tân (cần để liên lạc); chỉ số giấy tờ bị che.
- 63 gửi cảnh báo thanh khoản qua tin nhắn: chưa (hiện trên trang dự báo và bảng điều hành).
- 64 `SUPER_ADMIN`, `PROPERTY_MANAGER`: hệ thống dùng `ADMIN`, `MANAGER`; 2 lớp mặc định tự chọn đến khi đặt `MFA_ENFORCE_ROLES`. Kế toán không bị giới hạn mạng mặc định (làm từ xa), thêm vào `ONPREM_ROLES` nếu muốn.

- 65 `SUPER_ADMIN` / `PROPERTY_MANAGER`: dùng `ADMIN` / `MANAGER`. Night Audit vẫn tự thu phí không đến như thường (không tự miễn để không có miễn phí không người chịu trách nhiệm): ngày bão, lễ tân đánh không đến miễn phí trên trang Bất khả kháng trước khi chạy. Tín dụng cọc chưa tự chuyển sang đặt phòng mới: lễ tân chuyển dòng / phiếu thu bằng chuyển folio có sẵn.
- 66 "refresh token": hệ thống không có refresh token, phiên là JWT + `token_version` nên tăng phiên bản là thu hồi mọi token. Hết đình chỉ thì mở khoá tài khoản tay (Tài khoản > Mở khoá), không tự mở.
- 68 webhook hoá đơn điện tử, xuất kế toán, khoá cửa: các tích hợp này hiện gọi ra theo yêu cầu (đồng bộ) hoặc chưa nối hãng, không phải webhook gửi đi; chỉ các webhook cảnh báo có sẵn được chuyển qua hàng đợi. Trợ lý MCP vẫn đăng nhập bằng tài khoản như cũ.

- 69 cân / cảm biến đếm tự động ở dây chuyền: chưa có thiết bị, nhập tay theo mẻ. Ký quỹ vỏ không tự ghi sổ cái (TK 3386): kế toán hạch toán theo phiếu thu / chi; bán nước cho khách sỉ vẫn lập hoá đơn như hàng bán thường.
- 70 đọc BSSID Wi-Fi và cờ vị trí giả lập: chỉ ứng dụng điện thoại gốc đọc được; trình duyệt (PWA) không đọc được nên nhân viên dùng trình duyệt chấm bằng mạng cơ sở, vị trí hoặc mã điểm chấm công. Phát hiện root / jailbreak, khoá thiết bị (device binding) cần ứng dụng gốc: chưa làm. Hệ thống không có refresh token nên "thu hồi refresh token" là thu hồi phiên (`sid`).
- 71 kéo chi phí quảng cáo tự động (Facebook / Google Ads API) và hoa hồng OTA chưa ghi nhận (đặt phòng tương lai): chưa có kết nối, chi phí nhập tay, hoa hồng chỉ tính phần đã ghi nhận. Đặt phòng từ OTA không mang UTM (OneCMS chỉ đọc).
- 72 xoá mã chết tự động: không chạy công cụ xoá hàng loạt (rủi ro); đã kiểm `console.log`, `debugger`, phụ thuộc thừa (không có) và thêm chỉ mục khoá ngoại. "Release sign-off" là bảng này cộng thẻ thao tác nhanh; nghiệm thu với người dùng theo `docs/UAT_ACCEPTANCE_SCRIPT.md`.
- 73 lập đơn mua tự động: không làm, chỉ đề xuất (mua hàng vẫn qua duyệt). Thời tiết / lịch tàu thật không có nguồn dữ liệu: dùng mùa đệm khai tay.
- 74 đẩy giá mùa / nhả allotment lên kênh OTA: OneCMS chỉ đọc, không đồng bộ.
- 75 hệ số quy đổi CO₂, nước tiết kiệm mỗi lần dùng lại khăn: không tự đặt số liệu ngoài, để trống tới khi chủ đầu tư / kỹ thuật cung cấp. Bỏ dọn phòng chưa tự bỏ việc trên bảng buồng phòng (buồng phòng xem danh sách trên trang /esg).
- 76 "ngừng mọi thay đổi webhook / khoá API": làm bằng cách chặn hẳn khoá API và hàng đợi gửi đi trong lúc khoá; không chặn quản trị (người xử lý sự cố). Không tự ngắt mạng / tắt máy chủ (việc của CNTT theo sổ tay).
- 77 lưu kịch bản mô phỏng và dự báo theo thị trường bên ngoài: không lưu (chỉ đọc theo đề bài), không có nguồn số liệu thị trường; dùng số của chuỗi.
- 78 ghi sổ cái phí thương hiệu: không tự ghi vì cùng một pháp nhân (phí nội bộ chỉ là số quản trị); cơ sở thuộc pháp nhân khác thì kế toán lập hoá đơn theo bảng kê.
- 79 `CREATE INDEX CONCURRENTLY` trong migration Prisma: không chạy được trong transaction của Prisma, nên tạo tay theo sổ tay rồi ghi migration `IF NOT EXISTS`. Hai bản sao API cùng lúc chỉ khi bật profile `scale` (một máy chủ hiện tại cập nhật tuần tự).
- 80 xoá 5 vòng phụ thuộc thư mục cũ (accounting–finance, ar–folio, folio–vouchers, reservations–revenue, mice–sales): không sửa hàng loạt trong PR này (rủi ro), test chặn vòng mới.

- 81 thay hẳn cách ghi tệp xuất: tệp tải về (Excel / CSV) đã gửi thẳng từ bộ nhớ, không ghi ra đĩa nên không có tệp xuất tạm để dọn; dọn áp cho tệp tải lên dở và tệp tạm `lcpms-*`. Không đổi cấu hình Postgres (`max_connections`) trên máy chủ.
- 82 kho ảnh chung của chuỗi (bộ nhận diện không thuộc cơ sở nào): cột `property_id` cho phép trống nhưng chưa mở giao diện; dùng mục Bộ nhận diện của từng cơ sở. Chưa có mẫu báo giá bán hàng (proposal) để chèn ảnh: khi có thì dùng `MediaService.approvedFor`. Không tạo ảnh thu nhỏ cho WebP / PDF (không có bộ giải mã JS thuần không phải LGPL); không xoá thông tin EXIF của ảnh gốc. Không có CDN.
- 83 đọc mã QR bằng ứng dụng riêng / gắn NFC: dùng camera điện thoại mở đường dẫn trên tem. Ảnh lấy giờ máy chủ lúc tải lên (không tin giờ trong EXIF). Không chặn ảnh chụp sẵn từ thư viện máy (trình duyệt không phân biệt được); bù lại ảnh phải tải lên trong 30 phút và mỗi ảnh chỉ dùng một lần.
- 84 bản in tiếng Anh cho mọi chứng từ nội bộ: chỉ chứng từ giao khách (folio tạm tính, phiếu đăng ký, phiếu thu cọc) có vi / en; phiếu nội bộ giữ tiếng Việt. Mô tả dòng folio (tên dịch vụ) in theo dữ liệu đã nhập, chưa dịch.

- 85 bảng `CapExProject` riêng ngoài sổ cái: dự án theo dõi ngân sách, mốc, hoá đơn; hạch toán 241 / 2413 và kết chuyển tài sản vẫn do kế toán làm (không tự ghi bút toán). Chặn phòng sát công trình là chặn cứng, không có nút bỏ qua (đổi phòng khác); khách không ghi VIP / yên tĩnh thì vẫn xếp được.
- 86 máy đo pH / TDS tự gửi số: chưa có thiết bị, nhập tay. "Bán sỉ" nước vẫn lập hoá đơn như hàng bán thường; cổng chặn là khi giao bình đầy qua sổ vỏ. Sổ kiểm thực không tự tạo việc cho từng ca bếp: cảnh báo sau giờ kết thúc bữa. Tủ lưu mẫu chưa nối cảm biến nhiệt.
- 87 ca buồng phòng / nhà hàng không có thao tác "mở ca" trong hệ thống nên chỉ ca thu ngân lễ tân bắt buộc xác nhận; bộ phận khác đọc sổ giao ca trên trang.
- 88 E2E chỉ chạy trên CSDL thử mới seed (luồng cuối chạy Night Audit thật); không chạy trên HUNGLD. Một trình duyệt (Chromium); điện thoại chưa có kịch bản riêng.

- 89 khoá tín dụng không chặn khách tự trả (tiền mặt, thẻ) hay đặt phòng không gắn đối tác; OTA thu hộ không có hoá đơn công nợ nên không bị khoá. "SUPER_ADMIN" của đặc tả = quản trị hệ thống toàn chuỗi (`ADMIN`). Thư nhắc chỉ qua email (chưa Zalo ZNS cho doanh nghiệp).
- 90 "thiết bị buồng phòng được phân công" = tài khoản được phân công dọn phòng đó hôm nay (`hk_assignments`) cộng màn hình buồng phòng của cơ sở; không đẩy thông báo ứng dụng điện thoại. Không bắt buộc kiểm phòng mới trả phòng được (lễ tân vẫn trả được, nhật ký ghi phòng chưa kiểm như trước).
- 91 không tự đổi số tài khoản trong sổ PMS (sổ PMS giữ TT99 cấp 1-2); ánh xạ chỉ áp khi xuất. Tên cột theo mẫu nhập phổ biến của MISA SME / FAST; kế toán chọn dòng tiêu đề khi nhập nếu mẫu bên đó khác.
- 92 không tự tính tiền thưởng vào bảng lương: chỉ chốt điểm. Doanh thu nâng hạng tính theo người tạo lời chào (`upgrade_offers.created_by`), chưa tính bán thêm dịch vụ khác. KPI nhà hàng, spa chưa có trong đặc tả đợt này.
- 93 không có bộ phận "chi hộ" (PASS_THROUGH_DISBURSEMENT): nhóm đã có trong danh mục nhưng chưa bộ phận folio nào dùng, vì chưa chốt tài khoản hạch toán (xem mục quyết định). Thuế TTĐB đồ uống có cồn nộp ở khâu sản xuất / nhập khẩu nên khách sạn chỉ tách dòng, không tính thêm. XML lưu là bản PMS gửi đi; bản đã ký số của cơ quan thuế xem trên cổng VNPT.
- 94 không thêm bảng quy tắc mới: ánh xạ ba tên của spec vào ba cách phân bổ có sẵn. Phân bổ TK 627 vẫn không vào báo cáo lãi lỗ toàn chuỗi (như trước).
- 95 tài sản số vẫn gắn một cơ sở (thường chọn cơ sở chính) để dùng chung phân quyền `SYS.COMPLIANCE`; không lưu thông tin đăng nhập của nhà đăng ký tên miền hay mã PIN token.
- 96 hoá đơn ghi trước PR này giữ "Dưới ngưỡng" (không biết đã trả thế nào). Khoản trả không chỉ rõ hoá đơn thì hoá đơn vẫn "Chờ thanh toán" đến khi kế toán ghi số chứng từ. Chi phí không được trừ khi quyết toán TNDN chỉ liệt kê trong gói đối chiếu, không tự lập bút toán thuế.

## Lệnh kiểm chứng của PR này
- `prisma validate`, `tsc --noEmit` (api, web, mcp), `next build`, vitest `@lc/shared` và `apps/mcp`, `check-migrations.mjs`.
- Jest từng bộ (chạy cả bộ một lần có lỗi chéo dữ liệu có từ trước, xem PR #79).
- E2E: `cd e2e && npx playwright test` trên API + web bản build (xem `e2e/README.md`).

## Cần chủ đầu tư quyết
- Thời hạn lưu số giấy tờ (`ID_RETENTION_DAYS`). Chưa đặt thì không tự xoá; mặc định khi bấm tay là 730 ngày.
- Giá sàn từng hạng phòng (mặc định chưa đặt).
- Ngưỡng cảnh báo (`ALERT_VOID_REFUND_MAX` mặc định 5 lần / ca, `ALERT_LOGIN_FAIL_MAX` 5 lần / 15 phút, giờ yên lặng `ALERT_QUIET_HOURS` 22-6) và kênh nhận cảnh báo (`ALERT_WEBHOOK_URL`).
- Nơi đặt thư mục bản dự phòng lễ tân (`CONTINGENCY_DIR`) và có in sẵn ở quầy mỗi ca đêm hay không.
- Định mức vật tư mỗi phòng có khách (`par_per_occ_room`) cho từng mặt hàng.
- Dải IP / toạ độ chấm công của từng cơ sở, và có bật kiểm tra hay không.
- Liên kết Google / Tripadvisor / OTA để mời khách hài lòng đánh giá; kênh nhận cảnh báo khảo sát điểm thấp (`GUEST_ALERT_WEBHOOK_URL`).
- Hãng khoá cửa (khi chọn), giờ trả phòng chuẩn và thời gian ân hạn thẻ.
- Trần khép chênh lệch tỷ giá mỗi folio (`FX_ADJUST_MAX_VND`, mặc định 200.000 ₫) và ai được khép (mặc định lễ tân, kế toán, quản lý).
- Danh sách mã khuyến mãi thật (mã, mức giảm, cộng dồn hay không, thứ tự áp).
- Thời gian chờ chuyển khoản đặt online (`BOOKING_PAYMENT_TTL_MINUTES`, mặc định 20 phút).
- Phiếu quà tặng hết hạn còn số dư: ghi thu nhập (TK 711 hay 5113) hay gia hạn. Hệ thống chỉ báo cáo, không tự ghi; kế toán trưởng quyết.
- Ai giữ mốc đầu chuỗi nhật ký (ghi vào biên bản mỗi tháng / mỗi lần kiểm toán).
- Ngưỡng cảnh báo điện nước (`UTILITY_SPIKE_PCT`, mặc định 20%) và ai nhận cảnh báo (`UTILITY_WEBHOOK_URL`).
- Mời nâng hạng: mức giảm so với chênh lệch giá (`UPSELL_DISCOUNT_PCT`, mặc định 50%), số phòng giữ lại (`UPSELL_BUFFER_ROOMS`, 2), có tự tạo lời mời hằng ngày không (`UPSELL_INTERVAL_MS`).
- Phase 56: giữ một công ty hay khai báo pháp nhân riêng cho cơ sở nào (đang hỏi trên thẻ quyết định).
- Có hợp đồng chủ sở hữu thật không (căn hộ, phòng gửi khai thác): phí quản lý, quỹ FF&E, số đêm tự ở, ngày cấm.
- Bật mẫu tin xác nhận đặt phòng / nhắc cọc (đang tắt) và số ngày nhắc cọc trước ngày đến (`DEPOSIT_REMINDER_DAYS`, mặc định 7).
- Danh sách xe, giá đưa đón chuẩn từng tuyến, ai được miễn phí chuyến.
- Tỷ lệ hoa hồng từng kỹ thuật viên spa (mặc định 0%).
- Danh sách giấy phép, bảo hiểm, hợp đồng bảo trì thật của từng cơ sở và kênh nhận cảnh báo (`COMPLIANCE_WEBHOOK_URL`).
- Ngưỡng đối chiếu 3 chiều (`PO_MATCH_PRICE_TOL_BP` mặc định 2%, `PO_MATCH_QTY_TOL_BP` 0, `PO_MATCH_AMOUNT_TOL_VND` 10.000 ₫) và ai được duyệt chênh lệch (mặc định quản lý).
- Thời gian dựng / dọn mặc định từng không gian sự kiện (mặc định 0 phút) và mẫu mốc cọc chuẩn (ví dụ 30% khi ký, 50% trước 14 ngày).
- Bật bắt buộc chứng chỉ SOP khi nào (`SOP_CERT_ENFORCE`, mặc định tắt) — nên cấp đủ cho người đang làm trước; thời hạn chứng chỉ (ví dụ 12 tháng).
- Có cần chạy nhiều bản sao API (khi số cơ sở / người dùng tăng) không: hiện một máy chủ HUNGLD là đủ, giữ mặc định.
- Mặt hàng nào theo dõi hạn dùng, số ngày báo trước hết hạn (`STOCK_EXPIRY_ALERT_DAYS`, mặc định 15), định mức các món bán chạy.
- Quy tắc giá theo công suất thật (ngưỡng, mức tăng / giảm) cho từng cơ sở; giá sàn trước khi cho phép giảm.
- Phí cà thẻ thật theo hợp đồng ngân hàng từng loại thẻ (`CARD_MDR_BP_VISA`, `_MASTERCARD`, `_JCB`, `_AMEX`, `_UNIONPAY`, `_NAPAS`) và trần chặn (`MDR_MAX_BP`, 5%).
- OTA nào là nhà thầu nước ngoài (Agoda, Booking, Expedia, Trip… theo hợp đồng), tỷ lệ VAT / TNDN và có gộp thuế (gross-up) hay không.
- Có bật lưu WAL để khôi phục theo thời điểm không (`PG_ARCHIVE_MODE`), thư mục lưu (`WAL_ARCHIVE_DIR`, nên ở ổ khác), số bản gốc giữ (`PITR_KEEP_BASE`).
- Mức tiền tối thiểu phải giữ của từng cơ sở và công ty (`COMPANY_MIN_CASH_RESERVE`); ngày trả lương (`PAYROLL_PAY_DAY`, mặc định 5) và nộp thuế (`TAX_PAY_DAY`, 20).
- Bắt buộc 2 lớp cho vai trò nào và từ khi nào (`MFA_ENFORCE_ROLES`, đề xuất ADMIN,MANAGER,ACCOUNTANT sau khi mọi người đã bật); đặt `TOTP_ENC_KEY` riêng.
- Dải mạng nội bộ (IP / CIDR) của từng cơ sở để giới hạn thu chi; ai được miễn; có giới hạn thêm kế toán không (`ONPREM_ROLES`).
- Phase 65: ai được khai báo sự kiện bất khả kháng (mặc định quản lý cơ sở), trần giá hỗ trợ mặc định, số ngày giữ cọc (mặc định 365); có cho Night Audit tự miễn phí không đến trong sự kiện không (hiện: không).
- Phase 66: định biên được duyệt từng bộ phận từng cơ sở; ai nhận cảnh báo nhân sự (`HR_ALERT_WEBHOOK_URL`); số ngày báo trước hợp đồng (30) và hạn đăng ký BHXH (30).
- Phase 67: ngưỡng chia nhỏ giảm trừ / hoàn (`SPLIT_ACTION_THRESHOLD_VND`, mặc định 1.000.000 ₫); ai nhận bản tóm tắt mỗi đêm (`AUDIT_DIGEST_WEBHOOK_URL`).
- Phase 68: đặt `WEBHOOK_SIGNING_SECRET` và gửi cho bên nhận; số lần thử trước khi vào hàng chết (`WEBHOOK_MAX_ATTEMPTS`, 8); đối tác nào cần khoá API và tài khoản dịch vụ cho từng đối tác.
- Phase 69: mục tiêu hiệu suất từng xưởng (mặc định nước 98%, giặt 97%), ai nhận cảnh báo (`PRODUCTION_ALERT_WEBHOOK_URL`); mức ký quỹ mỗi vỏ 20L; TK hạch toán ký quỹ (đề xuất 3386).
- Phase 70: cơ sở nào bắt buộc mã điểm chấm công; BSSID Wi-Fi từng cơ sở (khi có ứng dụng điện thoại); sai số định vị tối đa (đề xuất 100 m); đặt `CLOCK_CHECKPOINT_SECRET` riêng.
- Phase 71: danh sách chiến dịch thật và người nhập chi phí quảng cáo hằng ngày / tuần.
- Phase 72: trưởng bộ phận ký thẻ thao tác nhanh trước khi dán tại quầy.
- Phase 73: số ngày hàng đi đường ra đảo theo nhóm hàng (mặc định 3), ngày an toàn (2), chu kỳ đặt hàng (7); mùa biển động và mức cộng thêm.
- Phase 74: bảng giá mùa của từng hợp đồng đại lý (nhập trên trang Kinh doanh).
- Phase 75: hệ số quy đổi ESG (chai nhựa / bình, nước và điện tiết kiệm mỗi lần dùng lại khăn / bỏ dọn phòng, hệ số CO₂ lưới điện).
- Phase 77: chi phí đầu tư, giá, công suất mục tiêu của từng dự án mở mới (nhập khi mô phỏng).
- Phase 78: mức phí thương hiệu / tiếp thị / công nghệ / quản lý từng cơ sở và tháng bắt đầu áp dụng.
- Phase 79: giờ cập nhật máy (ngoài giờ cao điểm lễ tân) và thời gian chờ `SHUTDOWN_DRAIN_MS`.
- Phase 76: ai được bật khoá khẩn cấp ngoài quản trị (hiện chỉ ADMIN); số điện thoại đường dây nóng sự cố trong sổ tay; đơn vị ứng cứu bên ngoài.
- Phase 81: số kết nối mỗi tiến trình (`DB_POOL_SIZE`, mặc định 20) và ngưỡng ổ đĩa báo lỗi (`HEALTH_DISK_MAX_PCT`, 90%); có chép thư mục `backups` (đã gồm kho ảnh) ra ổ ngoài / đám mây không.
- Phase 82: ai được duyệt ảnh (mặc định quản lý cơ sở), cỡ ảnh tối đa (`MEDIA_MAX_BYTES`, 10 MB).
- Phase 83: danh sách điểm kiểm tra thật từng cơ sở và tần suất; ngưỡng pH / clo theo quy chuẩn bể bơi đang áp dụng (mặc định 7,2–7,8 và 1–3 ppm), nhiên liệu máy phát tối thiểu (50%); kênh nhận cảnh báo (`INSPECTION_WEBHOOK_URL`).
- Phase 84: nội dung điều khoản trên phiếu đăng ký (giờ nhận / trả phòng 14:00 / 12:00, hút thuốc, đồ quý giá) có đúng nội quy từng cơ sở không.
- Ngưỡng kiểm nước (`WATER_QC_PH_MIN/MAX`, `WATER_QC_TDS_MAX`) theo hồ sơ công bố sản phẩm nước đóng bình.
- Giờ kết thúc từng bữa để kiểm đủ sổ kiểm thực (`FOOD_MEAL_END_*`), thời gian lưu mẫu (`FOOD_SAMPLE_RETAIN_HOURS`, tối thiểu 24) và kênh nhận cảnh báo bếp (`FOOD_SAFETY_WEBHOOK_URL`).
- Dự án cải tạo thật đầu tiên (mã, ngân sách, nhà thầu, các mốc) và danh sách phòng thi công / phòng sát công trình.
- Ngưỡng khoá tín dụng (`AR_CREDIT_HOLD_DAYS`, mặc định 30 ngày) và email nhận sao kê của từng đối tác (thiếu email thì không gửi được nhắc nợ).
- Số tài khoản chi tiết bên MISA / FAST cho doanh thu phòng, ăn uống, spa, giặt là, nước đóng chai (bảng ánh xạ để trống đến khi kế toán trưởng điền).
- Mục tiêu KPI (`KPI_*`: doanh thu nâng hạng / tháng, % ca khớp tiền, điểm khảo sát, số phòng dọn / tháng, phút dọn phòng vừa trả, % kiểm đạt, % đúng hạn xưởng) và mức thưởng theo điểm.
- Ngưỡng hoá đơn mua trả không dùng tiền mặt (`TAX_NONCASH_THRESHOLD_VND`, mặc định 5.000.000 ₫ gồm thuế) và có cho trả tiền mặt kèm xác nhận hay chặn hẳn.
- Có dùng bộ phận "chi hộ" (vé tham quan, vé máy bay mua hộ khách) không, và hạch toán TK 138 / 338 hay doanh thu.
- Số phút chờ trước khi báo hoá đơn chưa có mã (`EINVOICE_ALERT_AFTER_MIN`, mặc định 60) và kênh nhận (`EINVOICE_ALERT_WEBHOOK_URL`).
- Hạn xử lý yêu cầu dữ liệu cá nhân (`PRIVACY_REQUEST_SLA_HOURS`, mặc định 72 giờ) và ai được xử lý (mặc định quản lý).
- Danh sách thiết bị trọng yếu từng cơ sở, chu kỳ bảo dưỡng từng loại, ngưỡng điểm (`EQUIPMENT_HEALTH_THRESHOLD`, 60) và kênh báo (`MAINTENANCE_WEBHOOK_URL`).
- Người nhận bản tin sáng (`MORNING_BRIEFING_TO`), giờ gửi (`MORNING_BRIEFING_AT`, 07:30) và chỉ tiêu doanh thu tháng từng cơ sở.
