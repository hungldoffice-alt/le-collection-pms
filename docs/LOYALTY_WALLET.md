# Điểm thưởng dùng chung cả chuỗi và bù trừ giữa các cơ sở (Phase 131)

Mặc định **tắt** (`LOYALTY_ENABLED` khác `on`). Bật khi chủ đầu tư đã chốt tỉ lệ tích và giá trị điểm.

## Tích điểm

- Ví theo khách (`loyalty_wallets`, một ví cho mỗi khách; khách gộp hồ sơ thì theo hồ sơ chính). Khách bị xoá dữ liệu cá nhân hoặc trong danh sách đen không được tích.
- Tác vụ nền mỗi `LOYALTY_SCAN_INTERVAL_MS` (mặc định 15 phút) xét folio **đã đóng** trong `LOYALTY_SCAN_DAYS` ngày (mặc định 7) có khách thành viên: folio đặt phòng lấy khách của đặt phòng; bill lẻ nhà hàng / spa lấy khách theo số điện thoại thu ngân nhập (hoặc khách của lịch spa).
- Doanh thu tính điểm: dòng phí còn hiệu lực của bộ phận Tiền phòng, Ăn uống, Spa, trước thuế, nhân tỉ lệ của bộ phận tại cơ sở (`loyalty_earn_rates`, điểm cơ bản; mặc định `LOYALTY_EARN_RATE_BP` = 100 = 1%, tối đa 20%), trừ phần đã trả bằng công nợ đối tác, phiếu quà tặng và chính điểm thưởng.
- Điểm = giá trị / `LOYALTY_POINT_VALUE_VND` (mặc định 1.000 ₫), làm tròn xuống. Mỗi folio một lô (`loyalty_lots`, khoá `folio_id`), hết hạn cuối tháng sau `LOYALTY_EXPIRY_MONTHS` tháng (mặc định 24).
- Ghi sổ khi tích (cơ sở tích): **Nợ 5113 / Có 3387** (doanh thu chưa thực hiện), `sourceRef LOYALTY_EARN:<lô>`.

## Dùng điểm

- Hình thức thanh toán mới **Điểm thưởng** (`LOYALTY`) ở folio lễ tân và bill nhà hàng (bill lẻ cần số điện thoại khách). Không dùng làm tiền đặt cọc.
- Số tiền phải là bội số giá trị điểm và không quá ví; trừ lô sắp hết hạn trước (FIFO), khoá ví khi trừ.
- Thanh toán bằng điểm đi qua bút toán Night Audit như hình thức khác: **Nợ 3387 / Có 131**.
- Huỷ thanh toán bằng điểm thì trả điểm về đúng lô đã trừ và đảo bù trừ.

## Bù trừ giữa các cơ sở

- Điểm tích ở A, dùng ở B: máy ghi `loyalty_clearings` và hai bút toán (`sourceRef LOYALTY_CLEAR:<id>:EARN` và `:REDEEM`):
  - cùng pháp nhân: A ghi Nợ 3387 / Có 336, B ghi Nợ 136 / Có 3387;
  - khác pháp nhân: A ghi Nợ 3387 / Có 3388, B ghi Nợ 1388 / Có 3387.
- Lô, lượt dùng, bù trừ không sửa, không xoá (trigger `loyalty_lots_guard`, `loyalty_redemptions_guard`, `loyalty_clearings_guard`, lỗi `LOYALTY_IMMUTABLE`).
- **Điểm hết hạn chưa dùng chỉ báo cáo**; kế toán quyết định ghi thu nhập hay giữ lại, máy không tự ghi sổ (giống phiếu quà tặng hết hạn).

## Quyền, màn hình, API

- `SM.LOYALTY` (quản lý): đặt tỉ lệ tích. `FIN.LOYALTY` (kế toán, quản lý): báo cáo nợ phải trả, chạy tích điểm. Tra ví: lễ tân, nhà hàng, spa, quản lý, kế toán (số điện thoại hiện che bớt).
- Màn **Nhà hàng, spa → Điểm thưởng cả chuỗi** (`/loyalty`): tra ví, tỉ lệ theo cơ sở, nợ phải trả theo cơ sở tích, ma trận bù trừ.
- API: `GET|PUT properties/:pid/loyalty-rates`, `GET folios/:id/loyalty`, `POST folios/:id/loyalty-member {phone}`, `GET loyalty/lookup?phone`, `GET guests/:id/loyalty`, `GET loyalty/liability?from&to`, `POST loyalty/scan`. Bill nhà hàng: `POST fnb-checks/:id/pay {payments, memberPhone?}`.
