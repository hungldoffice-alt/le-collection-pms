# Mục lục kiểm định 180 phase gia cố (Phase 1–180, 45 phần)

Tài liệu này gom toàn bộ 180 phase của chương trình gia cố (đặc tả ngoài, 12/12/2026; 45 phần, mỗi phần 4 phase) thành 5 trụ cột để chủ đầu tư, kiểm toán và đội vận hành tra nhanh: mỗi phase làm gì, thuộc phần nào, nằm ở PR nào, kiểm chứng bằng gì. Chi tiết cơ chế từng kiểm soát xem `docs/SIGNOFF_PHASE_1_20.md` (ma trận kiểm soát, mục "Đã có sẵn", "Không làm") và tài liệu riêng của từng phân hệ trong `docs/`. Bản 100 phase cũ (`docs/MASTER_100_PHASE_AUDIT_INDEX.md`) giữ làm lịch sử; tệp này là bản được cập nhật.

Quy ước trạng thái: **Đã gộp** = đã trên `main`; **Chờ gộp** = PR mở, gộp theo đúng thứ tự số trong tiêu đề PR ("[n] gộp sau #x"). Một kiểm soát chỉ ghi Đạt khi có test tự động, ràng buộc CSDL hoặc build.

## Tổng quan theo trụ cột

| Trụ cột | Số phase | Phase |
|---|---|---|
| Kiến trúc kỹ thuật | 27 | 4, 8, 12, 15, 16, 20, 24, 28, 36, 40, 52, 60, 72, 79, 80, 81, 84, 88, 100, 104, 108, 128, 132, 144, 145, 179, 180 |
| Tài chính và thuế | 46 | 2, 5, 10, 13, 17, 18, 21, 34, 38, 48, 49, 57, 58, 59, 61, 63, 78, 89, 91, 93, 94, 96, 102, 106, 109, 111, 120, 122, 127, 129, 131, 134, 135, 136, 141, 146, 148, 150, 152, 153, 155, 156, 161, 168, 174, 178 |
| Vận hành nhiều cơ sở | 54 | 7, 9, 11, 14, 22, 30, 31, 33, 35, 37, 41, 42, 43, 45, 46, 50, 55, 65, 74, 77, 83, 85, 86, 87, 90, 98, 99, 101, 105, 110, 112, 114, 116, 117, 118, 119, 121, 124, 125, 130, 137, 140, 142, 143, 149, 151, 154, 158, 164, 165, 166, 170, 176, 177 |
| Tích hợp ERP (kho, tài sản, nhân sự, mua hàng) | 30 | 25, 26, 29, 44, 47, 51, 53, 54, 56, 66, 69, 70, 71, 73, 75, 82, 92, 95, 103, 107, 113, 115, 126, 138, 139, 147, 159, 163, 171, 173 |
| Quản trị bảo mật | 23 | 1, 3, 6, 19, 23, 27, 32, 39, 62, 64, 67, 68, 76, 97, 123, 133, 157, 160, 162, 167, 169, 172, 175 |
| **Cộng** | **180** | |

## 45 phần và PR

| Phần | Phase | PR | Trạng thái |
|---|---|---|---|
| 1 | 1–4 | #79 | Đã gộp |
| 2 | 5–8 | #80 | Đã gộp |
| 3 | 9–12 | #81 | Đã gộp |
| 4 | 13–16 | #82 | Đã gộp |
| 5 | 17–20 | #84 | Đã gộp |
| 6 | 21–24 | #85 | Đã gộp |
| 7 | 25–28 | #86 | Đã gộp |
| 8 | 29–32 | #87 | Đã gộp |
| 9 | 33–36 | #88 | Đã gộp |
| 10 | 37–40 | #89 | Đã gộp |
| 11 | 41–44 | #93 | Đã gộp |
| 12 | 45–48 | #94 | Đã gộp |
| 13 | 49–52 | #95 | Đã gộp |
| 14 | 53–56 | #96 | Đã gộp |
| 15 | 57–60 | #97 | Đã gộp |
| 16 | 61–64 | #98 | Đã gộp |
| 17 | 65–68 | #99 | Đã gộp |
| 18 | 69–72 | #100 | Đã gộp |
| 19 | 73–76 | #101 | Đã gộp |
| 20 | 77–80 | #102 | Đã gộp |
| 21 | 81–84 | #103 | Đã gộp |
| 22 | 85–88 | #104 | Đã gộp |
| 23 | 89–92 | #105 | Đã gộp |
| 24 | 93–96 | #106 | Đã gộp |
| 25 | 97–100 | #107 | Đã gộp |
| 26 | 101–104 | #108 | Đã gộp |
| 27 | 105–108 | #109 | Đã gộp |
| 28 | 109–112 | #111 | Đã gộp |
| 29 | 113–116 | #112 | Đã gộp |
| 30 | 117–120 | #113 | Đã gộp |
| 31 | 121–124 | #114 | Đã gộp |
| 32 | 125–128 | #115 | Đã gộp |
| 33 | 129–132 | #116 | Đã gộp |
| 34 | 133–136 | #117 | Đã gộp |
| 35 | 137–140 | #118 | Đã gộp |
| 36 | 141–144 | #119 | Đã gộp |
| 37 | 145–148 | #120 | Đã gộp |
| 38 | 149–152 | #121 | Đã gộp |
| 39 | 153–156 | #122 | Đã gộp |
| 40 | 157–160 | #123 | Đã gộp |
| 41 | 161–164 | #124 | Đã gộp |
| 42 | 165–168 | #127 | Chờ gộp |
| 43 | 169–172 | #128 | Chờ gộp |
| 44 | 173–176 | #130 | Chờ gộp |
| 45 | 177–180 | PR này | Chờ gộp |

## Kiến trúc kỹ thuật

| Phase | Phần | Kiểm soát chính | PR | Trạng thái | Kiểm chứng |
|---|---|---|---|---|---|
| 4 | 1 | Chỉ mục tra cứu đặt phòng, quét CCCD chắc chắn | #79 | Đã gộp | vitest id-scan |
| 8 | 2 | Bộ test hồi quy cho 1–7 | #80 | Đã gộp | các file trên |
| 12 | 3 | Health check, sao lưu có sha256 và thử khôi phục | #81 | Đã gộp | hardening-4.spec, script |
| 15 | 4 | Chống bấm hai lần, khoá máy bỏ không | #82 | Đã gộp | hardening-5.spec |
| 16 | 4 | Kiểm tra trước go-live | #82 | Đã gộp | chạy trên CSDL test |
| 20 | 5 | Night Audit không chạy trùng, chạy lại an toàn | #84 | Đã gộp | hardening-6.spec, night-audit.spec |
| 24 | 6 | CI: migration không phá dữ liệu, không sửa migration cũ, schema khớp; kiểm kiểu; test từng bộ; build api + web / Thử tải đồng thời: đọc sơ đồ phòng, tạo đặt phòng, ghi folio | #85 | Đã gộp | 100 lượt đọc p95 51 ms, không 5xx / deadlock; chạy script trên máy dev |
| 28 | 7 | Bản dự phòng lễ tân khi PMS ngừng / Quy trình khôi phục sau sự cố | #86 | Đã gộp | hardening-8.spec; tài liệu; diễn tập khôi phục 12/12 (0 lỗi) |
| 36 | 9 | WebSocket không nhân đôi, không rò khi mở cả ca / Không mất dữ liệu đang nhập | #88 | Đã gộp | CI; 246 tệp, 0 lỗi; tsc, next build |
| 40 | 10 | Tài liệu bàn giao | #89 | Đã gộp | đọc duyệt |
| 52 | 13 | Tách việc nặng khỏi API lễ tân / Realtime nhiều bản sao | #95 | Đã gộp | build; hardening-14.spec (chế độ trong tiến trình), build |
| 60 | 15 | Khôi phục theo thời điểm (PITR) | #97 | Đã gộp | diễn tập khôi phục PG16 tới thời điểm đích (dòng sau mốc bị loại), bash -n |
| 72 | 18 | Dọn mã, phụ thuộc, chỉ mục / Thẻ thao tác nhanh | #100 | Đã gộp | CI, check-migrations.mjs; tài liệu |
| 79 | 20 | Tắt máy êm / Migration không khoá bảng | #102 | Đã gộp | CI; thử với migration vi phạm (3 lỗi); jest hardening-21 P79; docker compose config |
| 80 | 20 | Kiểm tra kiến trúc tự động / Hiến chương kiến trúc | #102 | Đã gộp | jest architecture 4/4 (CI); tài liệu |
| 81 | 21 | Giới hạn kết nối CSDL / Giám sát sức khoẻ máy chủ / Xoay vòng nhật ký, dọn tệp tạm | #103 | Đã gộp | docker compose config; jest hardening-22 P81 |
| 84 | 21 | Bản in cho khách vi / en / Chặn chữ gõ cứng trong bản in cho khách | #103 | Đã gộp | CI; thử chèn chữ cứng (bị chặn); en |
| 88 | 22 | E2E 5 luồng doanh thu / Bản build API khởi động được | #104 | Đã gộp | CI e2e; npx playwright test 5/5; CI e2e |
| 100 | 25 | Biến môi trường khớp .env.example (CI); mục lục kiểm định 100 phase | #107 | Đã gộp | check-env-example |
| 104 | 26 | Chạy song song bộ tính giá / thuế mới, ghi chênh lệch, không ảnh hưởng người dùng | #108 | Đã gộp | hardening-27 |
| 108 | 27 | Bản sao CSDL ở vùng dự phòng, đồng bộ ảnh, thăng cấp có xác nhận, theo dõi độ trễ so RPO 5 phút / RTO 15 phút | #109 | Đã gộp | hardening-28, DR_MULTI_REGION.md |
| 128 | 32 | Doanh thu nhiều chiều: toàn chuỗi → pháp nhân → cơ sở → trung tâm lợi nhuận → kênh, loại doanh thu nội bộ khi cộng lên; giao dịch chỉ đọc có giới hạn thời gian; không có dữ liệu khách; tải Excel / CSV | #115 | Đã gộp | hardening-33, vitest phase-125-128 |
| 132 | 33 | Bảng sức khoẻ kết nối (hoá đơn điện tử, webhook, VietQR, khoá, khai báo lưu trú, OTA chỉ đọc): trễ, lỗi, lần được gần nhất; trễ quá 5 phút tự chạy lại hàng đợi có giới hạn; ngừng quá 30 phút báo quản trị chuỗi một lần | #116 | Đã gộp | hardening-34, vitest phase-129-132 |
| 144 | 36 | Vòng đời tệp: nén ảnh kiểm tra / QA cũ, chép nguyên vẹn hồ sơ pháp lý cũ sang kho lạnh có kiểm SHA-256, đọc tự theo tầng; chi phí hạ tầng theo tháng chia cho cơ sở theo dung lượng và số phòng, chi phí mỗi phòng, chốt số theo tháng, không sửa / xoá | #119 | Đã gộp | hardening-37, vitest phase-141-144 |
| 145 | 37 | Lịch bảo trì: báo trước 30 phút bằng băng đếm ngược trên mọi trang; trong giờ bảo trì API trả 503 MAINTENANCE_READ_ONLY cho thao tác ghi, xem / đăng nhập vẫn chạy; khẩn cấp phải có lý do; kết thúc sớm, gia hạn tối đa 12 giờ, huỷ có lý do; bản đã kết thúc bị khoá | #120 | Đã gộp | hardening-38, vitest phase-145-148 |
| 179 | 45 | Bộ kiểm tra chịu lỗi: Redis rớt (giới hạn tần suất trong bộ nhớ, khoá việc nền qua bảng thuê khoá CSDL, giữ phòng tra lại CSDL, không treo chờ), webhook ngân hàng gửi dồn trùng (đúng một khoản thu), chốt folio / trả phòng song song với ghi tiền (trigger chặn ghi vào folio đã đóng, khoá dòng), huỷ / giảm trừ đồng thời, sao lưu khôi phục và soát toàn vẹn sau khôi phục | PR này | Chờ gộp | hardening-47 |
| 180 | 45 | Mục lục kiểm định 180 phase / 45 phần, .env.example khớp mã, kiểm chứng toàn bộ kho mã (prisma validate, kiểm kiểu, lint, test, build api + web, E2E) | PR này | Chờ gộp | kịch bản CI, toàn bộ bộ test |

## Tài chính và thuế

| Phase | Phần | Kiểm soát chính | PR | Trạng thái | Kiểm chứng |
|---|---|---|---|---|---|
| 2 | 1 | Dòng folio, khoản thu đã chốt NA không sửa / xoá / ADR không bị phòng 0đ kéo xuống / Không bán trùng phòng cuối | #79 | Đã gộp | hardening-2.spec; hardening-2.spec (5 song song → 1); night-audit.spec |
| 5 | 2 | Webhook chuyển khoản: chữ ký, không ghi trùng, báo lệch tiền | #80 | Đã gộp | payments.spec, hardening-3.spec |
| 10 | 3 | Ca thu ngân đã đóng không sửa được; lệch quỹ phải ghi chú / Huỷ, giảm trừ, hoàn tiền mặt, giảm giá bill có lý do ≥ 10 ký tự | #81 | Đã gộp | hardening-4.spec; hardening-4.spec, cashier.spec |
| 13 | 4 | OTA thu hộ vào folio riêng | #82 | Đã gộp | hardening-5.spec |
| 17 | 5 | Giá dưới sàn cần quản lý duyệt + lý do / Báo cáo ngoại lệ giá và số khách | #84 | Đã gộp | hardening-6.spec |
| 18 | 5 | Kỳ đã khoá sổ không ghi thêm vào folio / Tình trạng hoá đơn điện tử của folio, không xuất trùng / Tổng hợp doanh thu theo thuế suất | #84 | Đã gộp | hardening-6.spec; hardening-6.spec, einvoice.spec |
| 21 | 6 | Đối tác có hạn mức còn hoá đơn quá hạn thì không chuyển thêm công nợ / Hoa hồng chỉ tính khi khách đã trả phòng, folio đóng và công nợ đã thu đủ; tính trên tiền phòng chưa SC / VAT | #85 | Đã gộp | hardening-7.spec, ar.spec; sales.spec |
| 34 | 9 | Đặt phòng ngoại tệ lưu đủ: tiền tệ, số tiền gốc, tỷ giá áp dụng, VND quy đổi / Thẻ / chuyển khoản ngoại tệ ghi đúng số VND ngân hàng / Chênh lệch tỷ giá khép folio về 0 đúng tài khoản | #88 | Đã gộp | hardening-10.spec |
| 38 | 10 | Phiếu quà tặng không tiêu trùng / Nợ phiếu chưa dùng theo dõi như doanh thu chưa thực hiện | #89 | Đã gộp | hardening-11.spec; hardening-11.spec, gift-vouchers.spec |
| 48 | 12 | Bảng điều hành chuỗi | #94 | Đã gộp | hardening-13.spec |
| 49 | 13 | Đối chiếu 3 chiều PO / phiếu nhập / hoá đơn / Chặn thanh toán khi lệch, quản lý ký duyệt | #95 | Đã gộp | hardening-14.spec |
| 57 | 15 | Giá theo công suất / Khoá giá ngày đã hứa | #97 | Đã gộp | SM.RATE), chỉ quản lý gỡ; trang /revenue/yield; hardening-16.spec, rates.spec, revenue.spec |
| 58 | 15 | Phí cà thẻ (MDR) / Hồ sơ khiếu nại thẻ (chargeback) | #97 | Đã gộp | hardening-16.spec; hardening-16.spec, folio.spec, payments.spec |
| 59 | 15 | Thuế nhà thầu nước ngoài | #97 | Đã gộp | hardening-16.spec, sales.spec |
| 61 | 16 | Đối soát sao kê ngân hàng / Khoản treo chặn khoá sổ | #98 | Đã gộp | hardening-17.spec; hardening-17.spec, accounting.spec |
| 63 | 16 | Dự báo dòng tiền 13 tuần / Cảnh báo thanh khoản | #98 | Đã gộp | hardening-17.spec |
| 78 | 20 | Phí thương hiệu / tiếp thị / công nghệ / quản lý | #102 | Đã gộp | jest hardening-21 P78; accounting (khoá sổ) |
| 89 | 23 | Tuổi nợ theo pháp nhân, cơ sở, đối tác / Nhắc nợ theo mốc T-3, T+1, T+15 / Khoá tín dụng quá 30 ngày / Quản trị cho vượt khoá | #105 | Đã gộp | jest hardening-24 P89; jest hardening-24 P89; vitest finance-ops.test.ts |
| 91 | 23 | Ánh xạ tài khoản theo TT99/2025 / Chứng từ ghi sổ cân, xuất MISA / FAST | #105 | Đã gộp | jest hardening-24 P91; jest hardening-24 P91; vitest finance-ops.test.ts |
| 93 | 24 | Dòng hoá đơn theo nhóm thuế, không thuế suất bình quân / Lưu XML đã gửi, mốc gửi, mã CQT / Cảnh báo gửi trễ trong ngày | #106 | Đã gộp | hardening-25 |
| 94 | 24 | GOP trước phân bổ và lợi nhuận sau phân bổ | #106 | Đã gộp | hardening-25, hardening-8, hardening-15 |
| 96 | 24 | Hoá đơn mua từ 5 triệu phải trả không dùng tiền mặt / Gói đối chiếu thuế năm | #106 | Đã gộp | hardening-25; hardening-25, hardening-23 |
| 102 | 26 | Giá đối thủ theo đêm, chỉ số ARI, cờ ngoài hành lang giá | #108 | Đã gộp | hardening-27 |
| 106 | 27 | Phòng miễn phí cho đoàn theo hợp đồng, chặn trả phòng khi vượt; thưởng sản lượng năm theo bậc, trích trước Nợ 521 / Có 3388 | #109 | Đã gộp | hardening-28 |
| 109 | 28 | Hoá đơn nội bộ nước 20L, giặt là lập từ sổ giao bình và phiếu giặt, mỗi chứng từ một lần; ghi sổ hai bên nguồn nội bộ, đảo khi huỷ, lãi lỗ chuỗi loại trừ, đối chiếu khớp hai bên | #111 | Đã gộp | hardening-29 |
| 111 | 28 | Quy tắc thuế theo bộ phận: TTĐB dịch vụ, phí phục vụ ngoài giá tính VAT, phí thu hộ, chi hộ; đi đúng vào Night Audit, hoá đơn, tờ khai VAT; không sửa, không áp ngược | #111 | Đã gộp | hardening-29, vitest phase-109-112 |
| 120 | 30 | Bản tin bão / dừng tàu, bay / mất điện có nguồn và xác minh hai người; báo cáo thiệt hại gián đoạn (phí miễn, doanh thu phòng mất, giá hỗ trợ, cọc giữ, chi phí điện / nước / dầu tăng) tách phần có chứng cứ, tải Excel, in có ô ký | #113 | Đã gộp | hardening-31, vitest phase-117-120 |
| 122 | 31 | Mua hải sản, rau quả không hoá đơn: ảnh nhận hàng, người bán + căn cước, chứng từ trả tiền, nhập kho cùng lúc; tiền mặt cùng người bán cùng ngày từ 5 triệu không được trừ; Bảng kê 02/TNDN theo tháng và pháp nhân, tải Excel, in có ô ký | #114 | Đã gộp | hardening-32, vitest phase-121-124 |
| 127 | 32 | Hợp đồng thuê: bậc tăng giá nhiều năm, thời gian miễn tiền thuê, % doanh thu vượt ngưỡng, hoàn cọc; trích trước tiền thuê tháng đã kết thúc Nợ 6427 / Có 335 không ghi trùng, không sửa / xoá; dự báo dòng tiền theo lịch mới | #115 | Đã gộp | hardening-33, vitest phase-125-128 |
| 129 | 33 | Lịch nghĩa vụ theo pháp nhân: GTGT, TNCN, tạm nộp và quyết toán TNDN, quyết toán TNCN, nhà thầu nước ngoài, BHXH, báo cáo tài chính; hạn dời qua cuối tuần, ngày lễ; nhắc 30 / 15 / 3 ngày và đúng hạn; đóng kỳ bắt buộc số biên nhận; giấy phép ANTT, PCCC, an toàn thực phẩm, hợp quy nước đóng chai nhắc thêm 15 / 3 ngày, gia hạn cần số văn bản mới | #116 | Đã gộp | hardening-34, vitest phase-129-132 |
| 131 | 33 | Điểm thưởng cả chuỗi (mặc định tắt): tích khi đóng folio theo tỉ lệ bộ phận từng cơ sở, Nợ 5113 / Có 3387; dùng điểm như hình thức thanh toán ở mọi cơ sở; bù trừ 136 / 336 (khác pháp nhân 1388 / 3388) khi dùng ở cơ sở khác; điểm hết hạn chỉ báo cáo | #116 | Đã gộp | hardening-34, vitest phase-129-132 |
| 134 | 34 | Cộng tác viên giới thiệu: mã trên đặt phòng → hoa hồng chờ; trả phòng, thu đủ → chốt trên tiền phòng net, Nợ 6417 / Có 331; huỷ / không đến → huỷ; chi khấu trừ 10% TNCN cho cá nhân cư trú từ 5 triệu / lần (NĐ 253/2026, trước 01/07/2026 là 2 triệu), không cư trú 20%; nhân viên có HĐLĐ chi qua lương; sổ khấu trừ 05/KK-TNCN | #117 | Đã gộp | hardening-35, vitest phase-133-136 |
| 135 | 34 | Chặn giá mua: so giá trần hợp đồng và bình quân 90 ngày (> 8%) ở đơn mua, nhận hàng, phiếu nhập trực tiếp; giữ chờ quản trị / kế toán trưởng duyệt có lý do; mỗi lần duyệt nhập trực tiếp dùng một lần; giá trần không sửa | #117 | Đã gộp | hardening-35, vitest phase-133-136 |
| 136 | 34 | Khoá sổ năm: đủ 12 tháng khoá, cân, 911 bằng 0, năm trước đã khoá; đối chiếu phải thu, phải trả, tiền cọc, điểm thưởng, kho (lệch phải giải trình); chốt số dư đầu năm theo tài khoản / cơ sở / đối tượng, chuyển 4212 → 4211; không mở lại tháng của năm đã khoá | #117 | Đã gộp | hardening-35, vitest phase-133-136 |
| 141 | 36 | Công nợ ngoại tệ: đối tác lập hoá đơn bằng USD / EUR…, giữ tỷ giá đặt phòng, tỷ giá ghi sổ, tỷ giá lúc thu; thu ngoại tệ Nợ 1122 / 1112; cấn trừ cùng đồng tiền, chênh lệch tỷ giá đã thực hiện ghi ngay Nợ 131 / Có 515 hoặc Nợ 635 / Có 131, huỷ cấn trừ đảo bút toán; đánh giá lại cuối kỳ chỉ báo cáo, tải Excel | #119 | Đã gộp | hardening-37, vitest phase-141-144 |
| 146 | 37 | Dư nợ tín dụng tổng của đối tác trên mọi cơ sở (công nợ chưa thu − tiền nộp trước + khách đang ở + đặt phòng sắp tới trừ cọc); vượt hạn mức chặn đặt phòng trả sau mới trong cùng giao dịch; mở lại bằng cọc, nộp trước, quản trị cho vượt có thời hạn | #120 | Đã gộp | hardening-38, vitest phase-145-148 |
| 148 | 37 | Lợi nhuận góp theo 6 phân khúc khách: doanh thu phòng net theo giá gốc trừ khuyến mãi / FOC, hoa hồng kênh, CPOR (vật tư, giặt nội bộ, điện nước khối phòng) × đêm; từng cơ sở và toàn chuỗi, tải Excel | #120 | Đã gộp | hardening-38, vitest phase-145-148 |
| 150 | 38 | Phiếu quà tặng giá trị / gói dịch vụ, cơ sở áp dụng cùng pháp nhân, giữ ở 3387 đến khi dùng; dùng ở cơ sở khác chuyển 3387 về cơ sở bán; hết hạn còn dư Night Audit ghi Nợ 3387 / Có 711 (TT 99/2025), không ghi trùng; khôi phục có lý do thì đảo bút toán | #121 | Đã gộp | hardening-39, vitest phase-149-152 |
| 152 | 38 | Dự phòng thuế theo pháp nhân: GTGT phải nộp từng kỳ theo sổ cái (có chuyển khấu trừ), TNDN tạm tính luỹ kế gồm chi phí không được trừ (Phase 96) và điều chỉnh có lý do, thuế suất theo doanh thu năm trước (Luật 67/2025); giữ tiền thuế theo hạn nộp trong dòng tiền 13 tuần, nhắc ngân quỹ T−10 và báo thiếu tiền | #121 | Đã gộp | hardening-39, vitest phase-149-152 |
| 153 | 39 | Điều khoản hụt phòng / ăn uống của đoàn: cam kết đêm phòng, được hụt %, doanh thu ăn uống tối thiểu, giá phạt; soát ở mốc T−30 / T−14 / T−7 (Night Audit hoặc quản lý bấm), chỉ ghi phần phạt tăng thêm vào folio tổng trước khi nhả khối phòng; điều khoản khoá sau mốc đầu, biên bản soát chỉ thêm | #122 | Đã gộp | hardening-40, vitest phase-153-156 |
| 155 | 39 | Hợp đồng điện tử ký số (NĐ 23/2025): nháp → đối tác ký → ký nội bộ → ký đủ → hết hạn, kiểm số chữ ký và bản ký tiếp trên đúng tệp; hợp đồng giá mới chỉ hiệu lực khi ký đủ; tăng hạn mức công nợ cần hợp đồng tín dụng ký đủ; hết hạn thì ngừng hợp đồng giá và hạ hạn mức | #122 | Đã gộp | hardening-40, vitest phase-153-156 |
| 156 | 39 | Vốn lưu động theo pháp nhân và cả chuỗi từ sổ cái: DSO, DIO, DPO, CCC theo tháng, điểm nghẽn theo ngưỡng và theo mức tăng so với 3 tháng trước | #122 | Đã gộp | hardening-40, vitest phase-153-156 |
| 161 | 41 | Ngân sách trước khai trương / cải tạo ngoài P&L vận hành (hoá đơn nhà thầu chỉ ghi 241x / 242 / 211 / 213); bốn cổng nghiệm thu bàn giao mặt bằng → hoàn thiện 50% → chạy thử cơ điện → nghiệm thu hoàn thành, nghiệm thu theo thứ tự mới trả nhà thầu; bảng giải ngân | #124 | Đã gộp | hardening-42, vitest phase-161-164 |
| 168 | 42 | Mời khách cũ quay lại sau 90 / 180 ngày bằng mã riêng chỉ dùng kênh trực tiếp, đo tỉ lệ đổi mã và hoa hồng OTA tránh được | #127 | Chờ gộp | hardening-43, vitest phase-165-168 |
| 174 | 44 | Hàng đi đường TK 151 từ lúc tàu chạy (Có 331 nhà cung cấp, nhà xe) đến lúc dỡ hàng, đối chiếu sổ cái; báo lô trễ giờ đến | #130 | Chờ gộp | hardening-45 |
| 178 | 45 | Hợp đồng BCC / liên doanh / quản lý thuê theo cơ sở: thác chia doanh thu thuần → GOP → phí quản lý cơ bản (doanh thu hoặc GOP) → phí khuyến khích khi đạt ngưỡng biên GOP → quỹ FF&E → lợi nhuận chia, bù lỗ kỳ trước, chia đúng từng đồng theo tỉ lệ; chỉ chốt kỳ đã khoá sổ theo thứ tự tháng, bảng đã chốt và điều khoản khoá bằng trigger, huỷ có lý do chỉ kỳ mới nhất | PR này | Chờ gộp | hardening-46, vitest phase-177-180 |

## Vận hành nhiều cơ sở

| Phase | Phần | Kiểm soát chính | PR | Trạng thái | Kiểm chứng |
|---|---|---|---|---|---|
| 7 | 2 | Dọn gấp sau trả phòng, kiểm minibar trước trả | #80 | Đã gộp | hardening-3.spec, housekeeping.spec |
| 9 | 3 | Khoá đăng nhập sai 5 lần / 15 phút, giới hạn webhook / Đổi phòng giữa chừng giữ đúng giá từng đêm | #81 | Đã gộp | hardening-4.spec |
| 11 | 3 | Lịch sử khách toàn chuỗi, phòng trống cơ sở bạn | #81 | Đã gộp | hardening-4.spec |
| 14 | 4 | Hạn mức ghi nợ vào phòng, che tên ở POS / spa | #82 | Đã gộp | hardening-5.spec, fnb.spec, spa.spec |
| 22 | 6 | Báo hỏng gắn số phiếu sửa; báo hỏng đè đặt phòng liệt kê đủ các đặt phòng vướng / Tạm ngừng phòng cần lý do + ngày dự kiến xong; nhắc phòng hỏng / tạm ngừng quá hạn | #85 | Đã gộp | hardening-7.spec; hardening-7.spec, housekeeping.spec |
| 30 | 8 | Sự cố trong kỳ ở: Mới → Đang xử lý → Đã xử lý (ghi cách bù đắp) / Còn sự cố chưa xử lý thì trả phòng phải xác nhận / Khảo sát: hài lòng mời đánh giá công khai, không hài lòng báo riêng quản lý | #87 | Đã gộp | hardening-9.spec |
| 31 | 8 | Thẻ phòng có thời hạn; thu hồi ngay khi đổi phòng, trả phòng, huỷ, không đến | #87 | Đã gộp | hardening-9.spec |
| 33 | 9 | Mã khuyến mãi không cộng dồn thì không dùng chung; cộng dồn áp theo thứ tự ưu tiên / Khuyến mãi không phá giá sàn / Gói trọn (phòng + ăn sáng / spa / đưa đón) tách doanh thu theo bộ phận | #88 | Đã gộp | hardening-10.spec, night-audit.spec; promo.test.ts, hardening-10.spec |
| 35 | 9 | Danh mục đã dùng thì lưu trữ, không xoá / Không ngừng hạng phòng / mã giá khi còn đặt phòng chưa đến / Mã danh mục viết hoa, không trùng trong cơ sở | #88 | Đã gộp | hardening-10.spec |
| 37 | 10 | Đặt online chờ chuyển khoản có hạn, quá hạn trả phòng / Đóng bán / CTA / CTD / số đêm tối thiểu, tối đa được thực thi | #89 | Đã gộp | hardening-11.spec; hardening-11.spec, booking.spec |
| 41 | 11 | Hợp đồng chủ sở hữu, hạn mức tự ở / Quyết toán chủ sở hữu không lộ dữ liệu khách | #93 | Đã gộp | hardening-12.spec |
| 42 | 11 | Tin xác nhận đặt phòng, nhắc cọc / Không lộ đường dẫn nội bộ, số điện thoại chuẩn | #93 | Đã gộp | hardening-12.spec; hardening-12.spec, messaging.spec |
| 43 | 11 | Đánh giá khách, phân loại / Phản hồi rủi ro phải được duyệt, không tự đăng | #93 | Đã gộp | hardening-12.spec |
| 45 | 12 | Đưa đón gắn đặt phòng, không trùng xe / tài xế, không quá chỗ / Phí đưa đón vào folio, miễn phí theo gói | #94 | Đã gộp | hardening-13.spec |
| 46 | 12 | Chống trùng phòng trị liệu + kỹ thuật viên có thời gian dọn / Hoa hồng kỹ thuật viên chỉ khi hoàn tất và tiền chắc chắn | #94 | Đã gộp | hardening-13.spec; spa.spec |
| 50 | 13 | Chống trùng không gian tính cả thời gian dựng / dọn / BEO tách việc theo bộ phận / Mốc cọc gắn folio tổng | #95 | Đã gộp | hardening-14.spec |
| 55 | 14 | Mời nâng hạng trước khi đến / Khách nhận qua link, nguyên tử | #96 | Đã gộp | hardening-15.spec |
| 65 | 17 | Sự kiện bất khả kháng / Miễn phí, giữ cọc, giá hỗ trợ có gắn nhãn | #99 | Đã gộp | hardening-18.spec; hardening-18.spec, cancel-fees.spec |
| 74 | 19 | Giá hợp đồng theo mùa / Job nhả allotment, tắt hợp đồng hết hạn | #101 | Đã gộp | jest hardening-20 P74; jest hardening-20 P74 (chạy lại không ghi trùng) |
| 77 | 20 | Mô phỏng mở cơ sở mới | #102 | Đã gộp | vitest feasibility.test.ts; jest hardening-21 P77 |
| 83 | 21 | Kiểm tra PCCC, thiết bị bằng QR / Cảnh báo bất thường / bỏ sót | #103 | Đã gộp | jest hardening-22 P83; vitest media.test.ts (kỳ, ngưỡng); jest hardening-22 P83 |
| 85 | 22 | Dự án cải tạo theo mốc nghiệm thu / Chặn trả nhà thầu khi chưa nghiệm thu / Phòng thi công / phòng sát công trình | #104 | Đã gộp | jest hardening-23 P85; jest hardening-23 P85, hardening-14; jest hardening-23 P85; vitest ops.test.ts |
| 86 | 22 | Giữ lô nước chờ kiểm tra / Chỉ giao bình đầy từ lô đạt / Sổ kiểm thực 3 bước, lưu mẫu 24 giờ | #104 | Đã gộp | jest hardening-23 P86; jest hardening-23 P86, hardening-19; jest hardening-23 P86; vitest ops.test.ts |
| 87 | 22 | Sổ giao ca điện tử / Xác nhận bàn giao khi mở ca | #104 | Đã gộp | jest hardening-23 P87; jest hardening-23 P87; thử trên trình duyệt |
| 90 | 23 | Gọi buồng phòng kiểm phòng khi trả phòng / Một chạm "Không dùng gì" hoặc kê minibar / bồi thường kèm ảnh | #105 | Đã gộp | jest hardening-24 P90, hardening-3; jest hardening-24 P90; thử trên trình duyệt |
| 98 | 25 | Điểm sức khoẻ thiết bị trọng yếu, tự mở phiếu kiểm tra phòng ngừa | #107 | Đã gộp | hardening-26 |
| 99 | 25 | Bản tin điều hành 07:30: doanh thu so chỉ tiêu, tiền thu, khách đến đi, cờ đỏ | #107 | Đã gộp | hardening-26 |
| 101 | 26 | Dự báo nhân sự 14 ngày theo khối lượng việc, báo lệch > 15% so với lịch phân ca | #108 | Đã gộp | hardening-27 |
| 105 | 27 | Trạng thái khai báo lưu trú từng người (chưa / đã xuất file / đã khai), nhắc lễ tân 21:30 | #109 | Đã gộp | hardening-28 |
| 110 | 28 | So giá web với giá OTA nhập tay theo đêm, cảnh báo tự mở / tự đóng; meta-search (Google Hotel Ads, Tripadvisor) chi phí trên doanh thu so hoa hồng OTA | #111 | Đã gộp | hardening-29 |
| 112 | 28 | Nhận diện khách cũ theo khoá chuẩn hoá trong CSDL, không gộp nhầm email đại lý; hồ sơ hợp nhất (giá trị trọn đời, hạng gợi ý), sở thích / dị ứng dùng chung toàn chuỗi | #111 | Đã gộp | hardening-29, guests |
| 114 | 29 | Công tơ mét đầu / cuối bắt buộc, liên tục giữa các chuyến, so km chuẩn tuyến; lít / 100 km giữa hai lần đổ đầy, cảnh báo vượt định mức xe 12% | #112 | Đã gộp | hardening-30, vitest phase-113-116 |
| 116 | 29 | QR dịch vụ phòng theo lượt ở, hết hiệu lực khi đổi / trả phòng; hạn nhận việc 15 phút, quá hạn báo quản lý trực một lần, báo cáo đúng hạn | #112 | Đã gộp | hardening-30, concierge |
| 117 | 30 | Bậc hoa hồng kênh; công suất đêm đạt ngưỡng thì gợi ý đóng / tối thiểu số đêm kênh hoa hồng cao, có khoảng đệm khi mở lại; OneCMS chỉ đọc nên là việc cho người phụ trách; đặt phòng lọt kênh đóng phải có lý do | #113 | Đã gộp | hardening-31, vitest phase-117-120 |
| 118 | 30 | Điểm rủi ro không đến cố định (bảo đảm, kênh, đặt trước, lịch sử, đã xác nhận lại); xác nhận lại trước 48 giờ cho bậc cao; giới hạn bán vượt không vượt dự báo không đến, cần thứ tự chuyển khách cùng cụm | #113 | Đã gộp | hardening-31, overbooking, vitest phase-117-120 |
| 119 | 30 | Kiểm định chất lượng thương hiệu theo khu, có trọng số và ảnh; mục dưới 85% thành CAPA có hạn, quản lý khác người sửa xác nhận đóng; điểm QA và CAPA đúng hạn vào KPI quản lý cơ sở | #113 | Đã gộp | hardening-31, hardening-24, vitest phase-117-120 |
| 121 | 31 | Điểm công theo loại việc (trả phòng, ở tiếp, tổng vệ sinh, biệt thự); chia phòng cân bằng cho người có ca, lệch trung bình ≤ 10%; khách VIP / xin nhận sớm / đến sớm được dọn trước, tự xếp lại khi sửa đặt phòng | #114 | Đã gộp | hardening-32, vitest phase-121-124 |
| 124 | 31 | Quy tắc tự động khi / nếu / thì theo cơ sở: điều kiện khai báo sẵn, chỉ hành động duyệt sẵn (nhãn khách, báo bộ phận, đồ chào mừng không tính tiền, dọn trước), không đụng tiền / giá; phiên bản, thử trước, nhật ký chạy, trần mỗi ngày | #114 | Đã gộp | hardening-32, vitest phase-121-124 |
| 125 | 32 | Spa: kỹ năng từng kỹ thuật viên theo dịch vụ; xoay tua công bằng (ít tua, ít phút, tua cũ hơn trước; khách yêu cầu đích danh không mất lượt) theo người trong ca; liệu trình đôi (2 kỹ thuật viên, 1 phòng đôi), phòng VIP; tip ghi riêng ngoài doanh thu; bảng kê hoa hồng và tip không tên khách | #115 | Đã gộp | hardening-33, vitest phase-125-128 |
| 130 | 33 | Tồn đồ vải 3 trạng thái (tại cơ sở, đang chuyển, ở xưởng) bằng sổ luân chuyển không sửa được; định mức 3 lượt theo số phòng toàn chuỗi, dưới 2,8 lượt báo mua; giặt lại, hỏng, mất, số lần giặt bình quân, hao hụt trên phòng có khách theo cơ sở gửi | #116 | Đã gộp | hardening-34, vitest phase-129-132 |
| 137 | 35 | Môi trường: trạm xử lý nước thải theo cơ sở, giới hạn QCVN 14:2025/BTNMT cột A/B/C hoặc theo giấy phép; nhật ký ngày chỉ ghi thêm (sửa bằng bản sửa có lý do), số phòng thí nghiệm cần số phiếu; vượt chuẩn mở sự cố + phiếu sửa chữa, báo ngay, đóng cần biện pháp; chứng từ chất thải nguy hại theo mã CTNH, lưu tối đa 365 ngày (báo trước 30), chuyển giao cần đơn vị, giấy phép, số chứng từ; bản scan niêm phong | #118 | Đã gộp | hardening-36, vitest phase-137-140 |
| 140 | 35 | Cơ cấu kênh theo doanh thu phòng 30 ngày đã qua và 60 ngày tới đã đặt: một kênh OTA trên 40% hoặc trực tiếp + doanh nghiệp dưới 25% thì mở cảnh báo (đủ 30 đêm phòng mới xét), báo một lần, tự đóng khi hết vi phạm; quản lý / kinh doanh ghi nhận có lý do; lưu ảnh chụp lịch sử | #118 | Đã gộp | hardening-36, vitest phase-137-140 |
| 142 | 36 | Trung tâm danh tiếng: đánh giá ghi tay / CSV và khảo sát sau lưu trú, gắn chủ đề vận hành và đặt phòng; điểm thấp mở việc khôi phục hạn 30 phút, báo ngay, ghi liên hệ và cách xử lý, quá hạn báo quản trị chuỗi; số liệu theo chủ đề, kênh, so sánh cả chuỗi | #119 | Đã gộp | hardening-37, vitest phase-141-144 |
| 143 | 36 | Gói liên cơ sở: gói kèm spa / ăn uống / đưa đón / tour ở cơ sở anh em cùng pháp nhân (khác pháp nhân bị chặn); Night Audit giữ dòng folio ở cơ sở bán và tạo lượt dùng; cơ sở phục vụ ghi đã phục vụ thì chuyển doanh thu quản trị cùng tài khoản, cùng bộ phận; quá hạn hết hạn; không sửa / xoá lượt dùng | #119 | Đã gộp | hardening-37, vitest phase-141-144 |
| 149 | 38 | Sổ đồ thất lạc có chuỗi giao nhận chỉ thêm: nhóm đồ, ảnh có SHA-256 theo từng bước, người nhặt, nơi cất, tự tìm đặt phòng liên quan theo phòng; đồ giá trị cao niêm phong két (quyền riêng), trả khách phải đối chiếu giấy tờ (chỉ 4 ký tự cuối) và ảnh biên bản, gửi đi phải có mã vận đơn; thanh lý đủ 90 ngày, đồ giá trị cao chỉ giao nộp cơ quan | #121 | Đã gộp | hardening-39, vitest phase-149-152 |
| 151 | 38 | Pin và kết nối khoá cửa (webhook có mã, nhập tay, CSV): pin dưới 20% hoặc mất tín hiệu mở phiếu kỹ thuật, khách đến trong 4 giờ thì ưu tiên cao; phòng khoá mất kết nối không được tự xếp cho khách đến khi kỹ thuật xử lý xong và khoá có tín hiệu lại | #121 | Đã gộp | hardening-39, vitest phase-149-152 |
| 154 | 39 | Xưởng giặt ba luồng tách bạch (đồ vải nội bộ, đồ khách từng món, khách sỉ), mẻ giặt chỉ một luồng; đồ khách có mã thẻ, ảnh trước giặt khi có vết, hạn trả và báo quá hạn, giao ghi folio; khách sỉ ký nhận trên màn hình, số giao / hỏng từng dòng, tự mở khiếu nại, khiếu nại có hạn và người duyệt | #122 | Đã gộp | hardening-40, vitest phase-153-156 |
| 158 | 40 | Truy xuất hai chiều lô nước: nhật ký RO / UV / ozone theo ca (lô đạt cần nhật ký đạt), lô vật tư, kiểm nghiệm ↔ từng nơi nhận; tra ngược lô vật tư; thu hồi một lần bấm khoá số còn lại, lập danh sách nơi nhận có mã băm, báo cơ sở nhận, ghi kết quả từng nơi, đóng khi đủ | #123 | Đã gộp | hardening-41, vitest phase-157-160 |
| 164 | 41 | Mở bán dần theo giai đoạn (30% → 60% → 100% số phòng) chặn ở mọi đường giữ phòng, không bán vượt khi đang mở bán dần; kế hoạch tuyển trước khai trương theo bộ phận và mốc, cảnh báo thiếu người | #124 | Đã gộp | hardening-42, vitest phase-161-164 |
| 165 | 42 | Hộp thư khách hợp nhất Zalo OA / WhatsApp / chat web, kiểm chữ ký webhook, tự gắn hồ sơ khách, trả lời trong khung kênh cho phép, STOP ngừng nhận tin | #127 | Chờ gộp | hardening-43, vitest phase-165-168 |
| 166 | 42 | Giữ phòng 15 phút kèm mã VietQR cọc gửi ngay vào cuộc trò chuyện; tiền về tự xác nhận, hết giờ tự nhả | #127 | Chờ gộp | hardening-43 |
| 170 | 43 | Người trực PCCC / cứu hộ / sơ cứu có chứng chỉ còn hạn mỗi ca theo lịch xếp ca, báo ca thiếu; biên bản diễn tập chỉ thêm, nhắc đến hạn | #128 | Chờ gộp | hardening-44 |
| 176 | 44 | Vỏ pallet, phuy có ký quỹ: nhận Nợ 244, gửi trả, nhà cung cấp hoàn hoặc từ chối, mất vỏ; nhắc giữ quá hạn | #130 | Chờ gộp | hardening-45, vitest phase-173-176 |
| 177 | 45 | Nhân bản cơ sở mới từ cơ sở mẫu trong một giao dịch: nguồn khách, phân khúc, mã giá, dịch vụ, nhà hàng (điểm bán, thực đơn, định lượng), spa, ca làm việc, quy tắc thuế theo bộ phận (bản đang hiệu lực, áp từ ngày khai trương), bút toán mẫu, hạng mục khai trương, điểm tuần tra, định mức trực an toàn, kho phụ, mẫu tin; đổi mã theo cơ sở mới, tắt chấm công định vị và tự động hoá đến khi rà lại; không chép sổ nghiệp vụ (đặt phòng, folio, sổ cái, kho, công nợ, lương, hoá đơn); áp thêm cho cơ sở đang thiết lập chỉ khi chưa có sổ, bỏ qua mục đã có | PR này | Chờ gộp | hardening-46, vitest phase-177-180 |

## Tích hợp ERP (kho, tài sản, nhân sự, mua hàng)

| Phase | Phần | Kiểm soát chính | PR | Trạng thái | Kiểm chứng |
|---|---|---|---|---|---|
| 25 | 7 | Giao nhận đồ vải với xưởng giặt: phiếu gửi, đếm khi nhận, lệch phải ghi lý do / Chi phí vật tư mỗi phòng có khách (CPOR) so định mức | #86 | Đã gộp | hardening-8.spec |
| 26 | 7 | Hợp đồng thuê mặt bằng: tiền thuê theo bậc tăng, cọc, sắp hết hạn / Chỉ số điện nước theo thứ tự ngày; đồng hồ mới không tính tiêu thụ / Phân bổ nội bộ giữa các cơ sở, P&L chuỗi loại trừ nội bộ | #86 | Đã gộp | hardening-8.spec |
| 29 | 8 | Nhân viên điều động: giờ làm ghi theo cơ sở làm thực tế, chi phí nhân công chia theo nơi làm / Chấm công chỉ trong mạng / vùng của cơ sở / Tăng ca và làm đêm chỉ vào bảng lương khi quản lý duyệt | #87 | Đã gộp | hardening-9.spec; hardening-9.spec, hr.spec, payroll.spec |
| 44 | 11 | Hàng có hạn dùng theo lô, FEFO / Định mức món, chênh lệch food cost | #93 | Đã gộp | hardening-12.spec; hardening-12.spec, inventory.spec |
| 47 | 12 | Kho giấy phép, bảo hiểm, hợp đồng bảo trì / Cảnh báo leo thang 60 / 30 / 7 ngày | #94 | Đã gộp | hardening-13.spec |
| 51 | 13 | Chứng chỉ SOP của nhân viên / Chặn thao tác rủi ro cao khi chưa có chứng chỉ | #95 | Đã gộp | hardening-14.spec |
| 53 | 14 | Tài sản theo nhóm, phòng, bảo hành / Điều chuyển tài sản giữa cơ sở / Khấu hao dưới GOP | #96 | Đã gộp | hardening-15.spec |
| 54 | 14 | Cảnh báo điện, nước, gas, dầu tăng bất thường / Kỹ thuật ghi kết quả kiểm tra | #96 | Đã gộp | hardening-15.spec |
| 56 | 14 | Khung pháp nhân theo cơ sở (mặc định một công ty) / Chứng từ theo pháp nhân | #96 | Đã gộp | hardening-15.spec; hardening-15.spec, einvoice.spec, payments.spec |
| 66 | 17 | Khoá truy cập khi đình chỉ / nghỉ việc / Định biên, hợp đồng, BHXH | #99 | Đã gộp | hardening-18.spec; hardening-18.spec, hr.spec, auth.spec |
| 69 | 18 | Hiệu suất mẻ sản xuất / Sổ vỏ bình 20L ký quỹ | #100 | Đã gộp | hardening-19.spec |
| 70 | 18 | Chặn chấm công giả vị trí / Mã điểm chấm công đổi mỗi phút / Phiên đăng nhập theo thiết bị, thu hồi từng máy | #100 | Đã gộp | hardening-19.spec; hardening-19.spec, auth.spec, access.spec, hardening-17.spec; hardening-19.spec, hr.spec |
| 71 | 18 | Gắn nguồn tiếp thị cho đặt phòng / Lợi nhuận ròng theo kênh / chiến dịch | #100 | Đã gộp | hardening-19.spec; hardening-19.spec, @lc/shared attribution.test |
| 73 | 19 | Điểm đặt hàng động theo phòng đã đặt | #101 | Đã gộp | vitest reorder.test.ts; jest hardening-20 P73 |
| 75 | 19 | Báo cáo ESG / Khách chọn sống xanh | #101 | Đã gộp | jest hardening-20 P75 |
| 82 | 21 | Kho ảnh / tài liệu (DAM) / Chỉ ảnh đã duyệt ra ngoài | #103 | Đã gộp | jest hardening-22 P82; vitest media.test.ts; jest hardening-22 P82 |
| 92 | 23 | KPI tháng từ số liệu thật / Chốt KPI để tính thưởng | #105 | Đã gộp | jest hardening-24 P92; jest hardening-24 P92; vitest finance-ops.test.ts |
| 95 | 24 | Tài sản số: tên miền, chữ ký số, SSL, thuê bao OTA, email | #106 | Đã gộp | hardening-25 |
| 103 | 26 | Khung giá điện theo giờ, mẻ giặt / đóng chai chạy giờ cao điểm phải có lý do khẩn | #108 | Đã gộp | hardening-27 |
| 107 | 27 | Phụ tùng thiết yếu tối thiểu theo thiết bị, báo thiếu hằng ngày; bảo hành và hạn hãng phản hồi trên phiếu hỏng | #109 | Đã gộp | hardening-28 |
| 113 | 29 | Ngân sách mua hàng tháng / quý theo bộ phận; kiểm còn lại = ngân sách − đã ghi sổ − đã cam kết trước mỗi yêu cầu / đơn mua, vượt thì chờ ban giám đốc duyệt vượt | #112 | Đã gộp | hardening-30, vitest phase-113-116 |
| 115 | 29 | Điểm nhà cung cấp 0–100 (đúng hẹn, hàng lỗi, khớp hoá đơn), dưới 70 cần xem lại; đơn từ 20 triệu cần 3 báo giá hoặc ngoại lệ một nguồn do quản trị duyệt, chống chia nhỏ đơn | #112 | Đã gộp | hardening-30 |
| 126 | 32 | Dự báo ăn sáng 18:00 gửi bếp (người lớn, trẻ em, gói ăn, quốc tịch), so với thực tế đã soát; rà giá vốn món theo tuần mỗi thứ Hai: thực xuất kho so giá vốn theo công thức, lệch quá 3% cả hai chiều thì gắn cờ, bếp trưởng giải trình một lần | #115 | Đã gộp | hardening-33, vitest phase-125-128 |
| 138 | 35 | Tip điện tử thu hộ (thẻ, VietQR, chuyển khoản) Nợ 1121 / Có 3388, không sửa, huỷ có lý do; phí phục vụ chia theo giờ công đã khoá × trọng số bộ phận (hoặc theo ngày như cũ), vắng không phép không tính; tip đích danh trả thẳng, tip chung chia cùng tỉ lệ, khớp từng đồng; duyệt Nợ 3388 / Có 334, bảng lương lấy SC + tip | #118 | Đã gộp | hardening-36, vitest phase-137-140 |
| 139 | 35 | Điều chuyển trong cụm cơ sở: mặt hàng dưới điểm đặt hàng so với tồn dư (tồn − 1,5 × điểm đặt hàng) và lô sắp hết hạn ≤ 45 ngày ở cơ sở cùng cụm; đề xuất → cơ sở cho xác nhận → phiếu chuyển kho, không quá phần cho được; lập yêu cầu mua khi cụm còn hàng bị chặn 409, mua ngoài phải ghi lý do và lưu nhật ký | #118 | Đã gộp | hardening-36, vitest phase-137-140 |
| 147 | 37 | Danh mục quy chuẩn thương hiệu có phiên bản, không sửa bản đã lưu; mặt hàng kho gắn mã; yêu cầu mua cho dự án cải tạo có hàng lệch chuẩn phải ghi lý do và người có quyền duyệt lệch | #120 | Đã gộp | hardening-38, vitest phase-145-148 |
| 159 | 40 | Vị trí then chốt (kế toán trưởng, kiểm toán đêm, trưởng buồng phòng, trưởng kỹ thuật, trưởng xưởng) có người phụ trách và người dự phòng có chứng nhận, cờ thiếu dự phòng và cảnh báo hằng tháng; quyền thay có thời hạn, có nhật ký, tự hết hiệu lực | #123 | Đã gộp | hardening-41, vitest phase-157-160 |
| 163 | 41 | Giữ lại 5–10% trên hoá đơn nhà thầu, chặn khi trả 331; lỗi công trình trong hạn bảo hành; chỉ trả tiền giữ lại khi qua hạn bảo hành và không còn lỗi mở, nhật ký nhạy cảm | #124 | Đã gộp | hardening-42, vitest phase-161-164 |
| 171 | 43 | Phiếu an toàn hoá chất gắn mặt hàng kho, báo hoá chất tồn kho chưa có phiếu; đồ bảo hộ bắt buộc theo khu, cấp phát theo người, nhắc hạn thay | #128 | Chờ gộp | hardening-44 |
| 173 | 44 | Gom nhiều đơn mua đất liền thành một lô hàng ra đảo, chia cước, phí cảng theo khối lượng hoặc giá trị vào giá nhập | #130 | Chờ gộp | hardening-45, vitest phase-173-176 |

## Quản trị bảo mật

| Phase | Phần | Kiểm soát chính | PR | Trạng thái | Kiểm chứng |
|---|---|---|---|---|---|
| 1 | 1 | Thu hồi phiên khi đổi / khoá mật khẩu / Redis có mật khẩu, cổng chỉ nội bộ / Cách ly cơ sở (IDOR) | #79 | Đã gộp | compose config; hardening-2.spec; hardening-2.spec (Garden không đọc / ghi Boutique) |
| 3 | 1 | Phân biệt người / AI trong nhật ký | #79 | Đã gộp | hardening-2.spec |
| 6 | 2 | Xuất khai báo lưu trú / dữ liệu khách cần quyền | #80 | Đã gộp | hardening-3.spec |
| 19 | 5 | Không phục vụ ảnh giấy tờ qua URL công khai / Xoá số giấy tờ quá hạn lưu | #84 | Đã gộp | hardening-6.spec; rà mã: không có upload / lưu file |
| 23 | 6 | Cảnh báo bất thường: sai mật khẩu liên tiếp, quản lý đăng nhập máy lạ, huỷ / hoàn / giảm giá dồn dập trong ca, xuất dữ liệu khách / cho ở nội bộ ngoài giờ | #85 | Đã gộp | hardening-7.spec |
| 27 | 7 | Trợ lý AI không tự ghi hay đọc hàng loạt: cần nhân viên khác duyệt, mã dùng một lần, khớp đúng nội dung, hết hạn 24 giờ / Chống chèn lệnh qua dữ liệu khách (ghi chú, tên, phản hồi) | #86 | Đã gộp | apps/mcp vitest; hardening-8.spec |
| 32 | 8 | Không dùng thư viện copyleft / Chặn đưa khoá bí mật vào git | #87 | Đã gộp | CI; CI; thử với tệp giả: chặn đúng 3 chỗ |
| 39 | 10 | Nhật ký chống sửa có thể kiểm chứng / Vai trò kiểm toán độc lập chỉ đọc | #89 | Đã gộp | hardening-11.spec; hardening-11.spec (sửa khi tắt trigger bị phát hiện) |
| 62 | 16 | Không lưu số thẻ / CVV / Che thông tin cá nhân | #98 | Đã gộp | guests.spec; hardening-17.spec, pan.test.ts (vitest) |
| 64 | 16 | Xác thực 2 lớp (TOTP) / Thu chi trong mạng nội bộ cơ sở | #98 | Đã gộp | hardening-17.spec; hardening-17.spec (gồm véc-tơ thử RFC) |
| 67 | 17 | Quét ngoại lệ ngay sau Night Audit / Báo cáo cho điều hành / kiểm toán | #99 | Đã gộp | hardening-18.spec; hardening-18.spec, night-audit.spec |
| 68 | 17 | Hàng đợi webhook gửi đi + hàng chết / Khoá API đối tác xoay không gián đoạn | #99 | Đã gộp | hardening-18.spec |
| 76 | 19 | Khoá khẩn cấp toàn hệ thống / Sổ tay sự cố an ninh mạng | #101 | Đã gộp | jest hardening-20 P76; tài liệu |
| 97 | 25 | Sổ yêu cầu của khách về dữ liệu cá nhân, hạn 72 giờ; đánh dấu đã xoá số giấy tờ | #107 | Đã gộp | hardening-26 |
| 123 | 31 | Đối soát phòng thực tế với PMS: thẻ khách / thẻ nhân viên ban đêm mở phòng không có khách, buồng phòng báo đã có người ở, thẻ chưa thu hồi, điện nước phòng trống, phòng sạch bị chuyển bẩn; cảnh báo CRITICAL_UNBILLED_OCCUPANCY, giải trình bởi người khác | #114 | Đã gộp | hardening-32, vitest phase-121-124 |
| 133 | 34 | Hồ sơ sự cố khách: nháp rồi nộp khi đủ (sơ cứu, chuyển y tế, nhân chứng, camera hoặc lý do); niêm phong SHA-256, không sửa / xoá, chỉ phụ lục; toàn văn chỉ quản lý cơ sở, pháp chế, quản trị, mỗi lần xem / mở tệp ghi nhật ký; tệp niêm phong không mở qua kho ảnh; nhắc trích xuất camera trước khi ghi đè | #117 | Đã gộp | hardening-35, vitest phase-133-136 |
| 157 | 40 | Mã khuyến mãi mỗi khách một lần / lần ở đầu tiên đối chiếu số giấy tờ và số điện thoại trên mọi lần ở (không theo hồ sơ khách), kiểm lại lúc nhận phòng bằng giấy tờ đã xác minh; trần tích / dùng điểm thưởng mỗi ngày (tích vượt thì giữ chờ duyệt, dùng vượt thì chặn trừ khi quản lý cho phép có lý do); cảnh báo thu ngân giảm giá tay trên 5% folio đã thanh toán trong ca | #123 | Đã gộp | hardening-41, vitest phase-157-160 |
| 160 | 40 | Sổ rủi ro doanh nghiệp: chỉ báo sống từ các sổ kiểm soát theo 5 nhóm (tài chính thuế, pháp lý, vận hành, an ninh dữ liệu, cung ứng xưởng), điểm khả năng × ảnh hưởng, bản đồ nhiệt theo cơ sở / pháp nhân / chuỗi; rủi ro ghi tay có người chịu trách nhiệm, hạn rà soát, lịch sử chỉ thêm | #123 | Đã gộp | hardening-41, vitest phase-157-160 |
| 162 | 41 | Cổng sẵn sàng khai trương: giấy phép kinh doanh, PCCC, ANTT, VSATTP, chạy thử PMS / OTA / VietQR có bằng chứng tự kiểm, quản trị toàn chuỗi ký từng hạng mục; chưa đủ thì không chuyển cơ sở sang hoạt động | #124 | Đã gộp | hardening-42 |
| 167 | 42 | Liên kết nhận phòng trước: khách tự khai giấy tờ (điền sẵn khai báo lưu trú, lễ tân vẫn đối chiếu), giờ đến, xe đón, spa | #127 | Chờ gộp | hardening-43 |
| 169 | 43 | Giấy khám sức khoẻ và tập huấn ATTP bắt buộc theo bộ phận (nhà hàng, bếp, xưởng nước, spa), chứng chỉ PCCC / cứu hộ / sơ cứu; chỉ thêm, thu hồi có lý do; cảnh báo trước 30 ngày | #128 | Chờ gộp | hardening-44, vitest phase-169-172 |
| 172 | 43 | Sổ sự cố / tai nạn lao động: mọi nhân viên báo, điều tra nguyên nhân gốc, hành động khắc phục người khác xác nhận, danh mục việc theo quy định, đóng sổ khoá; báo cáo 6 tháng / năm và LTIFR | #128 | Chờ gộp | hardening-44, vitest phase-169-172 |
| 175 | 44 | Dỡ hàng đếm đủ / thiếu / hỏng (hỏng cần ảnh), phần thiếu hỏng thành phiếu đòi tiền Nợ 1388 bên chịu, không đội giá vốn; tất toán trừ công nợ, thu tiền, xoá có lý do | #130 | Chờ gộp | hardening-45, vitest phase-173-176 |

## Không làm theo quy tắc dự án (tóm tắt)

- Đẩy tồn phòng / giá lên OTA (13.1): kênh OneCMS chỉ đọc, không đồng bộ ngược. Vì vậy "webhook OTA dồn" ở Phase 179 được kiểm trên webhook ngân hàng (SePay, Casso), là đường nhận dữ liệu ngoài thật duy nhất của PMS.
- Khoá cửa thông minh (31): chỉ có lớp kết nối và bản không làm gì, chưa chọn hãng.
- Tiền giữ kiểu BigInt (đồng), không dùng Decimal.
- Bảng chia lợi nhuận (178) là chứng từ quản trị, chưa tự ghi sổ cái; cách hạch toán chờ kế toán trưởng chốt.
- Tên tệp chung chung trong đặc tả (src/, AdminSubNav…) chỉ áp phần khớp mã thật; danh sách đầy đủ ở mục "Không làm" của bảng ký duyệt.

## Lệnh kiểm chứng toàn bộ

- `node packages/db/scripts/check-migrations.mjs` (migration không phá dữ liệu, không khoá bảng), `prisma validate`, `check-fk-indexes.mjs`.
- `tsc --noEmit` cho api, web, mcp; `next build`; `npm run build` api; vitest `@lc/shared`.
- Jest từng bộ `apps/api/test/*.spec.ts` (hardening-2 … hardening-47 và các bộ nghiệp vụ).
- E2E Playwright `e2e/` (5 luồng doanh thu).
- Kịch bản CI: `check-secrets`, `check-licenses`, `check-date-format`, `check-web-listeners`, `check-client-imports`, `check-console`, `check-print-i18n`, `check-unused-deps`, `check-env-example`.
- Sau khôi phục bản sao lưu: `deploy/backup/integrity-checks.sql` (chạy tự trong `verify-restore.sh` và `verify-backup-sandbox.sh`).

## Kết quả kiểm chứng cuối (Phase 180)

Chạy ngày 13/12/2026 trên nhánh Phase 177–180 (gồm mọi PR chờ gộp trước đó):

| Kiểm chứng | Kết quả |
|---|---|
| `prisma validate`, `check-migrations.mjs` | Đạt, 100 migration, không lệnh phá dữ liệu |
| `migrate deploy` CSDL trống, `migrate diff` với schema | Đạt, không chênh lệch |
| `tsc --noEmit` api, web | Đạt |
| Build api (`npm run build`), web (`next build`) | Đạt |
| vitest `@lc/shared` | 42 tệp, 352/352 |
| Jest api (từng bộ) | 104 bộ, 445/446; bài lỗi `architecture.spec` (vòng phụ thuộc qua `omnichannel/`, có từ #127) đã sửa, chạy lại 4/4 |
| E2E Playwright | 5/5 luồng doanh thu |
| Kịch bản CI (env example 340 biến, ngày, listener, client imports, console, bản in, phụ thuộc thừa, giấy phép, khoá bí mật) | Đạt |
| `.env.example` khớp mã | Đạt (`check-env-example`) |

**HOÀN THÀNH 180 PHASE (FINAL 180-PHASE COMPLETION):** 45 phần, 180 phase đã có mã, ràng buộc và kiểm chứng; Phase 1–164 đã gộp, Phase 165–180 chờ gộp theo thứ tự #125 → #126 → #127 → #128 → #129 → #130 → PR Phase 177–180.

## Chứng nhận hoàn thành Phase 1–180

Xác nhận 180 phase đã có mã, ràng buộc và kiểm chứng như trên; các mục "Cần chủ đầu tư quyết" trong bảng ký duyệt là tham số vận hành, không chặn nghiệm thu kỹ thuật. Ký sau khi mọi PR đến PR Phase 177–180 đã gộp và bản cập nhật máy chạy ổn định.

| Vai trò | Họ tên | Ngày | Chữ ký |
|---|---|---|---|
| Chủ đầu tư / Giám đốc | | | |
| Kế toán trưởng | | | |
| Quản lý vận hành chuỗi | | | |
| Phụ trách CNTT | | | |
