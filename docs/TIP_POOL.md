# Quỹ tip điện tử và chia theo giờ công (Phase 138)

## Tip điện tử

- Tip khách trả qua **thẻ, VietQR, chuyển khoản** vào tài khoản công ty là tiền **thu hộ** nhân viên, không phải doanh thu, không xuất hoá đơn.
- Ghi ở **Nhân sự → Chia phí phục vụ → Tip và trọng số bộ phận** (`/sc?tab=tips`), quyền `HR.TIP` (quản lý, kế toán; chức danh mẫu Kế toán lương). Thu ngân muốn ghi thì quản trị cấp `HR.TIP`.
- Bút toán khi ghi: **Nợ 1121 / Có 3388** ngày kinh doanh (`source TIP`, `sourceRef TIP:<id>`). Huỷ: lý do từ 10 ký tự, bút toán đảo **Nợ 3388 / Có 1121** (`TIPV:<id>`).
- Ghi người được tip nếu khách tip đích danh; bỏ trống thì vào **quỹ tip chung**. Tối đa 50 triệu đồng một dòng.
- Dòng tip không sửa, không xoá (trigger `guest_tips_guard`, `TIP_LOCKED`). Kỳ chia tháng đã duyệt thì không ghi, không huỷ tip của tháng (`409 SC_PERIOD_APPROVED`).
- Tip tiền mặt nhân viên nhận tay không ghi vào hệ thống. Tip đã ghi trên lịch hẹn spa vẫn là tip riêng của kỹ thuật viên (bảng kê spa, Phase 125), không ghi lại ở đây để khỏi trùng; nguồn "Spa" ở đây dành cho tip điện tử thu ở quầy spa chưa ghi trên lịch hẹn (chọn kỹ thuật viên nếu khách tip đích danh).

## Kỳ chia phí phục vụ

- Quỹ phí phục vụ vẫn lấy từ phí phục vụ các dòng folio **đã chạy Night Audit** trong tháng (ghi nhận theo ngày phát sinh), trừ phần giữ lại.
- Hai cách chia, chọn khi tạo kỳ:
  - **Theo ngày công** (như cũ): điểm = hệ số bậc × ngày công × KPI.
  - **Theo giờ công đã chấm**: điểm = hệ số bậc × **trọng số bộ phận** × **giờ công** × KPI.
    - Giờ công lấy từ bảng công (`attendance`) các ngày **có mặt**; ngày chấm tay không có giờ thì tính số công × 8 giờ. Ngày **vắng không phép** không có giờ công và được đếm riêng trên bảng chia.
    - Trọng số bộ phận (`sc_dept_weights`, 0,1 đến 3, mặc định 1) do quản lý đặt; đổi trọng số ghi nhật ký.
    - Duyệt cần **bảng công tháng đã khoá** (`409 TIMESHEET_NOT_LOCKED`).
- Tip của tháng: tip đích danh cho người có trong kỳ trả thẳng người đó; tip chung (và tip đích danh cho người không có trong kỳ) chia cùng tỉ lệ điểm. Chia số dư lớn nhất nên tổng khớp từng đồng.
- Duyệt kỳ: bút toán **Nợ 3388 / Có 334** cho quỹ phí phục vụ và cho tip (cùng `SC:<id>`), gắn các dòng tip vào kỳ.
- Bảng lương: tiền chia vào lương = SC + tip (chịu thuế TNCN). File CSV kỳ chia có cột giờ công / ngày công, vắng, trọng số, SC, tip, tip đích danh, tổng chịu thuế.

## API

`GET|POST properties/:pid/guest-tips` · `POST guest-tips/:id/void` · `GET|PUT properties/:pid/sc-dept-weights` · `POST properties/:pid/sc-periods {month, retainPct, basis: DAYS|HOURS}`.

## Khác spec

- Spec ghi "phí phục vụ đã thu (settled)": hệ thống giữ cách tính theo dòng folio đã chốt sổ (dồn tích), vì folio khách công ty, đại lý trả sau thì phí phục vụ vẫn thuộc tháng phát sinh.
