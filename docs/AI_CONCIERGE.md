# Bộ AI, phần 4: lễ tân AI trên hộp thư khách

Ngày 13/12/2026. Mã: `apps/api/src/ai/concierge.ts` (dịch vụ, công cụ, API đổi chế độ), `packages/shared/src/ai.ts` (lời dặn hệ thống, câu giới thiệu, câu chuyển nhân viên, `wantsHuman`, `effectiveAiMode`), hộp thư `apps/api/src/omnichannel/guest-inbox.ts` (bên nghe tin mới, nhân viên gửi tin thì AI dừng), web `apps/web/app/guest-inbox/*`, khung chat `apps/web/app/book/web-chat.tsx`. Migration `20270302010000_ai_concierge_mode`.

Dùng chung cổng AI của phần 1 (`docs/AI_GATEWAY_OCR.md`): khoá trong `deploy/.env`, công tắc theo cơ sở, giới hạn token mỗi ngày, nhật ký `ai_usage_logs` (tính năng `CONCIERGE`, người gọi `guest:<mã cuộc trò chuyện>`). Bậc mô hình `fast` (Anthropic mặc định `claude-haiku-5-5`), effort `medium`, tối đa 4 vòng công cụ mỗi lần trả lời.

## Khi nào AI trả lời

Tất cả điều kiện sau:

1. Cơ sở bật AI và bật "Lễ tân AI" ở Quản trị > Trí tuệ nhân tạo (mặc định tắt), khoá AI đã cấu hình.
2. Cuộc trò chuyện đã phân cơ sở (chat web luôn có; Zalo OA, WhatsApp dùng chung chuỗi thì nhân viên phân cơ sở trước), cơ sở đang mở bán, khách chưa nhắn ngừng nhận tin, cuộc chưa đóng.
3. Chế độ của cuộc là AI (`effectiveAiMode`): chưa ai đổi (`ai_mode_by` trống) thì theo công tắc cơ sở; đã đổi thì theo `ai_mode`.
4. Tin cuối (IN / OUT) là của khách.

Tin khách vào (`GuestInboxService.ingest`) gọi bên nghe; AI trả lời ở nền, webhook không phải chờ. Một cuộc chỉ một lượt trả lời một lúc (khoá Redis, rơi về bảng `job_leases` khi Redis hỏng). Khách nhắn thêm trong lúc AI đang nghĩ thì bỏ câu trả lời đó, trả lời lại với đủ tin.

## Chuyển chế độ

| Việc | Kết quả |
|---|---|
| Nhân viên gửi tin tay (`reply`, cũng như giữ phòng tay) | `ai_mode = HUMAN`, `ai_mode_by = <tên đăng nhập>`: AI dừng |
| Nút "Để AI trả lời" / "Để nhân viên trả lời" (`POST guest-conversations/:id/ai-mode`, quyền `FO.INBOX`, có nhật ký `ai.concierge_mode`) | Theo nút. Bật AI khi cơ sở tắt lễ tân AI: 409 `AI_CONCIERGE_OFF`. Bật AI khi khách còn tin chưa trả lời: AI trả lời luôn |
| AI chuyển nhân viên | `ai_mode_by = ai-handoff`, ghi `ai_handoff_at`, `ai_handoff_reason`, cuộc về "Chờ trả lời" có tin mới, ghi chú nội bộ lý do, sự kiện realtime `guest-inbox.handoff`, nhật ký `ai.concierge_handoff` |
| Đánh dấu xong | `ai_mode_by` xoá: lần sau khách nhắn, theo lại công tắc cơ sở |
| Tắt lễ tân AI ở cơ sở | Mọi cuộc thôi AI ngay, kể cả cuộc đã bật AI tay |

## Công cụ của AI

| Công cụ | Việc | Giới hạn |
|---|---|---|
| `check_availability` | Hạng phòng còn trống và giá công bố (`BookingService.availability`, cùng nguồn trang đặt phòng), chỉ cơ sở của cuộc trò chuyện. Không trả ảnh; số phòng còn từ 5 trở lên ghi "5+" | Ngày đến từ ngày kinh doanh, đặt trước tối đa 400 ngày, tối đa 30 đêm |
| `hold_room` | Giữ phòng 15 phút chờ cọc (`SoftHoldService.create`), hệ thống tự gửi khách tin giữ phòng kèm liên kết VietQR | Tài khoản `ai:concierge` chỉ có `FO.INBOX`, `FO.SOFTHOLD`, `FO.RES.NEW` tại cơ sở đó (không vượt giới hạn bán, không phòng nội bộ). Mỗi cuộc một phòng giữ; tổng số phòng AI giữ cùng lúc `CONCIERGE_MAX_ACTIVE_HOLDS` (mặc định 20). Gửi tin mã cọc lỗi: chuyển nhân viên |
| `handoff_to_agent` | Chuyển nhân viên, lý do cho nhân viên đọc (đã che số điện thoại) | |

Lỗi công cụ (ngày sai, hết phòng, giới hạn bán, đã có phòng giữ) trả về cho AI đọc; lời dặn hệ thống bảo AI chuyển nhân viên khi công cụ báo lỗi.

## Chuyển nhân viên không qua AI

Hệ thống tự chuyển và gửi khách câu cố định ("Em đã chuyển cho nhân viên lễ tân…") khi:

- Khách xin gặp người (`wantsHuman`: "gặp nhân viên", "người thật", "nhân viên", "talk to a human", "staff"…): không gọi AI.
- AI đã gửi `CONCIERGE_MAX_REPLIES_PER_HOUR` (mặc định 20) tin trong một giờ ở cuộc này.
- Gọi AI lỗi (khoá sai, hết thời gian chờ, nhà cung cấp từ chối) hoặc cơ sở hết giới hạn token trong ngày.
- AI không đưa ra câu trả lời.

## Dữ liệu gửi nhà cung cấp AI

- 20 tin gần nhất của cuộc (tin khách che số điện thoại, email, số giấy tờ, số thẻ bằng `scrubPii`; tin khách sạn giữ nguyên).
- Lời dặn hệ thống: tên, địa chỉ cơ sở, hotline, ngày hôm nay, ngày kinh doanh, và chỉ một dòng "đã có / chưa có tên khách". Không gửi tên, số điện thoại, email của khách: khi giữ phòng, hệ thống tự lấy tên từ hồ sơ đã gắn hoặc tên khách nhập lúc mở chat.
- AI không đọc hồ sơ khách, đặt phòng cũ, folio hay tin nội bộ.
- Khung chat trên trang đặt phòng báo khách trong câu đồng ý: tin có thể do trợ lý ảo trả lời trước, nội dung (đã che) gửi cho nhà cung cấp AI. Tin AI đầu tiên của mỗi cuộc tự giới thiệu là trợ lý ảo và chỉ cách gặp nhân viên.

## Biến môi trường

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `CONCIERGE_MAX_REPLIES_PER_HOUR` | 20 | Số tin AI tối đa mỗi cuộc trong 1 giờ, quá thì chuyển nhân viên |
| `CONCIERGE_MAX_ACTIVE_HOLDS` | 20 | Số phòng AI giữ chờ cọc cùng lúc (toàn chuỗi) |

Giữ phòng cần `VIETQR_ACCOUNT_NO`, `VIETQR_ACCOUNT_NAME` như giữ phòng tay (`docs/SOFT_HOLD_DEPOSIT.md`); chưa cấu hình thì `hold_room` báo lỗi và AI chuyển nhân viên.

## Kiểm thử

- `apps/api/test/ai-concierge.spec.ts` (nhà cung cấp giả lập, Le Boutique): tắt thì không trả lời; tra phòng, câu giới thiệu, che số điện thoại, không gửi tên khách; giữ phòng kèm tin VietQR; giữ lần hai bị chặn; ngày sai; khách xin gặp người; bật lại AI; nhân viên trả lời tay thì AI dừng; đánh dấu xong; AI tự chuyển; nhà cung cấp lỗi; hết giới hạn token; tắt ở cơ sở; phân quyền.
- `packages/shared/src/ai-concierge.test.ts`: `effectiveAiMode`, `wantsHuman`, câu giới thiệu, lời dặn hệ thống.
