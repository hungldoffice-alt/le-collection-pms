# Sổ tiền cọc

Bản sửa 5 sau đánh giá tài liệu kiến trúc (13/12/2026). Trước đây cọc khách trả trước nằm chung TK 131 với phải thu của khách,
bảng cân đối bù trừ hai khoản và không có sổ nào cho biết cọc đang giữ của ai.

## Cách ghi sổ

- Lễ tân thu cọc như cũ (khoản thu có "Tiền cọc"): Kiểm toán đêm ghi Nợ 1111/1121/13881/13882 / Có 131.
- Cuối mỗi Kiểm toán đêm (sau bút toán doanh thu, phiếu quà tặng), PMS:
  1. tính cọc còn giữ của từng đặt phòng chưa nhận phòng, hoặc đã huỷ, không đến mà chưa hoàn hết
     (số dư Có của các folio, chỉ đặt phòng có khoản cọc);
  2. ghi một lần chụp vào `deposit_ledger_runs` và từng đặt phòng vào `deposit_ledger_snapshots` (chỉ ghi thêm);
  3. kết chuyển chênh lệch so với số dư TK 131 đối tượng `DEPOSIT` của cơ sở (chứng từ TH, nguồn `DEPOSIT_LEDGER`,
     `NA-DEP:<id Kiểm toán đêm>`): cọc tăng thì Nợ 131 (khách) / Có 131 (DEPOSIT), cọc giảm thì ngược lại.
- Vì vậy sau mỗi Kiểm toán đêm, số dư 131 DEPOSIT = tổng sổ cọc. Bảng cân đối B01 tách dư Có của đối tượng DEPOSIT sang
  chỉ tiêu 312. Bảng tuổi nợ 131 hiện dòng "Tiền cọc khách trả trước".
- Lần Kiểm toán đêm đầu tiên sau khi cập nhật kết chuyển một lần toàn bộ cọc đang giữ.
- Không mở tài khoản con 1312: TK 131 đã có phát sinh nên không mở chi tiết được; dùng đối tượng công nợ thay thế.

## Xem sổ

Kế toán, **Sổ tiền cọc** (`/accounting/deposit-ledger`, API `GET properties/:id/deposit-ledger?from&to`, kế toán và quản lý):
đầu kỳ, nhận cọc, hoàn / huỷ, phí huỷ và không đến (mất cọc), cấn trừ khi nhận phòng, cuối kỳ theo từng đặt phòng; ô đối chiếu
với TK 131 DEPOSIT (đỏ khi lệch, thường do bút toán tay vào đối tượng này); số đang giữ lúc này.

"Cấn trừ khi nhận phòng" là phần còn lại của biến động (đầu kỳ + nhận − hoàn − phí − cuối kỳ). Với khách đã nhận phòng, chỉ tính
phát sinh trước ngày đến.

Test: `apps/api/test/deposit-ledger.spec.ts`.
