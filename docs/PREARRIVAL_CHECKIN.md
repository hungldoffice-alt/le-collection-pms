# Nhận phòng trước (Phase 167)

Trang **Lễ tân → Nhận phòng trước** (`/prearrival`), quyền `FO.PREARRIVAL` (mặc định lễ tân, quản lý). Trang khách: `/checkin/<mã>` (không cần đăng nhập, tiếng Việt và tiếng Anh).

## Liên kết

- Hộp thư đi gửi tin **Nhận phòng trước** (`PREARRIVAL_CHECKIN`) cho đặt phòng đã xác nhận, `PRE_ARRIVAL_DAYS` ngày trước ngày đến (mặc định 2, tức 48 giờ), cùng giờ gửi 8–21h như các tin khác. Tắt bằng `PREARRIVAL_LINK=off`.
- Lễ tân bấm **Lấy liên kết** để sao chép liên kết gửi tay (Zalo, email). Mỗi đặt phòng một liên kết; lấy lại không đổi mã.
- Liên kết đóng khi khách đã nhận phòng, đặt phòng huỷ hoặc quá ngày trả phòng (`PREARRIVAL_CLOSED`).

## Khách tự khai

- **Người ở**: họ tên, ngày sinh, giới tính, quốc tịch, loại và số giấy tờ (có nút quét CCCD / hộ chiếu trên điện thoại). Ghi vào danh sách người ở với cờ **khách tự khai**, dùng để điền sẵn khai báo lưu trú. Lễ tân vẫn đối chiếu giấy tờ thật lúc nhận phòng.
- **Giờ đến** (giờ:phút), **số hiệu chuyến bay**.
- **Xe đón** (tắt bằng `PREARRIVAL_PICKUP=off`): tạo phiếu đưa đón ở trạng thái **Khách yêu cầu**, điểm đón `PREARRIVAL_PICKUP_PLACE`; lễ tân báo giá, xếp xe.
- **Spa**: chọn dịch vụ của cơ sở và spa trong chuỗi, ngày, giờ. Tạo yêu cầu khách cần xử lý trong `PREARRIVAL_REQUEST_SLA_MIN` phút (mặc định 120).
- **Ghi chú**, đồng ý xử lý dữ liệu cá nhân (bắt buộc).

Khách sửa lại được đến khi lễ tân đã nhập người ở hoặc đã khai báo lưu trú (`PREARRIVAL_LOCKED`).

## Bảng lễ tân

Xem khách đến trong 3 / 7 / 14 ngày với trạng thái: chưa tạo liên kết, đã gửi chưa mở, khách đã mở, khách đã khai chờ xem, lễ tân đã xem. Bấm **Đã xem** sau khi kiểm tra.

## Dữ liệu cá nhân

Trang khách không hiện lại số giấy tờ đã khai. Ẩn danh khách xoá ghi chú, chuyến bay, giờ đến đã khai.
