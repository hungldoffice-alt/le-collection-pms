# Quy tắc thuế theo bộ phận (Phase 111)

Mặc định PMS tách tiền khách trả thành **giá + phí phục vụ (theo cơ sở) + VAT (theo bộ phận)**. Quy tắc thuế chỉ cần khi một bộ phận tính khác mặc định. Không có quy tắc thì mọi số giữ đúng như trước (đã kiểm từng số trong `packages/shared/src/phase-109-112.test.ts`).

## Khi nào cần quy tắc

| Trường hợp | Đặt thế nào |
|---|---|
| Mát-xa, karaoke chịu thuế tiêu thụ đặc biệt (TTĐB) 30% | Mẫu "Mát-xa, karaoke": TTĐB 30%, tính trên giá + phí phục vụ |
| Vũ trường 40%, golf 20% | Mẫu tương ứng |
| Phí phục vụ không tính VAT | VAT tính trên: "Chỉ tính trên giá" |
| Phí thu hộ cho nhà nước / bên thứ ba (% hoặc số đồng mỗi đơn vị) | Phí thu hộ (%), Phí thu hộ / đơn vị |
| Khoản chi hộ khách (vé tham quan, vé tàu mua hộ) | Đánh dấu "Chi hộ, thu hộ": không phí phục vụ, không thuế, ghi Có TK 1388 |

Căn cứ thuế suất TTĐB: Luật Thuế tiêu thụ đặc biệt số 66/2025/QH15 (kinh doanh mát-xa, karaoke 30%; vũ trường 40%; golf 20%). Giá tính TTĐB của dịch vụ là giá chưa TTĐB, chưa VAT, gồm khoản thu thêm cơ sở được hưởng; giá tính VAT gồm TTĐB. Kế toán trưởng xác nhận dịch vụ nào thuộc diện chịu thuế trước khi bật.

## Cách tính (ví dụ mát-xa 1.000.000 đ)

| Bước | Số tiền |
|---|---|
| Giá dịch vụ | 1.000.000 |
| Phí phục vụ 5% | 50.000 |
| TTĐB 30% × (1.000.000 + 50.000) | 315.000 |
| VAT 8% × (1.000.000 + 50.000 + 315.000) | 109.200 |
| Khách trả | 1.474.200 |

PMS nhận số khách trả và tách ngược ra các phần trên; phần lẻ đồng dồn vào giá để tổng luôn đúng bằng số khách trả. Giảm trừ, chuyển folio một phần tách theo tỷ lệ phần còn lại của dòng gốc.

## Đi vào đâu

- **Folio**: mỗi dòng lưu `excise`, `levy`, `vat_on_service_charge`, `tax_rule_id`.
- **Night Audit**: doanh thu Có 511x, phí phục vụ Có 3388, VAT Có 33311, TTĐB Có 3332, phí thu hộ Có 3339 (tài khoản đổi được trên quy tắc).
- **Hoá đơn điện tử**: TTĐB nằm trong giá chưa thuế của dòng dịch vụ; phí thu hộ và khoản chi hộ không lên hoá đơn GTGT; phí phục vụ không chịu VAT thì dòng phí ghi VAT 0.
- **Tờ khai VAT**: giá tính thuế gồm TTĐB; phí thu hộ và phí phục vụ không chịu VAT vào dòng không phải kê khai.

## Quy định

- Quy tắc không sửa, không xoá (trigger `charge_tax_rules_guard`). Đổi = ngừng dùng rồi thêm quy tắc mới.
- Ngày hiệu lực không trước ngày kinh doanh hiện tại: không tính lại phát sinh đã ghi.
- Quy tắc riêng một cơ sở được ưu tiên hơn quy tắc chung cả chuỗi.
- Quyền `TAX.RULES` (kế toán, quản lý), mọi thao tác ghi nhật ký nhạy cảm. Trang `/accounting/tax-rules` có ô Tính thử.
