# Trả nhà cung cấp theo hoá đơn

Chủ dự án chọn phương án "Sửa cả hai, giữ nguyên CSDL" ngày 26/12/2026. Tài liệu này mô tả phần trả nhà cung cấp
(phần thu tiền đối tác: `docs/AR_RECEIPTS.md`). Không có cột hay bảng mới: hoá đơn vẫn chỉ có `paid_at`, `paid_method`,
`paid_entry_id`, `non_cash_payment_ref`.

## Vì sao đổi

| Lỗi trước đây | Hệ quả |
|---|---|
| Khung Trả nhà cung cấp không gửi hoá đơn nào (`purchaseInvoiceIds` luôn trống) | Luật thanh toán không dùng tiền mặt từ 5 triệu không chạy; hoá đơn không bao giờ ghi "đã trả" |
| Gọi thẳng API: trả 1.000 đ kèm mã hoá đơn 10 triệu | Hoá đơn vẫn bị ghi là đã trả |
| Trả lần hai cùng một hoá đơn | Không bị chặn |
| Đảo phiếu chi ở Sổ nhật ký | Hoá đơn vẫn ghi đã trả, bút toán loại thuế khỏi khấu trừ vẫn nằm trên sổ |

## Cách làm hiện nay

Sổ cái (TK 331 theo nhà cung cấp) là gốc. Dấu "đã trả" trên hoá đơn là lớp theo dõi đặt lên trên, nên phần mềm luôn so hai bên:

    tiền đã trả chưa gắn hoá đơn = tổng hoá đơn chưa trả + tiền giữ lại bảo hành của hoá đơn đã trả − số còn phải trả trên sổ cái

Số này dương khi có khoản trả trước, khoản trả ghi theo cách cũ không chọn hoá đơn, hoặc khoản cấn trừ vào công nợ (bồi thường
hàng ra đảo, cọc bao bì). Số này âm khi sổ cái còn công nợ không có hoá đơn trong phần mềm: số dư đầu kỳ nhập bằng chứng từ tay,
mua tài sản ghi nợ nhà cung cấp, hàng đang đi đường, cọc bao bì, phiếu nhập kho không kèm hoá đơn, tiền giữ lại đã đến hạn trả.
Hai phần bù trừ nhau trong một con số, xem mục Giới hạn.

- **Xem công nợ một nhà cung cấp.** `GET accounting/suppliers/:id/payables?propertyId=`:
  - `unlinked`: tiền đã trả chưa gắn hoá đơn, tính toàn công ty, không âm. Ai được trả cũng thấy, để không trả trùng khoản đã
    được trả ở cơ sở khác.
  - `ledgerBalance`, `unpaidTotal`, `retentionOnPaid`, `unbilled` (công nợ không có hoá đơn): tính toàn công ty, nên chỉ người có
    quyền sổ sách toàn công ty mới nhận được. Người chỉ có quyền ở một cơ sở nhận `null`, và lời báo lỗi gửi cho họ cũng không
    nêu hai số này. Lý do tính toàn công ty: khoản chi ghi ở văn phòng công ty trả được hoá đơn của cơ sở.
  - `invoices`: hoá đơn chưa trả theo cơ sở đang lọc, đến hạn sớm nhất trước, tối đa 500; `invoiceCount` là tổng số, lớn hơn số
    dòng nhận được thì danh sách đã bị cắt. Hoá đơn chưa trả được thì kèm lý do: lệch đối chiếu chờ duyệt, mốc công trình chưa
    nghiệm thu, chứng từ ghi sổ đã bị đảo.
  - `payments`: chứng từ chi có thể đứng tên, theo cơ sở đang lọc.
- **Trả theo hoá đơn.** `POST accounting/settlements` có `purchaseInvoiceIds`:
  - số tiền phải bằng tổng các hoá đơn đã chọn, trừ tiền giữ lại bảo hành chưa đến hạn (`400 AMOUNT_MISMATCH`, trả kèm `expected`);
  - hoá đơn đã ghi trả thì từ chối (`409 ALREADY_PAID`, nêu ngày và số chứng từ);
  - đang có tiền đã trả chưa gắn hoá đơn thì hỏi lại (`409 SUPPLIER_HAS_UNLINKED_PAYMENT`); gửi `acknowledgeUnlinkedPayment: true` để vẫn trả;
  - hoá đơn từ ngưỡng: chuyển khoản cần số chứng từ (`400 NON_CASH_REF_REQUIRED`), tiền mặt phải xác nhận mất khấu trừ
    (`409 CASH_NON_DEDUCTIBLE`, gửi `acknowledgeCashNonDeductible: true`), như trước;
  - người trả phải có quyền ở cơ sở của từng hoá đơn.
  Các hoá đơn được ghi đã trả theo ngày, hình thức và chứng từ của khoản chi.
- **Trả không chọn hoá đơn** vẫn được, không hoá đơn nào bị đánh dấu: trả trước, trả một phần, trả tiền giữ lại bảo hành, trả
  công nợ không có hoá đơn trong phần mềm.
- **Ghi nhận đã trả.** `POST accounting/settlements/:entryId/attach-invoices {purchaseInvoiceIds, nonCashPaymentRef?, acknowledgeCashNonDeductible?}`:
  ghi hoá đơn là đã trả theo một chứng từ chi đã ghi từ trước của đúng nhà cung cấp, không ghi thêm tiền. Chứng từ đứng tên là
  phiếu chi hoặc báo nợ có dòng Nợ 331 đúng nhà cung cấp, lập ở khung Trả nhà cung cấp hoặc lập tay ở Sổ nhật ký, chưa đảo
  (`409 PAYMENT_NOT_OPEN`); người ghi nhận phải có quyền ở cơ sở của chứng từ. Tổng hoá đơn ghi nhận không vượt tiền đã trả chưa
  gắn hoá đơn (`409 NOT_ENOUGH_UNLINKED`): sổ cái còn nợ đủ các hoá đơn đó thì chưa có khoản chi nào trả cho chúng. Không giới
  hạn theo số tiền của riêng chứng từ đứng tên, để hoá đơn trả làm nhiều lần hoặc trả sau khi cấn trừ bồi thường vẫn ghi nhận
  được (ghi theo chứng từ cuối). Hoá đơn từ ngưỡng theo hình thức của chứng từ đứng tên: báo nợ cần số
  chứng từ, phiếu chi tiền mặt phải xác nhận và phần mềm ghi bút toán loại thuế theo ngày chứng từ (kỳ đó đã khoá thì từ chối).
- **Đường cũ "Ghi chứng từ CK" đã bỏ** ([141]). `POST accounting/purchase-invoices/:id/non-cash-ref` (nút Ghi chứng từ CK ở thẻ
  Mua vào) ghi hoá đơn từ ngưỡng là đã trả qua ngân hàng mà không gắn chứng từ chi và không so với sổ cái. Thử ngày 26/12/2026
  với nhà cung cấp chưa có khoản chi nào: hoá đơn 6,6 triệu thành "Đã trả", TK 331 vẫn nợ nguyên, hoá đơn rời danh sách chưa
  trả nên không tích trả được nữa. Việc đường cũ dùng để làm nay đi qua hai đường ở trên: hoá đơn chưa trả thì trả theo hoá đơn
  bằng chuyển khoản; hoá đơn đã chuyển khoản bằng một khoản chi ghi từ trước thì Ghi nhận đã trả theo báo nợ đó. Cả hai đều cần
  số chứng từ chuyển khoản cho hoá đơn từ ngưỡng.
- **Đảo phiếu chi.** `POST accounting/entries/:id/reverse` (quyền `GL.REVERSE`, người lập không tự đảo, như trước): mọi hoá đơn
  đang ghi trả bằng chứng từ đó trở lại chưa trả; hoá đơn từ ngưỡng đã bị loại khấu trừ thì bút toán loại thuế được đảo cùng
  ngày và trạng thái thuế về "Chờ thanh toán". Trả lại bằng tiền mặt thì ghi bút toán loại thuế mới (`NCVAT:<hoá đơn>:2`).
  Hoá đơn đã huỷ sau khi trả cũng được gỡ dấu đã trả nhưng không tính là mở lại (`reopenedInvoices` chỉ gồm hoá đơn còn hiệu lực).
- **Huỷ hoá đơn đã trả.** `POST accounting/purchase-invoices/:id/cancel` vẫn huỷ được như trước. Dấu đã trả giữ nguyên trên hoá
  đơn đã huỷ để lần ra chứng từ chi; số tiền đã trả thành tiền đã trả chưa gắn hoá đơn, gắn được vào hoá đơn thay thế bằng Ghi
  nhận đã trả (kết quả trả kèm `paidVoucherNo`). Hoá đơn từ ngưỡng đã trả tiền mặt: bút toán loại thuế được đảo trong cùng giao
  dịch (`vatAdjustmentReversal`), trạng thái thuế về như lúc nhập, nên TK chi phí và 1331 không còn treo phần thuế của hoá đơn
  đã huỷ. Dòng đảo không ghi trước ngày của chính bút toán loại thuế. Huỷ phiếu nhập kho có hoá đơn (`POST stock-docs/:id/cancel`)
  làm đúng như vậy cho hoá đơn của phiếu (kết quả trả kèm `vatAdjustmentReversals`, `paidVoucherNos`).
- **Sổ nhật ký không đảo hai loại chứng từ** (`409`, có chỉ đường): chứng từ ghi sổ của hoá đơn đầu vào còn hiệu lực (nhập tay
  thì bấm Huỷ ở dòng hoá đơn; ghi từ phiếu nhập kho thì huỷ phiếu nhập ở Kho) và bút toán loại thuế khỏi khấu trừ (đảo phiếu
  chi thì bút toán này đảo theo). Chứng từ tàu chạy của lô hàng ghép chưa có đường huỷ riêng nên không chặn.

Thứ tự khoá ở mọi đường (trả, ghi nhận đã trả, huỷ hoá đơn, đảo phiếu chi) giống nhau: chứng từ chi, rồi hoá đơn, rồi mới lấy số
chứng từ mới. Hai người thao tác cùng lúc trên một hoá đơn thì người sau chờ người trước rồi đọc số liệu đã đổi.

## Dữ liệu đã ghi theo cách cũ

Phần mềm không tự sửa số liệu nào. Khoản trả ghi trước đây không chọn hoá đơn làm "tiền đã trả chưa gắn hoá đơn" dương: khung
Trả nhà cung cấp báo số đó, kế toán tích các hoá đơn đã được trả rồi bấm Ghi nhận đã trả.

Hoá đơn còn hiệu lực mà chứng từ ghi sổ đã bị đảo ở Sổ nhật ký từ trước: hiện trong danh sách với lý do, không tích được,
không tính vào tổng hoá đơn chưa trả (`409 INVOICE_VOUCHER_REVERSED` nếu gọi API).

Hoá đơn đã ghi bằng nút "Ghi chứng từ CK" trước khi nút này bị bỏ: vẫn hiện "Đã trả" kèm ngày, không có số chứng từ chi, phần
mềm không tự gỡ. Nếu khoản tiền đó chưa từng được ghi chi thì sổ cái còn công nợ không có hoá đơn (`unbilled`); khi trả thật thì
ghi một khoản trả không chọn hoá đơn. Chưa kiểm trên máy thật có hoá đơn nào như vậy không.

## Giới hạn

- Một hoá đơn trả làm nhiều lần: từng lần chưa theo dõi được. Hoá đơn chỉ ghi nhận đã trả khi sổ cái cho thấy đủ tiền, và chỉ
  gắn với chứng từ cuối. Đảo một chứng từ trả trước đó thì hoá đơn không tự mở lại.
- Chưa có nút gỡ một lần ghi nhận: ghi nhận nhầm thì đảo chứng từ chi đứng tên rồi ghi lại.
- Không có bảng phân bổ nên phần mềm chỉ so tổng. Nhà cung cấp còn công nợ không có hoá đơn chưa trả (số dư đầu kỳ nhập bằng
  chứng từ tay, tài sản mua ghi nợ, hàng đang đi đường, cọc bao bì) thì tiền đã trả chưa gắn hoá đơn bị tính thấp đi đúng bằng
  phần công nợ đó. Hai hệ quả: (1) hoá đơn đã được trả theo cách cũ chưa ghi nhận được cho tới khi phần công nợ kia được trả;
  (2) lời hỏi lại "đã có tiền trả chưa gắn hoá đơn" có thể không hiện, nên với các khoản trả ghi theo cách cũ, kế toán cần ghi
  nhận hoá đơn đã trả trước khi trả tiếp cho nhà cung cấp đó. Khoản trả lập ở khung mới luôn gắn hoá đơn nên không gặp.
- Sổ theo từng cơ sở: chọn "Văn phòng công ty" rồi trả hoá đơn của một cơ sở thì phiếu chi đứng tên văn phòng công ty, công nợ
  331 của riêng cơ sở đó trên sổ theo cơ sở không giảm (toàn công ty vẫn đúng). Muốn sổ theo cơ sở khớp thì chọn đúng cơ sở
  của hoá đơn trước khi trả. Cách ghi này có từ trước, lần sửa này không đổi.

## Kiểm thử

`apps/api/test/supplier-payment.spec.ts` (10 bài), `apps/api/test/hardening-14.spec.ts` (P49, thêm bước ghi nhận),
`e2e/tests/supplier-payment.spec.ts` (6 bài, có một bài trên điện thoại 390px).
