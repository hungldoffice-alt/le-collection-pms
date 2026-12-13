# Lịch nghĩa vụ thuế, BHXH, báo cáo và giấy phép bắt buộc (Phase 129)

## Phạm vi

- Lịch theo **pháp nhân**: công ty mặc định (`COMPANY`, lấy tên và MST ở `company_profile`) hoặc từng tổ chức (`organizations`) nếu cơ sở đã gắn tổ chức riêng (Phase 56).
- Hồ sơ kê khai (`statutory_profiles`): kỳ khai GTGT và TNCN khấu trừ (tháng / quý), có thuế nhà thầu nước ngoài không, có đóng BHXH không, tháng kết thúc năm tài chính (3, 6, 9, 12). Chưa lưu thì dùng mặc định: GTGT và TNCN theo tháng, không có thuế nhà thầu, có BHXH, năm tài chính kết thúc tháng 12.

## Hạn mặc định

| Nghĩa vụ | Kỳ | Hạn |
|---|---|---|
| Tờ khai thuế GTGT, TNCN khấu trừ, nhà thầu nước ngoài | tháng | ngày 20 tháng sau |
| Tờ khai thuế GTGT, TNCN | quý | ngày cuối tháng đầu quý sau |
| Tạm nộp thuế TNDN | quý | ngày 30 tháng đầu quý sau |
| Quyết toán TNDN | năm tài chính | ngày cuối tháng thứ 3 sau khi kết thúc năm |
| Quyết toán TNCN của tổ chức trả thu nhập | năm dương lịch | ngày cuối tháng 3 năm sau |
| Báo cáo tài chính năm | năm tài chính | 90 ngày sau ngày kết thúc năm |
| BHXH, BHYT, BHTN | tháng | ngày cuối tháng sau |

- Hạn rơi vào thứ Bảy, Chủ nhật hoặc ngày lễ thì lùi sang ngày làm việc kế tiếp (Thông tư 80/2021 điều 86, Bộ luật Dân sự điều 148). Lễ dương lịch cố định có sẵn (01/01, 30/04, 01/05, 02/09); Tết âm lịch, Giỗ Tổ, ngày nghỉ bù và ngày nghỉ thêm dịp Quốc khánh khai ở `STATUTORY_HOLIDAYS` (yyyy-mm-dd, cách nhau dấu phẩy).
- Lệ phí môn bài đã bãi bỏ từ 01/01/2026 (Nghị quyết 198/2025/QH15) nên không có trong lịch.
- Luật Quản lý thuế mới có thể đổi hạn: kế toán đổi hạn từng kỳ ở màn hình (bắt buộc lý do ≥ 10 ký tự, trừ khi đổi về đúng hạn luật). Máy giữ cả `legal_due_date` và `due_date`, đổi hạn thì xoá các mốc nhắc cũ để nhắc lại theo hạn mới.

## Sinh kỳ và nhắc hạn

- Tác vụ nền mỗi `STATUTORY_CHECK_INTERVAL_MS` (mặc định 6 giờ): sinh mọi kỳ có hạn trong `STATUTORY_HORIZON_DAYS` ngày tới (mặc định 100; không trùng kỳ nhờ khoá `entity_key + kind + period`), rồi nhắc các kỳ đang mở trước **30, 15, 3 ngày và đúng ngày hạn** (`statutory_alerts`, mỗi mốc một lần).
- Nhắc qua realtime `statutory.due` cho kế toán, quản lý và webhook `COMPLIANCE_WEBHOOK_URL` (không đặt thì `ALERT_WEBHOOK_URL`).
- Lưu hồ sơ kê khai thì máy sinh ngay các kỳ mới; kỳ đã sinh không đổi theo hồ sơ.

## Đóng kỳ

- **Đã nộp**: bắt buộc số biên nhận / mã giao dịch nộp (≥ 4 ký tự có chữ hoặc số), thiếu thì 400 `RECEIPT_REQUIRED`. Bản scan (tuỳ chọn) là tệp kho tài liệu loại "Biên bản, chứng từ" (CERTIFICATE, không công khai) của pháp nhân đó.
- **Không phát sinh**: ghi lý do ≥ 10 ký tự.
- Trigger `statutory_obligations_guard`: không xoá kỳ; kỳ đã đóng không sửa được (409 `STATUTORY_CLOSED`). CHECK `statutory_obligations_receipt_chk` bắt buộc biên nhận khi COMPLETED.

## Giấy phép bắt buộc theo cơ sở

- An ninh trật tự, PCCC, an toàn thực phẩm và **công bố hợp quy nước đóng chai** (loại mới `BOTTLED_WATER_CONFORMITY`) vẫn nằm ở Giấy phép (Phase 47) nhưng hiện chung trên lịch.
- Mốc nhắc của các loại này là **60, 30, 15, 7, 3 ngày và hết hạn** (thêm 15 và 3 vào mốc cũ).
- Gia hạn giấy phép bắt buộc phải ghi số văn bản mới (400 `PERMIT_REF_REQUIRED`).
- Cơ sở chưa khai giấy phép ANTT hoặc PCCC hiện cảnh báo trên lịch.

## Quyền, màn hình, API

- Quyền `TAX.CALENDAR` (kế toán, quản lý; ghi nhật ký).
- Màn **Kế toán, kho → Lịch nộp thuế, BHXH, báo cáo** (`/accounting/statutory-calendar`).
- API: `GET statutory/calendar?from&to`, `GET statutory/profiles`, `PUT statutory/profiles/:entityKey`, `POST statutory/run`, `POST statutory-obligations/:id/complete {receiptRef, mediaId?, note?}`, `POST statutory-obligations/:id/not-applicable {reason}`, `POST statutory-obligations/:id/due-date {dueDate, reason}`, `POST statutory-alerts/:id/ack`.
