# Cộng tác viên giới thiệu khách, hoa hồng và khấu trừ thuế TNCN (Phase 134)

## Cộng tác viên

- `affiliates`: mã giới thiệu (3–30 ký tự, chữ hoa, số, gạch), tên, loại (cá nhân / tổ chức), dùng ở một cơ sở hoặc cả chuỗi, tỷ lệ hoa hồng (điểm cơ bản, tối đa 3000 = 30%), mã số thuế (cá nhân: số định danh 12 số hoặc MST 10 số), cư trú, là nhân viên có HĐLĐ, liên hệ. Quyền `SM.AFFILIATE` (kinh doanh, quản lý).
- Mã số thuế hiện che bớt trên màn hình; đầy đủ chỉ trong tệp xuất sổ khấu trừ.

## Hoa hồng

- Đặt phòng có `referralCode` trùng mã cộng tác viên đang hợp tác (đúng cơ sở hoặc cả chuỗi) → dòng `affiliate_commissions` **Đang chờ** (`PENDING_ACCRUAL`), ước tính = tiền phòng dự kiến × tỷ lệ. Không áp cho đặt phòng qua đại lý / OTA (đã có hoa hồng đại lý) và phòng nội bộ. Mỗi đặt phòng tối đa một dòng.
- **Đối chiếu** (mỗi `AFFILIATE_EVALUATE_INTERVAL_MS`, mặc định 1 giờ, hoặc bấm tay; quyền `SM.COMMISSION`):
  - đặt phòng huỷ / không đến → **Đã huỷ**;
  - khách đã trả phòng, mọi folio đã đóng, phần chuyển công nợ đã thu đủ → **Đủ điều kiện**: chốt tiền phòng net (dòng folio bộ phận Tiền phòng) × tỷ lệ (làm tròn xuống), ghi **Nợ 6417 / Có 331** (đối tượng `AFFILIATE`), `sourceRef AFF:<id>`;
  - còn lại: chờ, hiện lý do (chưa trả phòng, còn folio mở, công nợ chưa thu đủ).
- Huỷ hoa hồng (ghi lý do) trước khi chi; đã ghi sổ thì đảo bút toán. Dòng đã chi / đã huỷ, số đã chốt không sửa (trigger `affiliate_commissions_guard`, lỗi `AFFILIATE_COMMISSION_LOCKED`).

## Chi và khấu trừ thuế TNCN

- Chọn các dòng đủ điều kiện của một cộng tác viên → xem trước → ghi số chứng từ chi → chi. Ghi **Nợ 331 / Có 3335 (thuế khấu trừ) / Có 1121**, `sourceRef AFFPAY:<id>`; mỗi lần chi một dòng `pit_withholdings` (chỉ thêm).
- Không chi: nhân viên có HĐLĐ (`409 AFFILIATE_IS_EMPLOYEE`, hoa hồng chi qua bảng lương, thuế luỹ tiến); cá nhân chưa có mã số thuế (`409 TAX_CODE_REQUIRED`); dòng chưa đủ điều kiện (`409 COMMISSION_NOT_ELIGIBLE`).
- Mức khấu trừ (`pitWithholding` trong `packages/shared/src/affiliate.ts`):
  - cá nhân cư trú không ký HĐLĐ: **10% trên tổng mỗi lần chi khi từ ngưỡng trở lên**. Ngưỡng **5.000.000 đ/lần từ 01/07/2026** theo Nghị định 253/2026/NĐ-CP (khoản 2 Điều 50), trước đó 2.000.000 đ (Thông tư 111/2013 Điều 25). Spec ghi "trên 2 triệu": máy theo luật mới, có thể đặt lại bằng `PIT_WITHHOLD_THRESHOLD_VND`;
  - cá nhân không cư trú: 20% mọi khoản (`PIT_NONRESIDENT_BP`);
  - tổ chức: không khấu trừ TNCN.
- Cảnh báo **chia nhỏ**: cộng các lần chi cho cùng người trong 7 ngày vượt ngưỡng trong khi lần này dưới ngưỡng.
- Không làm mẫu cam kết 08/CK-TNCN (đang chờ hướng dẫn mới theo luật thuế TNCN 2025); trường hợp cá nhân chỉ có một nguồn thu nhập dưới mức chịu thuế, kế toán xử lý ngoài máy.

## Sổ khấu trừ

- `GET pit-withholdings?month=YYYY-MM[&propertyId]` (quyền `SM.COMMISSION`), tải Excel / CSV (`pit-withholdings/export`, mã số thuế đầy đủ) để lập tờ khai 05/KK-TNCN.

## Màn hình, API

- **Kinh doanh → Cộng tác viên giới thiệu, hoa hồng** (`/sales/affiliates`).
- API: `GET|POST affiliates`, `PATCH affiliates/:id`, `GET properties/:pid/affiliate-commissions`, `POST properties/:pid/affiliate-commissions/evaluate`, `POST affiliate-commissions/:id/void {reason}`, `POST properties/:pid/affiliates/:id/payout-preview|payouts {commissionIds, paidRef}`, `GET pit-withholdings`, `GET pit-withholdings/export`.
