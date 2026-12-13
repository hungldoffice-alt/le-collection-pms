# Tồn đồ vải 3 trạng thái, định mức và vòng đời (Phase 130)

## Sổ luân chuyển

- Mọi thay đổi số đồ vải là một dòng `linen_movements` (không sửa, không xoá: trigger `linen_movements_guard`, lỗi `LINEN_MOVEMENT_IMMUTABLE`). Tồn = tổng vào − tổng ra theo trạng thái.
- 3 trạng thái: `ON_PROPERTY_CLEAN` (tại cơ sở, gồm cả đồ đang trên giường), `IN_TRANSIT` (đang chuyển tới xưởng), `AT_LAUNDRY_PLANT` (ở xưởng giặt).
- Loại dòng: số đầu kỳ, mua mới (→ tại cơ sở), gửi giặt (tại cơ sở → đang chuyển), xưởng nhận (đang chuyển → ở xưởng), nhận về sạch (ở xưởng → tại cơ sở), hỏng huỷ, mất (ra khỏi sổ, ghi đơn giá lúc đó), kiểm đếm điều chỉnh.
- Phiếu giao nhận cũ (Phase 25) tự sinh dòng: gửi giặt khi ghi phiếu; xưởng nhận khi xưởng bấm "Xưởng đã nhận" (cơ sở gửi hoặc cơ sở giặt chị em), nếu chưa bấm thì máy ghi khi cơ sở nhận về; nhận về sạch; đồ hỏng ghi hỏng huỷ ở xưởng, tính hao hụt cho **cơ sở gửi**.
- Nhận về có thêm cột **giặt lại**: đồ còn vết bẩn xưởng giữ lại, về ở chuyến sau, không tính thiếu. Thiếu = gửi − sạch − hỏng − giặt lại; đồ thiếu và đồ giặt lại vẫn ở trạng thái "ở xưởng" tới khi về hoặc quản lý ghi mất.

## Định mức (par)

- Mỗi loại đồ vải có: số cái mỗi phòng một lượt (`per_room_qty`, 0 = không theo dõi), định mức `par_pct` (mặc định 300 = 3 lượt), đơn giá, số lần giặt dự kiến.
- Số phòng tính theo phòng thường đang hoạt động (bỏ villa nguyên căn và cơ sở chỉ spa / nhà hàng).
- Tồn dùng được = tại cơ sở + đang chuyển + ở xưởng. Tỉ lệ = tồn dùng được / (số phòng × số cái mỗi phòng).
- Tác vụ nền mỗi `LINEN_PAR_CHECK_INTERVAL_MS` (mặc định 6 giờ) kiểm **toàn chuỗi**; dưới `LINEN_PAR_ALERT_PCT` (mặc định 280 = 2,8 lượt) thì ghi `linen_par_alerts` (mỗi loại mỗi ngày một lần), realtime `linen.par_low` và webhook `LINEN_PAR_WEBHOOK_URL` (không đặt thì `ALERT_WEBHOOK_URL`) cho mua hàng.

## Vòng đời theo cơ sở gửi

- Trong kỳ: số gửi, sạch về, giặt lại (tỉ lệ trên số gửi), hỏng, mất (tỉ lệ), giá trị hao hụt theo đơn giá, **chi phí hao hụt trên phòng có khách** (đêm phòng có khách, bỏ villa nguyên căn).
- Số lần giặt bình quân mỗi cái = tổng lượt nhận về sạch / số cái đã đưa vào dùng (đầu kỳ + mua mới). Đạt 80% số lần giặt dự kiến thì báo "sắp hết tuổi thọ".

## Quyền, màn hình, API

- Ghi nhập, kiểm đếm: buồng phòng, quản lý có `HK.LINEN`. Ghi hỏng / mất: **chỉ quản lý**, lý do ≥ 10 ký tự, không quá số đang có. Đặt định mức: quản lý có `HK.LINEN`.
- Màn **Buồng phòng → Tồn, định mức đồ vải** (`/hk/linen/par`); màn Giao nhận đồ vải thêm cột giặt lại và nút "Xưởng đã nhận".
- API: `GET linen/par`, `POST linen/par/check`, `POST linen/par-alerts/:id/ack`, `POST linen-manifests/:id/plant-intake`, `POST properties/:pid/linen-stock/in {itemId, qty, kind OPENING|PURCHASE}`, `POST properties/:pid/linen-stock/write-off {itemId, qty, state, kind DISCARD|LOST, reason}`, `POST properties/:pid/linen-stock/count {itemId, counted, reason}`, `GET properties/:pid/linen-movements`, `GET properties/:pid/linen-lifecycle?from&to`.
- Khi bắt đầu dùng: nhập **số đầu kỳ** từng loại ở từng cơ sở, rồi đặt số cái mỗi phòng và đơn giá.
