# Gói liên cơ sở (Phase 143)

Gói ở một cơ sở có thể kèm **spa, ăn uống, đưa đón, tour do cơ sở anh em cùng công ty phục vụ**. Cấu hình ở **Giá → Mã giá → Gói kèm theo**: chọn "Cơ sở … phục vụ" và số lượt dùng mỗi lần ghi (1–20). Trang **Lễ tân → Gói liên cơ sở** (`/package-entitlements`) cho cơ sở phục vụ ghi đã dùng.

## Hoá đơn, thuế không đổi

Night Audit vẫn tách giá gói thành dòng folio **ở cơ sở bán**, theo bộ phận của từng thành phần, nên VAT, phí phục vụ theo đúng bộ phận đó (phòng, spa, ăn uống…). Cùng một pháp nhân nên hoá đơn điện tử và tờ khai thuế không đổi.

## Lượt dùng và chuyển doanh thu

- Dòng gói do cơ sở khác phục vụ sinh `entitlementQty` lượt dùng, chia đều phần **net** (chưa phí phục vụ, VAT) của dòng; lượt cuối nhận phần lẻ. Hạn dùng = ngày trả phòng + `PACKAGE_ENTITLEMENT_GRACE_DAYS` (mặc định 0).
- Nhân viên spa / nhà hàng / lễ tân / quản lý **của cơ sở phục vụ** (quyền `POS.PACKAGE.REDEEM`) ghi **Đã phục vụ** kèm số phiếu: bút toán quản trị (nguồn `PACKAGE_XFER`, chứng từ TH) **Nợ TK doanh thu – cơ sở bán / Có cùng TK – cơ sở phục vụ**, cùng bộ phận USALI. Tổng công ty không đổi; lãi lỗ từng cơ sở đúng nơi làm ra dịch vụ.
- Quá hạn không dùng: Night Audit cơ sở bán đánh dấu **Hết hạn**, doanh thu ở lại cơ sở bán. Cơ sở phục vụ không ghi được lượt quá hạn (`PACKAGE_EXPIRED`).
- Quản lý cơ sở bán hoặc cơ sở phục vụ **huỷ lượt** chưa dùng (khách đổi gói, dòng gói đã giảm trừ), lý do từ 10 ký tự.
- Không sửa, không xoá lượt dùng; trạng thái chỉ đi tiếp từ Chưa dùng (`PACKAGE_ENTITLEMENT_LOCKED`).

## Chặn

- Cơ sở phục vụ trùng cơ sở bán, bộ phận ngoài spa / ăn uống / đưa đón / tour, cơ sở không có.
- Cơ sở thuộc **pháp nhân khác** (`PACKAGE_CROSS_ENTITY`): phải lập hoá đơn nội bộ (Phase 109), không gộp gói.

## Báo cáo

Trang có hai tab: lượt cơ sở này phải phục vụ, lượt cơ sở này đã bán; bảng doanh thu đã chuyển giữa các cơ sở trong tháng theo bộ phận.

## API

`PUT rate-plans/:id/packages {packages:[{…, deliveryPropertyId?, entitlementQty?}]}` · `GET properties/:pid/package-entitlements?side=DELIVERY|SELLING&status=&q=` · `POST package-entitlements/:id/redeem {reference}` · `POST package-entitlements/:id/void {reason}` · `GET package-entitlements/flows?month=`.
