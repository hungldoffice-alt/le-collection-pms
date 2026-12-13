# Khoá sổ năm tài chính và số dư đầu năm (Phase 136)

Năm tài chính theo hồ sơ thuế của công ty (`statutory_profiles` COMPANY, tháng kết thúc năm; mặc định tháng 12).

## Điều kiện khoá

- Đủ 12 tháng của năm đã khoá sổ kỳ (`accounting_periods` CLOSED);
- tổng phát sinh Nợ = Có trong năm;
- số dư TK 911 đến ngày cuối năm bằng 0 (đã kết chuyển hết);
- năm trước (nếu có số liệu) đã khoá sổ năm;
- năm chưa khoá.

Thiếu → `409 YEAR_CLOSE_BLOCKED` kèm danh sách.

## Khoản chuyển sang

Tại ngày cuối năm, theo cơ sở, đặt cạnh nhau số sổ cái và sổ chi tiết:

- **Phải thu** (131, số dư Nợ theo đối tượng), **phải trả** (331, số dư Có theo đối tượng);
- **Tiền cọc**: tiền cọc đã nhận đến hết năm của đặt phòng đến sau ngày cuối năm (trừ đặt phòng đã huỷ trước đó);
- **Điểm thưởng** còn phải trả (giá trị lô đã tích trừ đã dùng);
- **Kho**: sổ cái 151–158 so với thẻ kho (tồn cuối từng mặt hàng ở từng kho).

Kho lệch giữa sổ cái và thẻ kho → `409 YEAR_CLOSE_VARIANCE`: xử lý chênh lệch trước, hoặc xác nhận và ghi giải trình từ 10 ký tự (lưu cùng bản chốt).

## Khi khoá

- Chốt **số dư đầu năm sau** (`opening_balances`) theo tài khoản (tài sản, nợ phải trả, vốn chủ), cơ sở, đối tượng, nhóm (phải thu, phải trả, nhận trước, kho, khác); dấu kiểm SHA-256 của bảng số dư.
- Ghi **Nợ 4212 / Có 4211** (lãi; lỗ thì ngược lại) theo cơ sở, ngày đầu năm sau, `sourceRef FY:<năm>:4212`, nếu tháng đầu năm sau còn mở; nếu đã khoá thì ghi sau bằng nút "Ghi bút toán chuyển 4212 → 4211".
- Bản chốt, số dư đầu năm, khoản chuyển sang không sửa, không xoá (trigger `fiscal_year_closes_guard`, `append_only_guard`).
- **Không mở lại được tháng nào của năm đã khoá**, kể cả quản trị (API `409 FISCAL_YEAR_CLOSED`, trigger `accounting_periods_year_guard`). Sai sót điều chỉnh vào năm sau.
- **Kiểm lại** so số dư sổ cái hiện tại tại ngày cuối năm với bảng đã chốt, liệt kê chênh lệch.

## Quyền

- Khoá năm, ghi chuyển 4212: `GL.YEAR.CLOSE` (quản trị hệ thống, chức danh kế toán trưởng FC, KTT; không có ở kế toán viên tổng hợp), vai trò toàn chuỗi. Xem: `GL.YEAR.CLOSE` hoặc `GL.PERIOD`.
- Chức danh đã tạo trước bản cập nhật **không tự có quyền mới**: quản trị tích `GL.YEAR.CLOSE` cho kế toán trưởng ở Chức danh, phân quyền.

## Màn hình, API

- **Back office → Khoá sổ năm, số dư đầu năm** (`/accounting/year-end`), tải Excel / CSV số dư đầu năm để nhập MISA.
- API: `GET accounting/fiscal-years/:year`, `POST accounting/fiscal-years/:year/close {acknowledgeVariances, note}`, `POST accounting/fiscal-years/:year/retained-transfer`, `GET accounting/fiscal-years/:year/opening-balances?category`, `GET accounting/fiscal-years/:year/verify`, `GET accounting/fiscal-years/:year/opening-balances/export?format`.
