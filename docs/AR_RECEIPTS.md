# Phiếu thu công nợ: một đường thu, huỷ phiếu thu, khoản thu ghi theo cách cũ

Chủ dự án chọn phương án "Sửa cả hai, giữ nguyên CSDL" ngày 26/12/2026. Tài liệu này mô tả phần thu tiền đối tác.
Không có cột hay bảng mới.

## Vì sao đổi

Trước đây có hai chỗ ghi tiền đối tác trả:

| Chỗ ghi | Sổ cái | Hoá đơn công nợ |
|---|---|---|
| Kế toán, thẻ Công nợ, nút "Thu tiền đối tác" (`POST accounting/settlements`, `partnerType: AGENT`) | Nợ 111/112, Có 131 | **không đổi**: hoá đơn vẫn mở |
| Công nợ phải thu, thẻ Thu tiền, cấn trừ (`POST ar/receipts`) | Nợ 111/112, Có 131 | cấn vào hoá đơn |

Hạn mức, khoá tín dụng, nhắc nợ tự động, sao kê, dự báo tiền và hoa hồng đều đọc hoá đơn công nợ. Thu ở chỗ thứ nhất làm
sổ cái về 0 trong khi đối tác vẫn bị tính là còn nợ. Ngoài ra chứng từ của phiếu thu đảo được ở màn Kế toán: sổ cái ghi nợ
lại nhưng hoá đơn vẫn ghi đã thu.

## Cách làm hiện nay

- **Một đường thu.** `POST accounting/settlements` với `partnerType: AGENT` trả `409 AR_RECEIPT_ONLY`. Khung ở Kế toán chỉ còn
  Trả nhà cung cấp và có đường dẫn sang Công nợ phải thu. Thu tiền đối tác cần quyền `AR.PAYMENT` (trước đây đường Kế toán
  chỉ cần `AP.PAYMENT`).
- **Huỷ phiếu thu.** `POST ar/receipts/:id/cancel {postingDate, reason}`: gỡ mọi dòng cấn trừ còn hiệu lực (hoá đơn mở lại,
  chênh lệch tỷ giá ghi ngược cùng ngày hạch toán với chứng từ đảo), rồi lập chứng từ đảo. Giữ hai chốt của việc đảo chứng từ
  sổ cái: cần quyền `GL.REVERSE` ngoài `AR.PAYMENT`, và người lập phiếu không tự huỷ (kiểm soát hai người). Ngày huỷ không
  trước ngày thu.
- **Trạng thái "đã huỷ" đọc từ sổ cái.** Phiếu thu đã huỷ = chứng từ của phiếu có bút toán đảo (`gl_entries.reversal_of_id`).
  Không có cột trạng thái riêng nên phiếu thu và sổ cái không lệch nhau được. Tiền của phiếu đã huỷ không tính vào
  "tiền thu chưa cấn trừ", dư nợ tín dụng tổng, đánh giá lại tỷ giá; sao kê thêm một dòng "Huỷ phiếu thu" ở ngày đảo.
- **Màn Kế toán không đảo chứng từ phiếu thu.** `POST accounting/entries/:id/reverse` trả `409` với chứng từ nguồn
  `AR_RECEIPT`, chứng từ đã gắn phiếu thu, và chứng từ chênh lệch tỷ giá `AR_FX`.

## Dữ liệu đã ghi theo cách cũ

Phần mềm không tự sửa số liệu nào. Kế toán xử lý từng khoản ở Công nợ phải thu, thẻ Thu tiền, cấn trừ:

- **Khoản thu ghi ở Kế toán chưa gắn phiếu thu** (`GET ar/unlinked-receipts`): chứng từ nguồn `SETTLEMENT`, loại PT / BC,
  có Có 131 của đúng một đối tác, chưa đảo, chưa gắn phiếu thu. Bấm **Nhận thành phiếu thu**
  (`POST ar/unlinked-receipts/adopt {glEntryId, autoApply?}`): tạo phiếu thu gắn với chính chứng từ đó (cùng số, ngày, số tiền),
  không ghi thêm bút toán. Nhận xong thì chứng từ chỉ huỷ được bằng Huỷ phiếu thu.
- **Phiếu thu có chứng từ đã bị đảo ở Kế toán**: phiếu hiện Đã huỷ kèm cảnh báo còn cấn hoá đơn. Bấm **Gỡ cấn trừ, mở lại
  hoá đơn** (cùng API huỷ): chỉ gỡ cấn trừ, không đảo lần hai, nên quyền `AR.PAYMENT` là đủ.

## Giới hạn

- Công nợ đầu kỳ nhập bằng chứng từ tay không có hoá đơn công nợ. Tiền thu cho phần nợ này nằm ở "Chưa cấn trừ" của phiếu thu.
- Chứng từ tay ghi Có 131 đối tác (nguồn khác `SETTLEMENT`) không nằm trong danh sách khoản thu cũ.
- Nhận một khoản thu cũ không hoàn tác được; huỷ phiếu thu sẽ đảo luôn chứng từ gốc.

## Kiểm thử

`apps/api/test/ar-receipt-cancel.spec.ts` (5 bài), `apps/api/test/payables.spec.ts` (bài 3), `e2e/tests/ar-receipt-cancel.spec.ts`.
