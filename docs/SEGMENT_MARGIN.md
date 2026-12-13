# Lợi nhuận góp theo phân khúc khách (Phase 148)

Trang **Kinh doanh → Lợi nhuận góp theo phân khúc** (`/revenue/segment-margin`), quyền `RM.SEGMENT` (quản lý, kế toán, kinh doanh) tại cơ sở. Xem từng cơ sở hoặc toàn chuỗi (các cơ sở được xem), tải Excel. Kỳ tối đa 366 ngày.

## Phân khúc

Theo thứ tự: **Lưu trú dài ngày** (từ `SEGMENT_LONG_STAY_NIGHTS` = 14 đêm) → **Đoàn, MICE** (đặt phòng thuộc sự kiện, hoặc phân khúc chứa group / đoàn / hội nghị / sự kiện / event / wedding / incentive / MICE) → **Đại lý bán buôn** (phân khúc wholesale / bán buôn, hoặc đại lý / lữ hành) → **OTA bán lẻ** → **Doanh nghiệp** → **Trực tiếp** (cách nhận kênh giống Tỉ trọng doanh thu theo kênh, Phase 140).

## Cách tính (mỗi đặt phòng, phần nằm trong kỳ)

| Cột | Nguồn |
|---|---|
| Đêm phòng | đêm có khách trong kỳ (không tính nội bộ / khách mời, đặt huỷ) |
| Đêm miễn phí | đêm giá 0 hoặc đêm FOC của đoàn (Phase 106) |
| Doanh thu phòng (net) | dòng tiền phòng đã ghi folio (chưa phí phục vụ, VAT) theo ngày kinh doanh trong kỳ |
| Khuyến mãi, miễn phí | phần giá gốc bị giảm khi áp mã (nhật ký `reservation.promo`) chia theo đêm trong kỳ + giá gốc đêm FOC; quy về net theo tỉ lệ net/gross tiền phòng của đặt phòng |
| Giá gốc | doanh thu + khuyến mãi |
| Hoa hồng | hoa hồng đại lý đã ghi nhận (chia theo đêm); chưa có thì % hợp đồng giá × doanh thu; không thì % hoa hồng khai cho kênh (Phase 117) × doanh thu |
| Chi phí biến đổi | CPOR × đêm phòng |
| Lợi nhuận góp | giá gốc − khuyến mãi − hoa hồng − chi phí biến đổi |

**CPOR** của cơ sở = (vật tư xuất kho có bộ phận ROOMS + chi phí nội bộ 632 khối phòng: giặt là, nước uống từ cơ sở khác + tiền điện nước × `SEGMENT_UTILITY_ROOMS_PCT` = 60%) ÷ đêm phòng có khách (kể cả nội bộ / khách mời). Toàn chuỗi: mỗi cơ sở dùng CPOR của chính nó rồi cộng lại.

## Giới hạn

- Chỉ tính tiền phòng đã ghi folio: kỳ có đêm tương lai thì doanh thu đêm đó bằng 0 (đêm phòng vẫn đếm).
- Hoa hồng OTA chỉ đúng khi đã khai % hoa hồng cho kênh; chưa khai thì bằng 0 (trang ghi rõ số đặt phòng theo từng cách tính).
- Không phân bổ chi phí cố định (lương, khấu hao): đây là lợi nhuận góp, không phải lợi nhuận ròng.

## API

`GET properties/:pid/segment-margin?from&to` · `GET properties/:pid/segment-margin/export?from&to&format` · `GET segment-margin?from&to` · `GET segment-margin/export?from&to&format`.
