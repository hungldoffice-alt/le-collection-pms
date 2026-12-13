# Chống lạm dụng khuyến mãi và điểm thưởng (Phase 157)

## Mã khuyến mãi có giới hạn theo danh tính

Mỗi chương trình khuyến mãi có thêm **Cách dùng** (`redemptionRule`, trang **Giá → Khuyến mãi**):

| Cách dùng | Kiểm khi đặt phòng | Mã lỗi |
|---|---|---|
| Không giới hạn (mặc định) | không kiểm | |
| Mỗi khách một lần | đã có lượt áp mã này ở đặt phòng chưa huỷ, cùng số giấy tờ chuẩn hoá **hoặc** cùng số điện thoại E.164 | 409 `PROMO_IDENTITY_REUSED` |
| Chỉ lần ở đầu tiên | khách (cùng giấy tờ hoặc cùng số điện thoại, kể cả hồ sơ trùng) đã từng nhận / trả phòng ở bất kỳ cơ sở nào | 409 `PROMO_NOT_FIRST_STAY` |

- Đối chiếu theo danh tính, không theo hồ sơ khách, vì một người có thể có nhiều hồ sơ. Đặt phòng không có số điện thoại lẫn số giấy tờ thì không áp được mã có giới hạn (400 `PROMO_IDENTITY_REQUIRED`).
- Mỗi lượt áp ghi vào `promo_redemptions` (chỉ thêm, trigger chặn xoá). Khoá advisory theo danh tính để hai đặt phòng cùng lúc không cùng lọt.
- Lúc nhận phòng, giấy tờ đã quét / xác minh được dùng kiểm lại. Trùng thì không chặn nhận phòng nhưng đánh dấu lượt áp và tạo cảnh báo an ninh `PROMO_IDENTITY_DUPLICATE` (mức trung bình).
- `PROMO_IDENTITY_GUARD=off`: chỉ ghi lượt áp, không chặn.

## Trần điểm thưởng mỗi ngày (theo ví)

| Việc | Trần mặc định | Vượt trần |
|---|---|---|
| Tích điểm | `LOYALTY_DAILY_EARN_MAX_POINTS` 20.000 điểm, `LOYALTY_DAILY_EARN_MAX_FOLIOS` 5 folio | điểm của folio bị **giữ** chờ quản lý có `LOY.VELOCITY` duyệt hoặc từ chối (trang **Điểm thưởng**) |
| Dùng điểm | `LOYALTY_DAILY_BURN_MAX_VND` 5.000.000 đ, `LOYALTY_DAILY_BURN_MAX_COUNT` 3 lần | 409 `LOYALTY_VELOCITY_CAP`; quản lý có `LOY.VELOCITY` tại cơ sở của folio đánh dấu **Cho phép vượt trần** kèm lý do ≥ 10 ký tự |

- Ngày tính theo giờ Việt Nam. 0 = không giới hạn.
- Giữ điểm, duyệt, từ chối và vượt trần đều ghi nhật ký nhạy cảm. Bản ghi giữ điểm đã quyết định thì khoá (`LOYALTY_HOLD_LOCKED`).

## Cảnh báo thu ngân giảm giá tay nhiều

Lúc đóng ca, bộ quét bất thường đếm folio / bill có giảm giá tay (giảm trừ folio, giảm giá bill nhà hàng, áp mã khuyến mãi) trên số folio / bill thu ngân đó đã thanh toán trong ca. Vượt `PROMO_CONCENTRATION_PCT` (5%) và ca có ít nhất `PROMO_CONCENTRATION_MIN_SETTLED` (20) folio / bill thì tạo cảnh báo `CASHIER_PROMO_CONCENTRATION_ALERT` mức cao.

## Giới hạn

- Lượt áp mã đã ghi trước khi nâng cấp không có danh tính nên không được đối chiếu.
- Số điện thoại / giấy tờ do khách khai lúc đặt; chỉ lúc nhận phòng mới kiểm bằng giấy tờ đã xác minh.
