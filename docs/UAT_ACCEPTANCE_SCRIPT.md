# Kịch bản nghiệm thu vận hành (UAT)

Phase 40. Mỗi bộ phận chạy các ca dưới đây trên máy thử (staging) bằng **tài khoản của chính mình**, không dùng tài khoản quản trị.
Ghi Đạt / Không đạt, ngày, người thử. Không đạt: chụp màn hình, ghi mã đặt phòng / folio, báo quản trị.
Trước khi bắt đầu: sao lưu CSDL; ngày kinh doanh của cơ sở thử khớp ngày thật; phòng thử ở trạng thái Sạch.

Ký hiệu cột "Kỳ vọng" là điều phải thấy; nếu hệ thống cho làm khác đi là **Không đạt**.

## A. Lễ tân

| # | Bước | Kỳ vọng | Kết quả |
|---|---|---|---|
| A1 | Tạo đặt phòng 2 đêm, chọn ăn sáng BB, mã giá BAR | Có mã đặt phòng; giá từng đêm theo mã giá; ăn sáng hiện trên đặt phòng và danh sách ăn sáng | |
| A2 | Tạo đặt phòng ngày có giới hạn "tối thiểu 2 đêm" nhưng chỉ đặt 1 đêm | Bị chặn "Vi phạm giới hạn bán". Tài khoản quản lý: tạo được khi nhập lý do | |
| A3 | Nhập giá tay thấp hơn giá sàn | Lễ tân bị chặn; quản lý tạo được với lý do ≥ 10 ký tự | |
| A4 | Nhận phòng vào phòng Bẩn | Bị chặn; quản lý nhận được với lý do | |
| A5 | Quét CCCD / hộ chiếu khi nhận phòng | Điền họ tên, số giấy tờ, ngày sinh; khai báo lưu trú có khách | |
| A6 | Thu cọc tiền mặt, chuyển khoản, VietQR | Folio ghi đúng phương thức; VietQR tự khớp khi tiền về | |
| A7 | Ghi sự cố trong kỳ ở (hỏng đồ) rồi trả phòng | Trả phòng bị chặn tới khi xử lý / xác nhận sự cố | |
| A8 | Trả phòng, thanh toán đủ, xuất hoá đơn | Folio về 0, đóng; hoá đơn điện tử đúng tiền, đúng thuế suất | |
| A9 | Huỷ một khoản thu đã ghi | Bắt nhập lý do ≥ 10 ký tự; dòng đảo âm; nhật ký có người, giờ, lý do | |
| A10 | Đặt phòng online trên /book, không chuyển khoản trong 20 phút | Đặt phòng tự huỷ, phòng trả lại để bán | |
| A11 | Khách trả ngoại tệ bằng thẻ | Nhập số VND thực nhận; chênh lệch nhỏ khép bằng "Khép chênh lệch tỷ giá" | |

## B. Buồng phòng

| # | Bước | Kỳ vọng | Kết quả |
|---|---|---|---|
| B1 | Sau trả phòng, xem danh sách phòng cần dọn | Phòng vừa trả ở trạng thái Bẩn, ưu tiên phòng có khách đến hôm nay | |
| B2 | Dọn xong, đánh dấu Sạch trên điện thoại | Lễ tân thấy ngay (không tải lại trang) | |
| B3 | Báo hỏng, chuyển phòng sang OOO có mã phiếu bảo trì | Phòng không bán được, không nhận phòng được | |
| B4 | Lập biên bản giao đồ vải đi giặt và nhận về | Số lượng lệch hiện trong báo cáo hao hụt | |
| B5 | Phân phòng cho nhân viên buồng | Nhân viên chỉ thấy phòng được giao | |

## C. Thu ngân (nhà hàng, spa, lễ tân)

| # | Bước | Kỳ vọng | Kết quả |
|---|---|---|---|
| C1 | Mở ca, thu tiền, đóng ca có đếm tiền | Chênh lệch tiền mặt hiện rõ; ca đã đóng không sửa được | |
| C2 | Ghi nợ món ăn vào phòng khách đang ở | Dòng hiện trên folio phòng; phòng "không cho ghi nợ" bị chặn | |
| C3 | Bán phiếu quà tặng 500.000, dùng 300.000 ở nhà hàng | Số dư phiếu còn 200.000; dùng quá số dư bị chặn | |
| C4 | Hai máy cùng dùng một phiếu một lúc | Chỉ một lần thành công | |
| C5 | Huỷ / giảm giá nhiều lần trong một ca | Quản lý nhận cảnh báo bất thường | |

## D. Kiểm toán đêm

| # | Bước | Kỳ vọng | Kết quả |
|---|---|---|---|
| D1 | Xem trước Night Audit | Liệt kê khách chưa đến, chưa trả phòng, folio lệch | |
| D2 | Chạy Night Audit | Ghi tiền phòng từng đêm, tách ăn sáng / gói, sang ngày kinh doanh mới; chỉ một người chạy được một lúc | |
| D3 | Sửa một dòng folio của ngày đã chốt | Bị chặn; chỉ ghi điều chỉnh ở ngày đang mở | |
| D4 | Tải tệp MISA của đêm vừa chạy | Bút toán cân, đúng tài khoản 131 / 511x / 3387 / 33311 | |

## E. Kho, đồ vải, mua hàng

| # | Bước | Kỳ vọng | Kết quả |
|---|---|---|---|
| E1 | Nhập kho theo phiếu mua hàng | Tồn tăng, giá vốn cập nhật | |
| E2 | Xuất kho cho buồng phòng theo định mức | Báo cáo chi phí trên phòng có khách (CPOR) | |
| E3 | Kiểm kê, lệch số | Phiếu điều chỉnh có lý do, người duyệt | |

## F. Kế toán

| # | Bước | Kỳ vọng | Kết quả |
|---|---|---|---|
| F1 | Cân đối phát sinh tháng | Tổng Nợ = tổng Có; khớp tổng hợp doanh thu theo thuế suất | |
| F2 | Đảo một bút toán do chính mình lập | Bị chặn; người khác đảo được | |
| F3 | Khoá kỳ, rồi thử ghi vào kỳ đã khoá | Bị chặn | |
| F4 | Báo cáo "Nợ phiếu quà tặng chưa dùng" | Số còn nợ khớp số dư TK 3387 (sau Night Audit); phiếu hết hạn tách riêng | |
| F5 | Công nợ đại lý quá hạn | Đại lý có hạn mức bị chặn ghi nợ mới | |
| F6 | Mở Cảnh báo bất thường | "Nhật ký hệ thống nguyên vẹn"; ghi lại mốc đầu chuỗi vào biên bản | |

## G. Phân quyền (chạy bằng từng tài khoản thật)

| # | Bước | Kỳ vọng | Kết quả |
|---|---|---|---|
| G1 | Mỗi người mở "Quyền của tôi" | Đúng chức danh, đúng cơ sở | |
| G2 | Nhân viên spa / nhà hàng gõ thẳng địa chỉ /accounting, /night-audit | Báo không có quyền, không lỗi 500 | |
| G3 | Tài khoản kiểm toán độc lập | Xem được sổ sách, báo cáo, hoá đơn; mọi nút ghi báo không có quyền; không mở được hồ sơ khách | |
| G4 | Sau cập nhật máy, đăng nhập | Hộp "Có gì mới" hiện một lần, chỉ mục liên quan đến mình | |

## Ký nghiệm thu

| Bộ phận | Người thử | Ngày | Số ca đạt / tổng | Ký |
|---|---|---|---|---|
| Lễ tân | | | / 11 | |
| Buồng phòng | | | / 5 | |
| Thu ngân | | | / 5 | |
| Kiểm toán đêm | | | / 4 | |
| Kho | | | / 3 | |
| Kế toán | | | / 6 | |
| Phân quyền | | | / 4 | |
| Giám đốc duyệt đưa vào vận hành | | | | |
