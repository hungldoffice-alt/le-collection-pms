# Nước thải và chất thải nguy hại (Phase 137)

Trang **Vận hành → Nước thải, chất thải nguy hại** (`/maintenance/environment`), quyền `HK.ENV` (vai trò quản lý; chức danh mẫu Kỹ thuật `ENG`).
Chức danh đã tạo trước bản cập nhật **không tự có quyền mới**: quản trị vào Chức danh, phân quyền, tích `HK.ENV` cho kỹ thuật.

## Trạm xử lý nước thải

- Quản lý cơ sở khai báo trạm (`wastewater_plants`): mã, loại (sinh hoạt, xưởng giặt, khác), công suất thiết kế (m³/ngày), số giấy phép môi trường.
- Giới hạn xả thải:
  - **QCVN 14:2025/BTNMT** (Thông tư 05/2025/TT-BTNMT, hiệu lực 01/09/2025), bảng 2, cột A / B / C. Mặc định cột **B** (chưa xác định vùng xả).
    pH 5–9; BOD5 30/35/40; COD 80/90/100; TSS 50/60/70; amoni 6/8/10; tổng N 25/30/40; tổng P 4/6/10 (nguồn tiếp nhận không phải ao hồ); coliform 3.000/5.000/5.000; dầu mỡ 10/15/20.
  - Giấy phép môi trường chặt hơn: điền ô giới hạn riêng, ô điền thay giá trị quy chuẩn.
  - **Theo giấy phép (CUSTOM)**: chỉ dùng giới hạn tự khai; bắt buộc số giấy phép và ít nhất một giới hạn. Xưởng giặt (nước thải công nghiệp) và trạm xả vào ao hồ nên khai theo giấy phép.
  - Cơ sở đang hoạt động trước 01/09/2025 có thể tiếp tục áp QCVN 14:2008 tới 31/12/2031: khai theo giấy phép với giới hạn cũ.
- Không đổi mã trạm; ngừng trạm bằng bỏ tích "Đang vận hành".

## Nhật ký vận hành ngày

- Mỗi trạm một nhật ký một ngày (`wastewater_logs`): lưu lượng xả, pH vào / ra, hoá chất đã dùng; kết quả phòng thí nghiệm (BOD5, COD, TSS, amoni, tổng N, tổng P, coliform, dầu mỡ) khi có phiếu. Có số phòng thí nghiệm thì bắt **số phiếu kết quả** (`400 LAB_REF_REQUIRED`).
- Ngày nhật ký không sau ngày kinh doanh, không cũ quá 62 ngày. Trùng ngày → 409.
- **Chỉ ghi thêm** (trigger `append_only_guard`): sai thì ghi **bản sửa** cho bản gốc cùng ngày, có lý do từ 10 ký tự; mỗi bản gốc một bản sửa, không sửa bản sửa. Sổ tháng hiện bản sửa thay bản gốc.
- Vượt giới hạn (pH ngoài khoảng, chỉ tiêu lớn hơn giới hạn, lưu lượng vượt công suất thiết kế) → ghi `env_exceedances`, mở **một phiếu sửa chữa** (`work_orders`, CORRECTIVE) cho cả lần đo, báo realtime `env.exceedance` và webhook (`ENV_WEBHOOK_URL`, không có thì `MAINTENANCE_WEBHOOK_URL`, `ALERT_WEBHOOK_URL`).
- Đóng sự cố: ghi biện pháp khắc phục từ 10 ký tự. Đã đóng thì không sửa (`ENV_EXCEEDANCE_LOCKED`).
- Tải sổ nhật ký tháng Excel / CSV: `GET properties/:pid/wastewater-logs/export?month=YYYY-MM&format=xlsx|csv`.

## Chất thải nguy hại (CTNH)

- Ghi lô (`hazardous_waste_manifests`, mã `CTNH<yymm>-####`): loại (bóng huỳnh quang, pin, ắc quy chì, bao bì hoá chất, dầu thải, mực in, điện tử, y tế, khác), **mã CTNH** dạng `16 01 06` (danh mục theo Thông tư 02/2022/TT-BTNMT; mã gợi ý theo loại chỉ để tham khảo), khối lượng kg, số cái, ngày bắt đầu lưu giữ, nơi lưu giữ.
- Lưu giữ tối đa **1 năm** (`HAZWASTE_MAX_STORE_DAYS` 365, theo Nghị định 08/2022/NĐ-CP), báo trước `HAZWASTE_WARN_DAYS` (30) ngày.
- **Chuyển giao**: ngày, đơn vị thu gom, số giấy phép xử lý CTNH, số chứng từ. Sau khi ghi không sửa được (`HAZWASTE_LOCKED`), chỉ ghi thêm một lần **ngày nhận lại liên chứng từ** và **bản scan**. Liên chứng từ quá 6 tháng chưa về → cảnh báo.
- Bản scan (ảnh, PDF) lưu nhóm tệp `ENVIRONMENT`: riêng tư, niêm phong (không mở qua thư viện ảnh), chỉ mở qua chứng từ, mỗi lần mở ghi nhật ký và kiểm SHA-256.
- Huỷ lô ghi nhầm: chỉ quản lý, chỉ lô đang lưu giữ, lý do từ 10 ký tự. Không xoá lô.

## Kiểm tra định kỳ

Mỗi `ENV_CHECK_INTERVAL_MS` (3 giờ; 0 = tắt), hoặc quản lý bấm kiểm tra (`POST properties/:pid/environment/check`):
- trạm đang chạy chưa ghi nhật ký hôm qua → `env.log_missing`;
- CTNH sắp / quá hạn lưu giữ, liên chứng từ quá 6 tháng → `env.hazwaste`.
Mỗi việc báo một lần (ghi nhật ký `env.log_missing_alert`, `env.haz_alert`).

## API

`GET properties/:pid/environment` · `POST properties/:pid/wastewater-plants` · `PUT wastewater-plants/:id` · `POST wastewater-plants/:id/logs` ·
`POST env-exceedances/:id/resolve` · `POST properties/:pid/hazardous-waste` · `POST hazardous-waste/:id/transfer|returned|void|scan` · `GET hazardous-waste/:id/scan`.

## Không làm

- Không nối thiết bị đo trực tuyến (quan trắc tự động): số liệu nhập tay hoặc theo phiếu phòng thí nghiệm.
- Không tự gửi báo cáo cho Sở Tài nguyên và Môi trường; sổ và chứng từ để xuất trình khi kiểm tra, lập báo cáo công tác bảo vệ môi trường hằng năm.
