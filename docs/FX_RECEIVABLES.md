# Công nợ ngoại tệ và chênh lệch tỷ giá (Phase 141)

Trang **Công nợ phải thu** (`/ar`): cột Tiền tệ ở tab Đối tác, nút "Đổi sang ngoại tệ" ở tab Hoá đơn, phiếu thu ngoại tệ ở tab Thu tiền, tab mới **Tỷ giá, đánh giá lại**. Quyền `AR.FX` (kế toán, quản lý) cho đổi đồng tiền hoá đơn và đánh giá lại; thu tiền vẫn là `AR.PAYMENT`.

## Ba tỷ giá được giữ

| Tỷ giá | Ở đâu | Dùng để |
|---|---|---|
| `bookedFxRate` | hoá đơn công nợ (lấy từ tỷ giá đặt phòng nguồn nếu cùng đồng tiền) | đối chiếu với lúc bán |
| `invoicedFxRate` | hoá đơn công nợ | tỷ giá ghi sổ: số VND đã ghi Nợ 131 = số ngoại tệ × tỷ giá này |
| `settledFxRate` | phiếu thu | tỷ giá ngân hàng lúc thu; bỏ trống = tỷ giá kế toán nhập cho ngày thu (bảng tỷ giá ở Giá, tỷ giá) |

Đồng tiền: USD, EUR, KRW, CNY, JPY, AUD (KRW, JPY không có số lẻ; còn lại 2 số lẻ; tỷ giá tối đa 4 số lẻ). Tỷ giá ngày lấy bản ghi ngày đó hoặc gần nhất trong 7 ngày trước; không có thì báo `FX_RATE_MISSING`.

## Lập hoá đơn ngoại tệ

- Đối tác có **"Lập hoá đơn công nợ bằng"** khác VND: mỗi lần chuyển công nợ từ folio, hoá đơn tự quy đổi theo tỷ giá kế toán nhập cho ngày kinh doanh. Chưa có tỷ giá thì hoá đơn để VND, kế toán đổi sau.
- Đổi tay một hoá đơn VND còn mở, chưa cấn trừ: chọn đồng tiền, tỷ giá ghi sổ (bỏ trống = tỷ giá ngày lập hoá đơn). Số VND giữ nguyên, chỉ thêm số ngoại tệ. Hỏi lại mức 2 (cần lý do, ghi nhật ký `ar.fx_convert`).

## Thu tiền và cấn trừ

- Phiếu thu ngoại tệ: số VND = số ngoại tệ × tỷ giá lúc thu (làm tròn nửa lên). Ghi **Nợ 1122** (ngân hàng ngoại tệ) hoặc **Nợ 1112** (tiền mặt ngoại tệ), Có 131 chi tiết đối tác. Hai tài khoản chi tiết này được thêm vào hệ thống tài khoản (doanh nghiệp tự mở chi tiết theo Thông tư 99/2025).
- Chỉ cấn trừ hoá đơn **cùng đồng tiền** (`FX_CURRENCY_MISMATCH`). Tự cấn trừ cũ nhất trước theo số ngoại tệ.
- Mỗi dòng cấn trừ: hoá đơn giảm theo tỷ giá ghi sổ, phiếu thu dùng theo tỷ giá lúc thu; phần chênh ghi ngay (nguồn `AR_FX`, chứng từ TH):
  - lãi: **Nợ 131 / Có 515**; lỗ: **Nợ 635 / Có 131**;
  - lần cấn cuối khép hoá đơn: lấy đúng số VND còn lại, hoá đơn về **0** cả ngoại tệ lẫn VND.
- Ngày ghi là ngày thu; kỳ đó đã khoá sổ thì ghi ngày hôm nay.
- Huỷ cấn trừ dòng có chênh lệch: ghi bút toán đảo (`FXRV:`), hoá đơn mở lại đúng số ngoại tệ đã cấn.
- Huỷ phiếu thu ngoại tệ (xem `AR_RECEIPTS.md`): từng dòng cấn trừ được gỡ như trên (bút toán `FXRV:` ghi cùng ngày hạch toán với chứng từ đảo) rồi mới lập chứng từ đảo của phiếu. Chứng từ `AR_FX` và chứng từ phiếu thu không đảo tay ở màn Kế toán.
- Sao kê công nợ đối tác có thêm dòng chênh lệch tỷ giá trên 131 để số dư khớp sổ cái.

## Đánh giá lại cuối kỳ

Tab **Tỷ giá, đánh giá lại** (và tải Excel): hoá đơn ngoại tệ còn phải thu và tiền thu ngoại tệ chưa cấn trừ, đánh giá lại theo tỷ giá ngày chọn; lãi / lỗ chưa thực hiện theo từng chứng từ, tổng theo đồng tiền, lãi đã thực hiện từ đầu năm. **Không tự ghi sổ**: việc hạch toán TK 413 cuối năm do kế toán trưởng quyết định.

## API

`PATCH ar/accounts/:id {billingCurrency}` · `POST ar/invoices/:id/currency {currency, invoicedFxRate?, reason?}` · `POST ar/receipts {currency, foreignAmount, settledFxRate?…}` · `POST ar/receipts/:id/apply {allocations:[{invoiceId, foreignAmount}]}` · `GET ar/fx-revaluation?asOf=` · `GET ar/fx-revaluation.xlsx?asOf=`.

## Ràng buộc trong CSDL

Hoá đơn / phiếu thu ngoại tệ phải có số ngoại tệ và tỷ giá dương; dòng cấn trừ: `fx_diff = receipt_amount − amount`.
