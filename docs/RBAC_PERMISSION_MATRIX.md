# Ma trận phân quyền (RBAC)

Phase 40. Tài liệu bàn giao: vai trò nào được mở màn hình nào, gọi API nào, duyệt tới mức nào.
Nguồn sự thật là mã nguồn: `@Allow` / `@Perm` trên từng route API, `packages/shared/src/permissions.ts` (mã quyền, chức danh mẫu),
`packages/shared/src/confirm.ts` (mức xác nhận), `apps/web/lib/modules.ts` (menu). Tài liệu này tóm tắt để nghiệm thu.

Tên vai trò trong đề bài gốc khác tên trong hệ thống; bảng dưới quy đổi.

| Đề bài | Trong hệ thống | Ghi chú |
|---|---|---|
| SUPER_ADMIN | `ADMIN` (gán cấp chuỗi) | Mọi quyền; vẫn bị kiểm soát hai người khi đảo bút toán / duyệt lương của chính mình |
| PROPERTY_MANAGER | `MANAGER` (gán theo cơ sở) + chức danh GM / FOM | Quyền chi tiết theo chức danh |
| FRONT_DESK | `FRONT_OFFICE` + chức danh GSA / FO-SUP / NA | |
| HOUSEKEEPING | `HOUSEKEEPING` | |
| ACCOUNTANT | `ACCOUNTANT` + chức danh KTT / KTV | |
| EXTERNAL_AUDITOR | `EXTERNAL_AUDITOR` (mới, Phase 39) | Chỉ đọc, xem mục 2 |
| AI_AGENT | Tài khoản `VIEWER` gọi qua MCP với `X-Actor-Type: AI_AGENT` | Đọc được; ghi / đọc hàng loạt phải chờ người duyệt (Phase 27) |
| (thêm) | `SPA`, `FNB`, `SALES`, `STOREKEEPER`, `HR`, `VIEWER` | |

## 1. Quy tắc chung (áp ở `AuthGuard`, mọi route)

1. Chưa đăng nhập: chỉ route `@Public` (đăng nhập, trang đặt phòng online, webhook ngân hàng có chữ ký, trang khách quét QR).
2. Route không khai báo `@Allow`: chỉ `ADMIN`. Quên khai báo thì an toàn.
3. `@Allow(vai trò, phạm vi)`: vai trò phải có hiệu lực **tại cơ sở của dữ liệu** (lấy từ tham số, thân yêu cầu, hoặc folio / đặt phòng / hoá đơn… được chạm tới). Vai trò gán cấp chuỗi có hiệu lực ở mọi cơ sở.
4. `@Perm('A|B')`: thêm điều kiện có một trong các mã quyền tại cơ sở đó (từ vai trò gán trực tiếp hoặc từ chức danh).
5. `VIEWER`: mọi route GET có `@Allow`, trừ route `@Sensitive` (giấy tờ tuỳ thân, lương, xuất dữ liệu cá nhân, mã QR phòng).
6. `EXTERNAL_AUDITOR`: xem mục 2.
7. Trợ lý AI: mọi thao tác ghi và đọc hàng loạt trả 202 chờ duyệt ở `/ai-approvals` (quyền `SYS.AI.APPROVE`), dùng một lần trong 24 giờ.
8. Thao tác tiền (huỷ thu, hoàn, giảm, điều chỉnh, vượt giá sàn…) cần lý do ≥ 10 ký tự và được ghi nhật ký; nhật ký được niêm phong bằng chuỗi băm (Phase 39).

## 2. Kiểm toán độc lập (`EXTERNAL_AUDITOR`)

- Chỉ phương thức GET, và chỉ các đường dẫn trong `AUDITOR_READ_ROUTES` (`apps/api/src/auth/auth.types.ts`):
  báo cáo (`/reports/*`), kế toán (`/accounting/*`: sổ cái, nhật ký chung, cân đối, báo cáo tài chính, tờ khai VAT, nhà cung cấp),
  công nợ phải thu (`/ar/accounts|invoices|receipts|statement`), folio (`/folios/:id`), hoá đơn điện tử, Night Audit và tệp MISA,
  nhật ký hệ thống (chỉ thực thể tài chính, `AUDITOR_LOG_ENTITIES`), tình trạng chuỗi băm (`/security/audit-chain`).
- Ghi duy nhất được: đổi mật khẩu của mình, đánh dấu đã xem "Có gì mới", vé WebSocket.
- Không bao giờ: route `@Sensitive`, hồ sơ khách (`/guests`), khai báo lưu trú, nhân sự, lương, cấu hình.
- Trong dịch vụ, kiểm toán viên được coi như kế toán **chỉ để đọc** (hàm `can()`), vì guard đã chặn mọi thao tác ghi trước đó.
- Menu web chỉ hiện: Kế toán, Công nợ, Hoá đơn điện tử, Trung tâm báo cáo, Kiểm toán đêm, Nhật ký hệ thống, Cảnh báo (chuỗi băm).
- Kiểm thử: `apps/api/test/hardening-11.spec.ts`.

## 3. Màn hình theo vai trò (menu `apps/web/lib/modules.ts`)

| Phân hệ | MG | FO | AC | HK | SA | FNB / SPA | ST | HR | VIEWER | Kiểm toán |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Lễ tân: quầy, đặt phòng, lịch phòng, thu ngân, kiểm toán đêm | ✓ | ✓ | một phần | lịch / sơ đồ | đặt phòng | | | | xem | Night Audit |
| Khai báo lưu trú | ✓ | ✓ | | | | | | | | |
| Buồng phòng, đồ vải, bảo trì | ✓ | xem | | ✓ | | | | | xem | |
| Kinh doanh: giá, khuyến mãi, đại lý, hợp đồng, MICE, bán vượt | ✓ | giá xem | | | ✓ | | | | xem | |
| POS nhà hàng / spa, phiếu quà tặng | ✓ | phiếu | xem | | | ✓ | | | xem | |
| Kho, mua hàng | ✓ | | xem | | | yêu cầu | ✓ | | xem | |
| Kế toán, công nợ, hoá đơn, tài sản, chi phí cơ sở | ✓ | hoá đơn | ✓ | | công nợ | | | | xem | ✓ (chỉ đọc) |
| Nhân sự, chấm công, lương | ✓ | | | | | | | ✓ | | |
| Hệ thống: người dùng, cấu hình, nhật ký, cảnh báo, duyệt AI | ✓ (theo quyền) | | | | | | | | | nhật ký, chuỗi băm |

## 4. Ngưỡng duyệt

| Việc | Ai làm | Ai duyệt / điều kiện |
|---|---|---|
| Giá dưới giá sàn hạng phòng | FO, SA | Quyền `FO.RES.RATE.FLOOR` (GM, FOM; không FO-SUP) + lý do ≥ 10 ký tự |
| Vượt giới hạn bán (đóng bán, CTA / CTD, số đêm) | | Quyền `FO.RES.RESTRICTION` (quản lý) + lý do ≥ 5 ký tự, nhật ký nhạy cảm |
| Bán vượt (đặt chưa gán phòng quá tồn) | | `FO.RES.OVERBOOK` (MG, FOM, FO-SUP) trong giới hạn do `RM.OVERBOOK.LIMIT` đặt, trần `OVERBOOK_MAX_PCT` |
| Nhận phòng bẩn | FO | `FO.CHECKIN.DIRTY` + lý do |
| Huỷ thu, hoàn, giảm, điều chỉnh folio | FO, AC | Một người (ca đêm làm một mình), bắt buộc lý do, xác nhận mức 2, cảnh báo khi dồn dập |
| Khép chênh lệch tỷ giá | FO, AC | `CH.FX.ADJUST`, tối đa `FX_ADJUST_MAX_VND` (mặc định 200.000) |
| Đảo bút toán sổ cái | AC | Hai người: người lập không tự đảo (kể cả ADMIN) |
| Duyệt bảng lương | HR, MG | Hai người: người tính / sửa không tự duyệt |
| Duyệt tăng ca | MG | Không tự duyệt cho mình |
| Thao tác ghi của trợ lý AI | AI | `SYS.AI.APPROVE` |
| Xem số giấy tờ khách đầy đủ | | `FO.GUEST.PII` (quản lý), mỗi lần xem ghi nhật ký |

Mức xác nhận trên giao diện (hộp thoại, gõ lại mã, lý do) xem `docs/CONFIRM.md`.

## 5. Mã quyền chi tiết × vai trò mặc định

Sinh bằng `node scripts/gen-rbac-matrix.mjs` (ngày 13/12/2026). Chức danh có thể thêm / bớt quyền so với mặc định của vai trò.
`ADMIN` có mọi quyền; `VIEWER` và `EXTERNAL_AUDITOR` không có mã quyền ghi nào.

| Mã quyền | Ý nghĩa | MG | FO | AC | HK | SPA | FNB | SA | ST | HR |
|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `FO.RES.NEW` | Tạo đặt phòng, đặt chờ, sao chép, đặt theo hợp đồng / đoàn | ✓ | ✓ |  |  |  |  | ✓ |  |  |
| `FO.RES.EDIT` | Sửa đặt phòng: đổi phòng, đổi ngày, giường phụ, ở ghép, dịch vụ kèm | ✓ | ✓ |  | ✓ |  |  | ✓ |  |  |
| `FO.RES.RATE` | Đổi giá phòng thủ công | ✓ | ✓ |  |  |  |  |  |  |  |
| `FO.UPSELL` | Mời khách nâng hạng phòng trước khi đến, nhận / huỷ lời mời thay khách | ✓ | ✓ |  |  |  |  | ✓ |  |  |
| `FO.RES.RESTRICTION` | Nhận đặt phòng vi phạm giới hạn bán (ngừng bán, CTA, CTD, số đêm tối thiểu / tối đa), có lý do | ✓ |  |  |  |  |  |  |  |  |
| `FO.RES.OVERBOOK` | Bán vượt: nhận đặt phòng theo hạng khi hết phòng (trong giới hạn bán vượt), chuyển khách sang nơi khác | ✓ |  |  |  |  |  |  |  |  |
| `RM.COMPSET` | Khai báo khách sạn đối thủ, nhập giá chụp theo ngày, xem chỉ số giá ARI | ✓ |  |  |  |  |  |  |  |  |
| `RM.PARITY` | Giá ngang bằng: nhập giá của mình trên OTA (tay, CSV), xem đêm web trực tiếp đắt hơn OTA, ghi nhận cảnh báo | ✓ |  |  |  |  |  | ✓ |  |  |
| `RM.YIELD` | Quy tắc giá theo công suất, khoá giá ngày sự kiện | ✓ |  |  |  |  |  |  |  |  |
| `RM.OVERBOOK.LIMIT` | Đặt giới hạn bán vượt theo hạng phòng và ngày | ✓ |  |  |  |  |  |  |  |  |
| `FO.RES.RATE.FLOOR` | Duyệt giá thấp hơn giá sàn của hạng phòng | ✓ |  |  |  |  |  |  |  |  |
| `FO.RES.HOUSE_USE` | Đặt phòng Nội bộ / Khách mời (giá 0, không tính phòng bán), gồm phòng loại Nội bộ | ✓ |  |  |  |  |  |  |  |  |
| `FO.TRANSFER` | Đưa đón sân bay / bến tàu: lập chuyến, xếp xe, tài xế, hoàn tất | ✓ | ✓ |  |  |  |  |  |  |  |
| `FO.TRANSFER.CONFIG` | Danh mục xe đưa đón (số chỗ, hành lý) | ✓ |  |  |  |  |  |  |  |  |
| `FLEET.TRIP` | Ghi chuyến xe chở hàng, việc khác có công tơ mét đầu / cuối chuyến | ✓ | ✓ |  |  |  |  |  | ✓ |  |
| `FLEET.FUEL` | Ghi đổ nhiên liệu, xem tiêu hao lít / 100 km và cảnh báo vượt định mức | ✓ | ✓ | ✓ |  |  |  |  |  |  |
| `FO.STAY_PASS` | In, cấp lại QR dịch vụ phòng của lượt ở | ✓ | ✓ |  |  |  |  |  |  |  |
| `FO.GUEST.SLA` | Nhận báo yêu cầu của khách quá hạn chưa ai nhận (quản lý trực) | ✓ |  |  |  |  |  |  |  |  |
| `RM.CHANNEL` | Hoa hồng từng kênh, quy tắc đóng kênh OTA hoa hồng cao khi công suất cao, đánh dấu đã đóng / mở trên kênh | ✓ |  |  |  |  |  | ✓ |  |  |
| `FO.RES.RECONFIRM` | Ghi kết quả xác nhận lại với khách rủi ro không đến cao | ✓ | ✓ |  |  |  |  |  |  |  |
| `RM.WALK.PLAN` | Cụm địa lý và thứ tự cơ sở chị em nhận khách khi chuyển khách bán vượt | ✓ |  |  |  |  |  |  |  |  |
| `BI.DISRUPTION` | Ghi bản tin bão, dừng tàu / bay, mất điện (có nguồn, số bản tin) | ✓ | ✓ |  |  |  |  |  |  |  |
| `BI.DISRUPTION.VERIFY` | Xác minh / huỷ bản tin gián đoạn (người khác người ghi) | ✓ |  |  |  |  |  |  |  |  |
| `BI.LOSS.REPORT` | Hồ sơ thiệt hại gián đoạn kinh doanh (bảo hiểm, thuế): xem, xuất | ✓ |  | ✓ |  |  |  |  |  |  |
| `QA.TEMPLATE` | Bộ tiêu chuẩn kiểm định thương hiệu của chuỗi (tạo bản mới, ngừng dùng) |  |  |  |  |  |  |  |  |  |
| `QA.AUDIT` | Kiểm định chất lượng thương hiệu: chấm điểm theo khu, chụp ảnh, nộp lượt kiểm | ✓ |  |  |  |  |  |  |  |  |
| `QA.CAPA` | Ghi khắc phục cho phiếu CAPA của bộ phận (nguyên nhân, khắc phục, phòng ngừa, ảnh) | ✓ | ✓ |  | ✓ | ✓ | ✓ |  |  |  |
| `QA.CAPA.VERIFY` | Kiểm lại phiếu CAPA đã khắc phục (người khác người khắc phục) | ✓ |  |  |  |  |  |  |  |  |
| `HK.CREDIT` | Điểm công từng loại việc dọn phòng (trả phòng, ở tiếp, tổng vệ sinh, biệt thự) | ✓ |  |  |  |  |  |  |  |  |
| `IV.LOCAL_PURCHASE` | Mua hàng của người sản xuất không có hoá đơn (hải sản, rau quả): người bán, căn cước, chứng từ trả tiền, ảnh nhận hàng | ✓ |  | ✓ |  |  |  |  | ✓ |  |
| `TAX.LOCAL_PURCHASE` | Bảng kê 02/TNDN mua hàng không có hoá đơn theo pháp nhân (xem đủ số căn cước, xuất, in); huỷ phiếu mua | ✓ |  | ✓ |  |  |  |  |  |  |
| `SEC.INTEGRITY` | Đối chiếu hoạt động thực tế của phòng với doanh thu (ở chui): xem, giải trình dấu hiệu | ✓ |  |  |  |  |  |  |  |  |
| `SEC.LOCK.IMPORT` | Nhập lượt mở khoá phòng từ hệ thống khoá (API / tệp) | ✓ |  |  |  |  |  |  |  |  |
| `SYS.AUTOMATION` | Quy tắc tự động của cơ sở (khi … nếu … thì hành động duyệt sẵn): tạo, sửa thành bản mới, ngừng | ✓ |  |  |  |  |  |  |  |  |
| `FO.TRANSFER.COMP` | Miễn phí chuyến đưa đón không nằm trong gói giá | ✓ |  |  |  |  |  |  |  |  |
| `FO.RES.CANCEL` | Huỷ đặt phòng, đánh không đến (no-show) | ✓ | ✓ |  |  |  |  |  |  |  |
| `FO.RES.NOSHOW` | Đánh không đến (no-show) từng đặt phòng, không kèm quyền huỷ | ✓ | ✓ |  |  |  |  |  |  |  |
| `FO.FEE.WAIVE` | Miễn hoặc giảm phí huỷ, phí không đến so với chính sách | ✓ |  |  |  |  |  |  |  |  |
| `FO.FM.DECLARE` | Khai báo / kết thúc sự kiện bất khả kháng (bão, huỷ chuyến bay, tàu) của cơ sở | ✓ |  |  |  |  |  |  |  |  |
| `FO.FM.ACTION` | Trong sự kiện bất khả kháng: miễn phí huỷ, giữ cọc làm tín dụng, gia hạn giá hỗ trợ | ✓ | ✓ |  |  |  |  |  |  |  |
| `FO.RES.REINSTATE` | Khôi phục đặt phòng đã huỷ | ✓ | ✓ |  |  |  |  |  |  |  |
| `FO.CHECKIN` | Nhận phòng (cả đoàn) | ✓ | ✓ |  |  |  |  |  |  |  |
| `FO.CHECKIN.DIRTY` | Cho nhận phòng khi phòng chưa sạch (ghi lý do) | ✓ |  |  |  |  |  |  |  |  |
| `FO.CHECKOUT` | Trả phòng (cả đoàn) | ✓ | ✓ |  |  |  |  |  |  |  |
| `FO.CHECKOUT.UNDO` | Huỷ trả phòng (mở lại phòng đã trả) | ✓ |  |  |  |  |  |  |  |  |
| `FO.GUEST.EDIT` | Sửa hồ sơ khách, VIP, danh sách đen | ✓ | ✓ |  |  |  |  | ✓ |  |  |
| `FO.GUEST.MERGE` | Gộp hồ sơ khách trùng | ✓ | ✓ |  |  |  |  |  |  |  |
| `FO.GUEST.PREF` | Ghi sở thích, dị ứng, ăn kiêng của khách (dùng chung toàn chuỗi, hiện khi đặt và nhận phòng) | ✓ | ✓ |  |  | ✓ | ✓ | ✓ |  |  |
| `FO.NA` | Chạy kiểm toán đêm (Night Audit) | ✓ | ✓ | ✓ |  |  |  |  |  |  |
| `FO.GUEST.PII` | Xem đầy đủ số CCCD, hộ chiếu trên hồ sơ khách (nơi khác chỉ hiện 4 số cuối) | ✓ |  |  |  |  |  |  |  |  |
| `FO.GUEST.EXPORT` | Xuất dữ liệu khách hàng loạt | ✓ |  |  |  |  |  |  |  |  |
| `FO.RESIDENCE` | Khai báo lưu trú với công an | ✓ | ✓ |  |  |  |  |  |  |  |
| `CH.POST` | Ghi phí vào folio, mở folio mới | ✓ | ✓ | ✓ |  | ✓ | ✓ |  |  |  |
| `CH.PAYMENT` | Thu tiền, đặt cọc, VietQR, khớp giao dịch ngân hàng | ✓ | ✓ | ✓ |  | ✓ | ✓ |  |  |  |
| `CH.VOID` | Huỷ dòng phí / dòng thanh toán trong ngày | ✓ | ✓ | ✓ |  |  |  |  |  |  |
| `CH.CARD.SETTLE` | Đối soát tiền thẻ, ví theo sao kê, ghi phí (MDR) | ✓ |  | ✓ |  |  |  |  |  |  |
| `CH.CHARGEBACK` | Lập hồ sơ chứng cứ khi khách khiếu nại giao dịch thẻ (chargeback) | ✓ |  | ✓ |  |  |  |  |  |  |
| `CH.REBATE` | Điều chỉnh giảm (rebate) sau kiểm toán đêm | ✓ |  | ✓ |  |  |  |  |  |  |
| `CH.FX.ADJUST` | Khép chênh lệch tỷ giá nhỏ trên folio ngoại tệ (lãi 515 / lỗ 635) | ✓ | ✓ | ✓ |  |  |  |  |  |  |
| `CH.TRANSFER` | Chuyển dòng sang folio khác | ✓ | ✓ | ✓ |  |  |  |  |  |  |
| `CH.CLOSE` | Đóng folio | ✓ | ✓ | ✓ |  | ✓ | ✓ |  |  |  |
| `CH.EINVOICE` | Xuất, gửi hoá đơn điện tử | ✓ | ✓ | ✓ |  | ✓ | ✓ |  |  |  |
| `CH.EINVOICE.ADJUST` | Thay thế, điều chỉnh hoá đơn điện tử | ✓ | ✓ | ✓ |  | ✓ | ✓ |  |  |  |
| `HK.STATUS` | Cập nhật trạng thái phòng (sạch, bẩn, kiểm) | ✓ | ✓ |  | ✓ |  |  |  |  |  |
| `HK.ASSIGN` | Phân công dọn phòng | ✓ | ✓ |  |  |  |  |  |  |  |
| `HK.OOO` | Khoá phòng hỏng (OOO / OOS) và trả lại | ✓ | ✓ |  |  |  |  |  |  |  |
| `HK.LINEN` | Giao nhận đồ vải với xưởng giặt (gửi, đếm nhận về), danh mục đồ vải | ✓ |  |  | ✓ |  |  |  |  |  |
| `HK.VALET` | Nhận đồ giặt của khách đang ở: kê từng món, tình trạng, ảnh món có vết / hỏng, giặt nhanh; xem hạn trả | ✓ | ✓ |  | ✓ |  |  |  |  |  |
| `HK.CHECKOUT.INSPECT` | Nhận yêu cầu kiểm phòng khi khách trả phòng: báo không dùng gì, hoặc ghi minibar / bồi thường kèm ảnh vào folio | ✓ |  |  | ✓ |  |  |  |  |  |
| `HK.SHIFTLOG` | Sổ giao ca: ghi việc bàn giao (khách VIP, folio dở, sự cố, kỹ thuật), đóng việc đã xử lý | ✓ | ✓ |  | ✓ |  | ✓ |  |  |  |
| `FA.CAPEX` | Dự án cải tạo: ngân sách, mốc thanh toán nhà thầu, phòng thi công / phòng sát công trình | ✓ |  | ✓ |  |  |  |  |  |  |
| `FA.CAPEX.CERTIFY` | Nghiệm thu mốc công trình (biên bản có chữ ký nhà thầu) để mở khoá thanh toán | ✓ |  |  |  |  |  |  |  |  |
| `IV.WATER.QC` | Kiểm tra chất lượng lô nước đóng chai (pH, TDS, tiệt trùng) trước khi giao | ✓ |  |  |  |  |  |  | ✓ |  |
| `POS.HACCP` | Sổ kiểm thực 3 bước và lưu mẫu thức ăn 24 giờ | ✓ |  |  |  |  | ✓ |  |  |  |
| `POS.FOODCOST` | Rà chênh lệch giá vốn món theo tuần (thực xuất so với định mức), giải trình | ✓ |  | ✓ |  |  | ✓ |  |  |  |
| `HK.MAINT` | Phiếu công việc kỹ thuật: báo hỏng, nhận việc, hoàn tất; điểm sức khoẻ thiết bị trọng yếu | ✓ |  |  | ✓ |  |  |  |  |  |
| `HK.INSPECT` | Kiểm tra PCCC, máy phát, hồ bơi: quét mã QR tại điểm, chụp ảnh, ghi số đo | ✓ | ✓ |  | ✓ |  |  |  |  |  |
| `HK.INSPECT.CONFIG` | Danh mục điểm kiểm tra, in tem QR, xem lịch sử và xử lý cảnh báo bỏ sót / bất thường | ✓ |  |  |  |  |  |  |  |  |
| `HK.ECO` | Ghi khách chọn dùng lại khăn / bỏ dọn phòng (sống xanh) | ✓ | ✓ |  | ✓ |  |  |  |  |  |
| `HK.UTILITY.ALERT` | Xử lý cảnh báo điện, nước, gas tăng bất thường (kiểm tra rò rỉ, ghi kết quả) | ✓ |  | ✓ | ✓ |  |  |  |  |  |
| `HK.LOSTFOUND` | Ghi nhận, trả đồ thất lạc | ✓ | ✓ |  | ✓ |  |  |  |  |  |
| `SM.AGENT` | Tạo, sửa đại lý / công ty | ✓ |  |  |  |  |  | ✓ |  |  |
| `SM.CONTRACT` | Hợp đồng, allotment | ✓ |  |  |  |  |  | ✓ |  |  |
| `SM.MEDIA` | Kho ảnh theo cơ sở / hạng phòng (ảnh đại diện, ảnh phòng, thực đơn spa, sơ đồ, bộ nhận diện): tải lên, xem | ✓ |  |  |  |  |  | ✓ |  |  |
| `SM.MEDIA.APPROVE` | Duyệt / từ chối ảnh trước khi dùng cho trang đặt phòng, báo giá | ✓ |  |  |  |  |  |  |  |  |
| `SM.ESG` | Báo cáo phát triển bền vững (ESG): nhựa tránh được, điện nước mỗi đêm khách, khách chọn sống xanh | ✓ |  |  |  |  |  | ✓ |  |  |
| `SM.CAMPAIGN` | Chiến dịch tiếp thị (mã UTM), chi phí quảng cáo, báo cáo lợi nhuận theo kênh | ✓ |  |  |  |  |  | ✓ |  |  |
| `SM.META` | Kênh meta-search (Google Hotel Ads, Tripadvisor): cách tính phí, nhập lượt bấm và chi phí, báo cáo tỷ lệ chi phí | ✓ |  |  |  |  |  | ✓ |  |  |
| `SM.RATE` | Mã giá, bảng giá, gói, dịch vụ đặc biệt | ✓ | ✓ |  |  |  |  | ✓ |  |  |
| `SM.EVENT` | Sự kiện MICE, BEO, giữ phòng đoàn | ✓ |  |  |  |  |  | ✓ |  |  |
| `SM.EVENT.TASK` | Đánh dấu xong việc BEO của bộ phận (bếp, kỹ thuật, dựng / dọn) | ✓ |  |  | ✓ |  | ✓ | ✓ |  |  |
| `SM.REVIEW` | Ghi nhận đánh giá trực tuyến (Google, OTA), soạn trả lời | ✓ | ✓ |  |  |  |  | ✓ |  |  |
| `SM.REVIEW.APPROVE` | Duyệt trả lời đánh giá điểm thấp hoặc có vấn đề an toàn, vệ sinh | ✓ |  |  |  |  |  |  |  |  |
| `SM.COMMISSION` | Tính, chi, huỷ hoa hồng đại lý | ✓ |  | ✓ |  |  |  |  |  |  |
| `POS.ORDER` | Mở bàn, gọi món, gửi bếp | ✓ | ✓ |  |  |  | ✓ |  |  |  |
| `POS.DISCOUNT` | Giảm giá hoá đơn | ✓ | ✓ |  |  |  | ✓ |  |  |  |
| `POS.VOID` | Huỷ món, huỷ hoá đơn | ✓ | ✓ |  |  |  | ✓ |  |  |  |
| `POS.REOPEN` | Mở lại hoá đơn đã thanh toán | ✓ |  |  |  |  |  |  |  |  |
| `POS.SPLIT` | Tách, gộp, chuyển bàn | ✓ | ✓ |  |  |  | ✓ |  |  |  |
| `POS.PAY` | Thanh toán, chuyển vào phòng | ✓ | ✓ |  |  |  | ✓ |  |  |  |
| `POS.VOUCHER` | Bán phiếu quà tặng | ✓ | ✓ |  |  | ✓ | ✓ |  |  |  |
| `POS.VOUCHER.VOID` | Huỷ phiếu quà tặng chưa dùng | ✓ |  |  |  |  |  |  |  |  |
| `POS.SHIFT` | Mở, đóng ca thu ngân | ✓ | ✓ | ✓ |  | ✓ | ✓ |  |  |  |
| `POS.MENU` | Điểm bán, thực đơn, giá món | ✓ |  |  |  |  |  |  |  |  |
| `SPA.BOOK` | Đặt lịch, cập nhật, hoàn tất liệu trình spa | ✓ | ✓ |  |  | ✓ |  |  |  |  |
| `SPA.CONFIG` | Dịch vụ, kỹ thuật viên, phòng trị liệu spa | ✓ |  |  |  |  |  |  |  |  |
| `SPA.COMMISSION` | Xem hoa hồng kỹ thuật viên spa | ✓ |  | ✓ |  |  |  |  |  |  |
| `GL.JV` | Lập chứng từ tay, bút toán mẫu | ✓ |  | ✓ |  |  |  |  |  |  |
| `GL.REVERSE` | Đảo chứng từ, huỷ phiếu thu công nợ (kèm quyền Thu công nợ) | ✓ |  | ✓ |  |  |  |  |  |  |
| `GL.OWNER` | Hợp đồng chủ sở hữu, hạn mức tự ở, quyết toán chia doanh thu | ✓ |  | ✓ |  |  |  |  |  |  |
| `GL.BANK.RECON` | Đối soát sao kê ngân hàng: nhập sao kê, khớp với sổ, giải trình khoản treo | ✓ |  | ✓ |  |  |  |  |  |  |
| `FIN.FEASIBILITY` | Mô phỏng khả thi mở cơ sở mới (hoà vốn, thu hồi vốn) từ số liệu chuẩn của chuỗi | ✓ |  | ✓ |  |  |  |  |  |  |
| `GL.BRANDFEE` | Quy tắc phí thương hiệu, tiếp thị chung, quản lý theo cơ sở; bảng kê phí tháng | ✓ |  | ✓ |  |  |  |  |  |  |
| `FIN.CASHFLOW` | Dự báo dòng tiền 13 tuần, đặt mức tiền tối thiểu phải giữ | ✓ |  | ✓ |  |  |  |  |  |  |
| `GL.LEASE` | Hợp đồng thuê mặt bằng, chỉ số điện nước, phân bổ chi phí nội bộ giữa các cơ sở | ✓ |  | ✓ |  |  |  |  |  |  |
| `GL.INTERCOMPANY` | Hoá đơn nội bộ xưởng nước, xưởng giặt cho cơ sở chị em: giá nội bộ, lập theo kỳ, phát hành, huỷ | ✓ |  | ✓ |  |  |  |  |  |  |
| `GL.COA` | Thêm tài khoản kế toán | ✓ |  | ✓ |  |  |  |  |  |  |
| `GL.PERIOD` | Khoá sổ kỳ kế toán | ✓ |  | ✓ |  |  |  |  |  |  |
| `GL.PERIOD.REOPEN` | Mở lại kỳ đã khoá |  |  |  |  |  |  |  |  |  |
| `AR.ACCOUNT` | Tài khoản công nợ phải thu | ✓ |  | ✓ |  |  |  | ✓ |  |  |
| `AR.PAYMENT` | Thu công nợ, đối trừ, bỏ đối trừ, nhận khoản thu ghi ở Kế toán | ✓ |  | ✓ |  |  |  |  |  |  |
| `AR.DUNNING` | Nhắc nợ đối tác theo mốc (sao kê T-3, T+1, T+15), xem khoá tín dụng | ✓ |  | ✓ |  |  |  |  |  |  |
| `SYS.SHADOW` | Xem kết quả chạy song song bộ tính giá / thuế mới với bộ đang dùng (chỉ quản trị hệ thống) |  |  |  |  |  |  |  |  |  |
| `AR.ALLOTMENT` | Chốt phòng mua đứt không dùng / thiếu cam kết của đại lý theo kỳ, chuyển công nợ đối tác; huỷ biên bản chốt | ✓ |  | ✓ |  |  |  |  |  |  |
| `AR.CREDIT.OVERRIDE` | Cho phép tạm vượt khoá tín dụng của đối tác quá hạn (chỉ quản trị hệ thống) |  |  |  |  |  |  |  |  |  |
| `GL.EXPORT` | Ánh xạ tài khoản và xuất chứng từ ghi sổ sang MISA / FAST | ✓ |  | ✓ |  |  |  |  |  |  |
| `AR.TRANSFER` | Chuyển folio sang công nợ (city ledger) | ✓ | ✓ | ✓ |  |  |  |  |  |  |
| `AP.VENDOR` | Nhà cung cấp | ✓ |  | ✓ |  |  |  |  |  |  |
| `AP.INVOICE` | Hoá đơn đầu vào | ✓ |  | ✓ |  |  |  |  |  |  |
| `AP.PAYMENT` | Thanh toán nhà cung cấp, đối trừ | ✓ |  | ✓ |  |  |  |  |  |  |
| `AP.MATCH.APPROVE` | Duyệt chênh lệch đối chiếu đơn mua / nhập kho / hoá đơn để được thanh toán | ✓ |  |  |  |  |  |  |  |  |
| `TAX.VAT` | Nộp tờ khai thuế GTGT | ✓ |  | ✓ |  |  |  |  |  |  |
| `TAX.AUDIT` | Gói đối chiếu thuế năm: doanh thu PMS, hoá đơn điện tử, tiền trả trước cuối năm; hoá đơn mua trả tiền mặt từ 5 triệu | ✓ |  | ✓ |  |  |  |  |  |  |
| `TAX.RULES` | Quy tắc thuế theo bộ phận: phí phục vụ, thuế TTĐB, cơ sở tính VAT, phí thu hộ, chi hộ và tài khoản hạch toán | ✓ |  | ✓ |  |  |  |  |  |  |
| `TAX.FCT` | Thuế nhà thầu nước ngoài: đánh dấu OTA nước ngoài, ghi hoá đơn hoa hồng, bảng kê tháng | ✓ |  | ✓ |  |  |  |  |  |  |
| `IV.ITEM` | Mặt hàng, kho | ✓ |  | ✓ |  |  |  |  | ✓ |  |
| `IV.DOC` | Nhập, xuất, chuyển kho, kiểm kê | ✓ |  | ✓ |  |  |  |  | ✓ |  |
| `IV.PRODUCTION.PEAK` | Cho chạy mẻ giặt / đóng chai vào giờ cao điểm giá điện (ghi lý do khẩn) | ✓ |  |  |  |  |  |  |  |  |
| `IV.PRODUCTION` | Ghi mẻ sản xuất xưởng giặt / nước đóng chai, theo dõi hiệu suất thành phẩm | ✓ |  |  | ✓ |  |  |  | ✓ |  |
| `IV.LAUNDRY` | Xưởng giặt 3 luồng (đồ vải nội bộ, đồ khách, khách sỉ): nhận, gắn mẻ, xong, giao, ký nhận khách sỉ, danh mục khách sỉ | ✓ |  |  | ✓ |  |  |  | ✓ |  |
| `IV.LAUNDRY.CLAIM` | Quyết định, tất toán khiếu nại đồ giặt (hỏng, thiếu, giao trễ) của khách sỉ / khách lưu trú | ✓ |  | ✓ |  |  |  |  |  |  |
| `IV.REORDER` | Đặt hệ số đệm theo mùa, ngày hàng đi đường cho điểm đặt hàng động | ✓ |  |  |  |  |  |  | ✓ |  |
| `IV.CONTAINER` | Sổ vỏ bình 20L ký quỹ: giao, nhận vỏ, mất vỏ theo từng nơi nhận | ✓ |  | ✓ |  |  |  |  | ✓ |  |
| `IV.WATER.TRACE` | Xưởng nước: nhật ký xử lý nước theo ca (RO, UV, ozone), truy xuất lô hai chiều | ✓ |  |  |  |  |  |  | ✓ |  |
| `IV.RECALL` | Thu hồi lô nước: khoá lô còn trong kho, lập danh sách nơi nhận phải thu hồi, ghi kết quả thu hồi | ✓ |  |  |  |  |  |  |  |  |
| `PC.FREIGHT` | Lô hàng ghép từ đất liền ra đảo: gom đơn mua, khai cước, phí cảng, cho tàu chạy (ghi hàng đi đường TK 151), dời giờ đến, báo cập cảng | ✓ |  | ✓ |  |  |  |  |  |  |
| `PC.FREIGHT.CLAIM` | Tất toán phiếu đòi tiền hàng thiếu, hỏng khi vận chuyển: trừ vào tiền phải trả, thu tiền, xoá (công ty chịu, ghi lý do) | ✓ |  | ✓ |  |  |  |  |  |  |
| `IV.PACKAGING` | Vỏ bao bì ký quỹ của nhà cung cấp (pallet, phuy, két, bình gas): khai loại vỏ, nhận kèm hàng, gửi trả về đất liền | ✓ |  | ✓ |  |  |  |  | ✓ |  |
| `IV.PACKAGING.SETTLE` | Ghi nhà cung cấp hoàn ký quỹ vỏ, vỏ không được nhận lại, vỏ mất tại cơ sở (ghi chi phí) | ✓ |  | ✓ |  |  |  |  |  |  |
| `PC.REQUEST` | Lập yêu cầu mua hàng | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| `PC.APPROVE` | Duyệt yêu cầu mua hàng | ✓ |  |  |  |  |  |  |  |  |
| `PC.ORDER` | Lập, huỷ đơn mua hàng | ✓ |  | ✓ |  |  |  |  |  |  |
| `PC.RECEIVE` | Nhận hàng theo đơn mua | ✓ |  | ✓ |  |  |  |  | ✓ |  |
| `PC.QUOTE` | Ghi, rút báo giá nhà cung cấp cho yêu cầu mua (quy tắc 3 báo giá) | ✓ |  | ✓ |  |  |  |  |  |  |
| `PC.SOLE_SOURCE` | Đề nghị ngoại lệ mua một nguồn khi không đủ báo giá | ✓ |  | ✓ |  |  |  |  |  |  |
| `PC.SOLE_SOURCE.APPROVE` | Duyệt ngoại lệ mua một nguồn (chỉ quản trị hệ thống) |  |  |  |  |  |  |  |  |  |
| `FIN.BUDGET` | Ngân sách mua hàng theo bộ phận: đặt ngân sách tháng / quý, xem đã ghi sổ, đã cam kết, còn lại | ✓ |  | ✓ |  |  |  |  |  |  |
| `FIN.BUDGET.OVERRIDE` | Duyệt yêu cầu mua, đơn mua vượt ngân sách bộ phận (ban giám đốc) | ✓ |  |  |  |  |  |  |  |  |
| `FA.ASSET` | Ghi tăng, sửa, thanh lý tài sản | ✓ |  | ✓ |  |  |  |  |  |  |
| `FA.DEPRECIATION` | Chạy, huỷ khấu hao và phân bổ | ✓ |  | ✓ |  |  |  |  |  |  |
| `FA.TRANSFER` | Điều chuyển tài sản giữa các cơ sở | ✓ |  | ✓ |  |  |  |  |  |  |
| `HR.EMPLOYEE` | Hồ sơ nhân viên | ✓ |  |  |  |  |  |  |  | ✓ |
| `HR.CONTRACT` | Hợp đồng lao động | ✓ |  |  |  |  |  |  |  | ✓ |
| `HR.ROSTER` | Ca làm việc, xếp lịch | ✓ |  |  |  |  |  |  |  | ✓ |
| `HR.ATTENDANCE` | Sửa chấm công | ✓ |  |  |  |  |  |  |  | ✓ |
| `HR.LEAVE.APPROVE` | Duyệt nghỉ phép | ✓ |  |  |  |  |  |  |  | ✓ |
| `HR.TIMESHEET` | Khoá bảng công tháng | ✓ |  |  |  |  |  |  |  | ✓ |
| `HR.TIMESHEET.UNLOCK` | Mở khoá bảng công | ✓ |  |  |  |  |  |  |  |  |
| `HR.SOP.CERTIFY` | Cấp / thu hồi chứng chỉ SOP (Night Audit, thu ngân, duyệt giá dưới sàn) | ✓ |  |  |  |  |  |  |  |  |
| `HR.KEYROLE` | Vị trí then chốt: người phụ trách, người dự phòng đã đào tạo, cảnh báo thiếu dự phòng | ✓ |  |  |  |  |  |  |  | ✓ |
| `HR.ACTING` | Giao quyền thay có thời hạn (tự thu hồi khi hết hạn), thu hồi sớm | ✓ |  |  |  |  |  |  |  |  |
| `SM.GROUP.FOC` | Cho phòng-đêm miễn phí (FOC) của đoàn theo hợp đồng đại lý, thu hồi khi đoàn giảm phòng | ✓ |  |  |  |  |  | ✓ |  |  |
| `SM.ATTRITION` | Điều khoản hụt phòng / ăn uống của đoàn, sự kiện (cam kết, % được hụt, giá phạt, mốc soát T-30 / T-14 / T-7), soát ngay | ✓ |  |  |  |  |  | ✓ |  |  |
| `SM.ECONTRACT` | Hợp đồng điện tử với đại lý, công ty, nhà cung cấp: lập, gửi, tải bản đối tác đã ký số | ✓ |  |  |  |  |  | ✓ |  |  |
| `SM.ECONTRACT.SIGN` | Tải bản hợp đồng điện tử đã ký số phía công ty (người đại diện / được uỷ quyền ký), huỷ hợp đồng điện tử | ✓ |  |  |  |  |  |  |  |  |
| `SM.REBATE` | Bậc thưởng sản lượng năm của hợp đồng đại lý, xem sản lượng phòng-đêm, trích trước thưởng (Nợ 521 / Có 3388) | ✓ |  | ✓ |  |  |  |  |  |  |
| `HK.SPARES` | Phụ tùng thiết yếu theo thiết bị (mức tồn tối thiểu), nhà cung cấp bảo hành và thời gian phản hồi | ✓ |  |  | ✓ |  |  |  | ✓ |  |
| `HR.LABOR.FORECAST` | Dự báo số người cần theo bộ phận 14 ngày tới, so với lịch phân ca | ✓ |  |  |  |  |  |  |  | ✓ |
| `HR.HEADCOUNT` | Định biên theo bộ phận, cảnh báo hợp đồng sắp hết hạn, BHXH | ✓ |  |  |  |  |  |  |  | ✓ |
| `HR.KPI` | Bảng KPI tháng theo bộ phận: xem, chốt để tính thưởng, huỷ chốt | ✓ |  |  |  |  |  |  |  | ✓ |
| `HR.SC` | Tính quỹ phí phục vụ (SC) | ✓ |  |  |  |  |  |  |  |  |
| `HR.SC.APPROVE` | Duyệt chia quỹ SC (ghi sổ) | ✓ |  |  |  |  |  |  |  |  |
| `PAY.COMPUTE` | Lập bảng lương, nhập thưởng | ✓ |  | ✓ |  |  |  |  |  | ✓ |
| `PAY.APPROVE` | Duyệt, chi, huỷ bảng lương | ✓ |  | ✓ |  |  |  |  |  |  |
| `PAY.SETTINGS` | Tham số lương, thuế, bảo hiểm | ✓ |  | ✓ |  |  |  |  |  |  |
| `SYS.USER` | Tài khoản, chức danh, khoá / mở tài khoản |  |  |  |  |  |  |  |  |  |
| `SYS.CONFIG` | Cấu hình toàn bộ (gồm mọi nhóm cấu hình bên dưới) | ✓ |  |  |  |  |  |  |  |  |
| `SYS.CONFIG.COMPANY` | Cấu hình công ty, cơ sở, thuế, phí phục vụ, ký hiệu hoá đơn điện tử | ✓ |  | ✓ |  |  |  |  |  |  |
| `SYS.CONFIG.ROOM` | Cấu hình hạng phòng, phòng | ✓ |  |  |  |  |  |  |  |  |
| `SYS.CONFIG.SALES` | Cấu hình nguồn khách, phân khúc thị trường | ✓ |  |  |  |  |  | ✓ |  |  |
| `SYS.CONFIG.FX` | Nhập tỷ giá ngoại tệ | ✓ |  | ✓ |  |  |  |  |  |  |
| `SYS.CONFIG.MSG` | Mẫu tin nhắn, email gửi khách | ✓ |  |  |  |  |  | ✓ |  |  |
| `SYS.AUDIT.EXCEPTION` | Xem và giải trình ngoại lệ kiểm soát sau Night Audit (giá 0, nợ sau trả phòng, chia nhỏ giảm trừ) | ✓ |  | ✓ |  |  |  |  |  |  |
| `SYS.LOCKDOWN` | Khoá khẩn cấp toàn hệ thống khi có sự cố an ninh mạng (chỉ quản trị hệ thống) |  |  |  |  |  |  |  |  |  |
| `SYS.SESSION` | Xem và thu hồi phiên đăng nhập trên thiết bị của nhân viên (máy mất, nghỉ việc) | ✓ |  |  |  |  |  |  |  |  |
| `SYS.SECURITY` | Xem và xử lý cảnh báo bất thường (đăng nhập lạ, huỷ / hoàn dồn dập, xuất dữ liệu ngoài giờ) | ✓ |  |  |  |  |  |  |  |  |
| `SYS.ANNOUNCE` | Phát thông báo ra loa theo bộ phận: gõ nội dung, hẹn giờ, đọc lặp, khẩn; xem nhật ký loa đã nhận | ✓ | ✓ |  |  |  |  |  |  |  |
| `SYS.SPEAKER` | Ghép, sửa, thu hồi máy loa thông báo; bật tắt đọc tự động việc mới theo từng loại | ✓ |  |  |  |  |  |  |  |  |
| `SYS.PRIVACY.REQUEST` | Ghi nhận và xử lý yêu cầu của khách về dữ liệu cá nhân (xoá, xem, rút đồng ý) trong 72 giờ | ✓ |  |  |  |  |  |  |  |  |
| `BI.BRIEFING` | Bản tin điều hành buổi sáng toàn chuỗi; đặt chỉ tiêu doanh thu tháng | ✓ |  | ✓ |  |  |  |  |  |  |
| `BI.EXPLORE` | Bảng điều hành nhiều chiều: chuỗi, pháp nhân, cơ sở, trung tâm lợi nhuận, kênh (số tổng hợp, không dữ liệu khách) | ✓ |  | ✓ |  |  |  |  |  |  |
| `SYS.COMPLIANCE` | Giấy phép (PCCC, ANTT, ATTP, nước), bảo hiểm, hợp đồng bảo trì và cảnh báo sắp hết hạn | ✓ |  | ✓ |  |  |  |  |  |  |
| `SYS.AI.APPROVE` | Duyệt thao tác trợ lý AI xin làm (ghi, sửa tiền, đổi giá, huỷ, xuất dữ liệu) | ✓ |  |  |  |  |  |  |  |  |
| `SYS.PRIVACY` | Ẩn danh dữ liệu khách (luật bảo vệ dữ liệu cá nhân) | ✓ |  |  |  |  |  |  |  |  |
| `TAX.CALENDAR` | Lịch nộp thuế, BHXH, báo cáo tài chính của pháp nhân: hoàn tất kỳ phải ghi số biên nhận, sửa hạn khi luật đổi | ✓ |  | ✓ |  |  |  |  |  |  |
| `SM.LOYALTY` | Chương trình điểm thưởng: tỷ lệ tích theo bộ phận của cơ sở, tra ví điểm của khách | ✓ |  |  |  |  |  |  |  |  |
| `FIN.LOYALTY` | Nợ phải trả điểm thưởng, bù trừ điểm giữa các cơ sở, ghi sổ tích điểm | ✓ |  | ✓ |  |  |  |  |  |  |
| `LOY.VELOCITY` | Duyệt điểm thưởng bị giữ vì vượt trần tích điểm trong ngày; cho dùng điểm vượt trần ngày | ✓ |  |  |  |  |  |  |  |  |
| `SYS.INTEGRATION` | Bảng sức khoẻ kết nối (hoá đơn điện tử, webhook, VietQR, khoá, tạm trú, OTA): chạy lại hàng đợi, xử lý sự cố | ✓ |  |  |  |  |  |  |  |  |
| `SEC.LIABILITY.READ` | Xem toàn văn hồ sơ sự cố khách đã niêm phong (y tế, nhân chứng, camera, tệp đính kèm); mỗi lần xem ghi nhật ký | ✓ |  |  |  |  |  |  |  |  |
| `SM.AFFILIATE` | Cộng tác viên giới thiệu khách: khai báo, mã giới thiệu, tỷ lệ hoa hồng | ✓ |  |  |  |  |  | ✓ |  |  |
| `PC.PRICE.CEILING` | Giá trần mua theo hợp đồng / bảng giá nhà cung cấp | ✓ |  | ✓ |  |  |  |  |  |  |
| `PC.PRICE.OVERRIDE` | Duyệt giá mua vượt trần hoặc tăng bất thường so với bình quân 90 ngày (quản trị hệ thống, kế toán trưởng) |  |  |  |  |  |  |  |  |  |
| `GL.YEAR.CLOSE` | Khoá sổ năm tài chính, chốt số dư đầu năm sau (quản trị hệ thống, kế toán trưởng) |  |  |  |  |  |  |  |  |  |
| `HK.ENV` | Môi trường: nhật ký trạm xử lý nước thải (lưu lượng, pH, COD, TSS, hoá chất), xử lý vượt chuẩn, chứng từ chất thải nguy hại | ✓ |  |  |  |  |  |  |  |  |
| `HR.TIP` | Ghi tip điện tử của khách (thẻ, VietQR, chuyển khoản) vào quỹ tip; huỷ dòng chưa chia | ✓ |  | ✓ |  |  |  |  |  |  |
| `IV.REBALANCE` | Đề xuất, xác nhận điều chuyển hàng giữa các cơ sở cùng cụm trước khi mua ngoài; mua ngoài khi cụm còn hàng (ghi lý do) | ✓ |  | ✓ |  |  |  |  | ✓ |  |
| `AR.FX` | Công nợ ngoại tệ: chuyển hoá đơn công nợ sang ngoại tệ, xem đánh giá lại tỷ giá cuối kỳ (lãi lỗ tỷ giá khi thu tự ghi) | ✓ |  | ✓ |  |  |  |  |  |  |
| `SM.REVIEW.RECOVERY` | Khôi phục khách đánh giá thấp: nhận cảnh báo 30 phút, ghi đã liên hệ, đã xử lý | ✓ | ✓ |  |  |  |  | ✓ |  |  |
| `POS.PACKAGE.REDEEM` | Ghi đã phục vụ quyền dùng trong gói của khách ở cơ sở anh em (spa, ăn uống, đưa đón) | ✓ | ✓ |  |  | ✓ | ✓ |  |  |  |
| `SYS.FINOPS` | Chi phí hạ tầng: nhập hoá đơn máy chủ, lưu trữ; xem dung lượng, chi phí mỗi phòng; chạy nén ảnh, chuyển kho lạnh |  |  |  |  |  |  |  |  |  |
| `SYS.MAINTENANCE` | Lên lịch bảo trì: báo trước 30 phút, trong giờ bảo trì mọi người chỉ xem được; kết thúc sớm, gia hạn, huỷ |  |  |  |  |  |  |  |  |  |
| `PC.SPEC` | Danh mục quy chuẩn thương hiệu: thêm, sửa (phiên bản mới), ngừng quy chuẩn đồ vải, nội thất, vật liệu, thiết bị, cây cảnh; gắn mặt hàng kho với quy chuẩn |  |  |  |  |  |  |  |  |  |
| `PC.SPEC.WAIVE` | Duyệt yêu cầu mua cho dự án cải tạo có mặt hàng lệch quy chuẩn thương hiệu |  |  |  |  |  |  |  |  |  |
| `RM.SEGMENT` | Lợi nhuận góp theo phân khúc khách: doanh thu phòng trừ khuyến mãi, hoa hồng, chi phí biến đổi mỗi đêm phòng | ✓ |  | ✓ |  |  |  | ✓ |  |  |
| `HK.LOSTFOUND.SAFE` | Đồ thất lạc giá trị cao: niêm phong cất két, mở niêm phong, trả khách / gửi chuyển phát có đối chiếu giấy tờ | ✓ | ✓ |  |  |  |  |  |  |  |
| `FIN.VOUCHER` | Phiếu quà tặng: xem nợ phiếu, phiếu hết hạn đã ghi nhận thu nhập; khôi phục phiếu hết hạn (đảo bút toán thu nhập) | ✓ |  | ✓ |  |  |  |  |  |  |
| `FIN.WORKING_CAPITAL` | Vốn lưu động theo pháp nhân: số ngày thu tiền (DSO), tồn kho (DIO), trả tiền (DPO), chu kỳ tiền mặt (CCC), cảnh báo | ✓ |  | ✓ |  |  |  |  |  |  |
| `GOV.RISK` | Sổ rủi ro doanh nghiệp và bản đồ nhiệt (khả năng × ảnh hưởng) theo cơ sở, pháp nhân | ✓ |  | ✓ |  |  |  |  |  |  |
| `GOV.RISK.EDIT` | Ghi rủi ro nhập tay, rà soát, đóng rủi ro | ✓ |  |  |  |  |  |  |  |  |
| `FIN.PROFIT_SHARE` | Chia lợi nhuận hợp đồng BCC / liên doanh / quản lý: xem hợp đồng, thác chia tạm tính (doanh thu → GOP → phí quản lý → quỹ FF&E → phần các bên), bảng chia đã chốt | ✓ |  | ✓ |  |  |  |  |  |  |
| `FIN.PROFIT_SHARE.EDIT` | Lập, kết thúc hợp đồng chia lợi nhuận; chốt bảng chia kỳ đã khoá sổ, huỷ bảng chia có lý do |  |  | ✓ |  |  |  |  |  |  |
| `HK.LOCK` | Khoá cửa thông minh: khai khoá theo phòng, nhập pin / tín hiệu, xử lý xong lỗi khoá để phòng được xếp lại | ✓ |  |  | ✓ |  |  |  |  |  |
| `HK.ROOMCHECK` | Kiểm tra phòng trước khi dọn: chụp ảnh, quay video ngay trên trang; báo lỗi phòng bằng ảnh (tự mở phiếu kỹ thuật); xem ảnh, video của phòng | ✓ |  |  | ✓ |  |  |  |  |  |
| `HK.ROOMCHECK.CONFIG` | Cài đặt kiểm tra phòng trước khi dọn (tắt, tuỳ chọn, bắt buộc với phòng vừa trả) và số ngày giữ video | ✓ |  |  |  |  |  |  |  |  |
| `TAX.PROVISION` | Dự phòng thuế: GTGT phải nộp từng kỳ, TNDN tạm tính luỹ kế, khoản điều chỉnh chi phí không được trừ, giữ tiền nộp thuế trong dòng tiền 13 tuần | ✓ |  | ✓ |  |  |  |  |  |  |
| `PROP.READINESS` | Danh mục sẵn sàng khai trương cơ sở mới: đánh dấu xong kèm bằng chứng (giấy phép, PCCC, ANTT, VSATTP, chạy thử PMS / OTA / VietQR); quản trị toàn chuỗi ký | ✓ |  | ✓ |  |  |  |  |  | ✓ |
| `RM.RAMP` | Mở bán dần sau khai trương: giai đoạn phần trăm phòng được bán mỗi đêm (30% → 60% → 100%) | ✓ |  |  |  |  |  |  |  |  |
| `HR.PREOPENING` | Kế hoạch tuyển dụng trước khai trương theo bộ phận và mốc cần đủ người | ✓ |  |  |  |  |  |  |  | ✓ |
| `FA.CAPEX.RETENTION` | Trả tiền giữ lại bảo hành công trình cho nhà thầu (qua hạn bảo hành, không còn lỗi mở) | ✓ |  | ✓ |  |  |  |  |  |  |
| `FO.INBOX` | Hộp thư khách: đọc, trả lời tin Zalo OA / WhatsApp / chat web, gắn hồ sơ khách, xem phòng trống | ✓ | ✓ |  |  |  |  | ✓ |  |  |
| `FO.SOFTHOLD` | Giữ phòng 15 phút kèm mã VietQR đặt cọc, nhả phòng giữ sớm | ✓ | ✓ |  |  |  |  | ✓ |  |  |
| `FO.PREARRIVAL` | Nhận phòng trước: gửi lại liên kết, xem khách tự khai giấy tờ, giờ đến, xe đón, spa | ✓ | ✓ |  |  |  |  |  |  |  |
| `SM.WINBACK` | Mời khách cũ quay lại đặt trực tiếp: bật chương trình, chọn khuyến mãi, xem tỉ lệ đổi mã | ✓ |  |  |  |  |  | ✓ |  |  |
| `HSE.CERT` | Giấy khám sức khoẻ, thẻ tập huấn an toàn thực phẩm, chứng chỉ PCCC / cứu hộ / sơ cứu của nhân viên; cảnh báo trước khi hết hạn | ✓ |  |  |  |  |  |  |  | ✓ |
| `HSE.SAFETY` | Người trực an toàn theo ca (PCCC, cứu hộ, sơ cứu): số người có chứng chỉ mỗi ca, sổ diễn tập | ✓ |  |  |  |  |  |  |  | ✓ |
| `HSE.CHEM` | Phiếu an toàn hoá chất (SDS) và cấp phát đồ bảo hộ cho nhân viên giặt là, buồng phòng, kỹ thuật, xưởng nước | ✓ |  |  | ✓ |  |  |  | ✓ |  |
| `HSE.INCIDENT` | Sổ tai nạn lao động và sự cố suýt xảy ra: điều tra nguyên nhân gốc, hành động khắc phục, việc theo quy định, báo cáo 6 tháng / năm | ✓ |  |  |  |  |  |  |  | ✓ |
| `AI.OCR` | Đọc CCCD / hộ chiếu / thị thực bằng AI khi máy không đọc được mã QR / MRZ (gửi ảnh cho nhà cung cấp AI, cần khách đồng ý, không lưu ảnh) | ✓ | ✓ |  |  |  |  |  |  |  |
| `AI.SETTINGS` | Cài đặt AI theo cơ sở: bật tắt từng tính năng, giới hạn token mỗi ngày, tắt khẩn cấp; xem mức dùng | ✓ |  |  |  |  |  |  |  |  |
| `AI.COPILOT` | Trợ lý AI điều hành (Ctrl+J): hỏi số liệu bằng tiếng Việt; AI chỉ đọc dữ liệu tài khoản được xem, gửi số liệu cho nhà cung cấp AI, tên khách rút thành chữ cái đầu | ✓ |  | ✓ |  |  |  |  |  |  |
