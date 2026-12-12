# Hợp đồng thuê mặt bằng: bậc tăng giá, miễn tiền thuê, % doanh thu, trích trước (Phase 127)

## Điều khoản

| Trường | Ý nghĩa |
|---|---|
| `monthlyRent` | giá thuê tháng gốc |
| `escalationBp`, `escalationEveryMonths` | tăng đều X% mỗi N tháng (cách cũ) |
| `stepSchedule` | bậc tăng giá: `[{afterMonths, increaseBp}]`, tháng tăng dần (1–600), mỗi bậc 0–100%. Có bậc thì **bỏ qua tăng đều**. Tăng cộng dồn, làm tròn từng bậc |
| `rentFreeUntil` | miễn tiền thuê đến hết ngày này (chỉ miễn phần cố định) |
| `revenueShareBp`, `revenueShareThreshold` | trả thêm X% doanh thu thuần của cơ sở phần vượt ngưỡng tháng (0–50%) |
| `depositAmount`, `depositPaidOn`, `depositRefundedOn`, `depositRefundAmount` | tiền cọc và hoàn cọc |

Sửa điều khoản (phụ lục): `PATCH leases/:id/terms` có lý do (5–300 ký tự), nhật ký `lease.terms` (nhạy cảm). Tháng đã trích không đổi.

Hoàn cọc: `POST leases/:id/deposit-refund {refundedOn, amount}` (không quá tiền cọc, một lần).

## Tiền thuê của một tháng

- Chia tháng thành các đoạn ngày cùng giá; ngày ngoài thời hạn hợp đồng không tính.
- **Tiền cố định** = Σ(giá tháng của đoạn × số ngày tính tiền) / số ngày của tháng. Ngày miễn tiền thuê không tính.
- **Phần doanh thu** = % × (doanh thu thuần tháng − ngưỡng × ngày thuê / ngày của tháng), không âm. Doanh thu thuần = folio net của cơ sở, bỏ các bộ phận không phải doanh thu.
- Màn **Chi phí cơ sở**: tiền thuê hiện tại, đang miễn tiền thuê, lần tăng tới, cọc đang giữ, tháng đã trích gần nhất.

## Trích trước

- `POST properties/:pid/lease-accruals {month}` (quyền `GL.LEASE`), chỉ khi tháng đã kết thúc (409 `LEASE_MONTH_OPEN`).
- Mỗi hợp đồng đang hiệu lực, chưa trích tháng đó: bút toán TH nguồn `LEASE_ACCRUAL`, `sourceRef = LEASE:<id>:<YYYY-MM>`, ngày cuối tháng, **Nợ 6427 / Có 335**, gắn cơ sở. Khoá theo hợp đồng, chạy lại không ghi hai lần ("Đã trích tháng này").
- Lưu `lease_accruals` (chi tiết đoạn ngày, ngày miễn, doanh thu, phần doanh thu); trigger `lease_accruals_guard` không cho sửa / xoá.
- **Kế toán lưu ý:** khi nhận hoá đơn bên cho thuê, hạch toán Nợ 335 / Có 331 (không Nợ 6427 lần nữa) để không ghi chi phí hai lần.
- Xem trước: `GET properties/:pid/lease-accruals/preview?month=`; lịch sử: `GET properties/:pid/lease-accruals`.
- Lãi lỗ toàn chuỗi (chain-pnl) tính chi phí thuê đã trích vào chi phí cố định.
- Dự báo dòng tiền 13 tuần: tiền thuê theo lịch mới (0 trong thời gian miễn) cộng phần % doanh thu của tháng đã trích gần nhất.
