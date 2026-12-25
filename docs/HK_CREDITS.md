# Điểm công buồng phòng và chia phòng cân bằng (Phase 121)

## Điểm công theo loại việc

Mỗi phòng cần dọn hôm nay có một loại việc và điểm công (100 = 1,00 công, một phòng khách trả tiêu chuẩn):

| Loại việc | Khi nào | Mặc định |
|---|---|---|
| `CHECKOUT_DIRTY` Phòng khách trả | Phòng bẩn của khách trả hôm nay / vừa trả, hoặc phòng trống bẩn | 100 |
| `STAY_OVER` Phòng khách ở tiếp | Phòng bẩn có khách đang ở | 50 |
| `DEEP_CLEAN` Tổng vệ sinh | Phòng được đánh dấu "Cần tổng vệ sinh" và không có khách ở | 200 |
| `VILLA_TURNOVER` Biệt thự khách trả | Phòng ngủ trong biệt thự | 150 |

Quản lý đổi điểm ở **Buồng phòng → Phân công → Điểm công** (quyền `HK.CREDIT`, ghi nhật ký `hk.credit_weights`), mỗi loại 10–1000. Điểm lưu theo từng cơ sở.

## Chia cân bằng

- Người nhận việc: nhân viên buồng phòng có **ca làm** (lịch phân ca, loại SHIFT) ngày kinh doanh. Ngày đó chưa có lịch phân ca buồng phòng thì lấy mọi nhân viên buồng phòng của cơ sở (màn hình ghi rõ).
- Phòng **đang dọn** giữ nguyên người, tính vào khối lượng của người đó.
- Thuật toán cố định (cùng đầu vào ra cùng kết quả): phòng nặng trước, giao cho người đang nhẹ nhất; sau đó chuyển / đổi từng phòng giữa người nặng nhất và nhẹ nhất khi làm giảm chênh lệch.
- Mục tiêu lệch trung bình không quá `HK_BALANCE_CORRIDOR_PCT` (mặc định 10%). Không chia được trong khoảng đó (ví dụ 3 phòng cho 2 người) thì màn hình báo "lệch X%" nhưng vẫn cho áp dụng.
- **Xem trước** không ghi gì (ai trong bộ phận cũng xem được); **Áp dụng** cần `HK.ASSIGN`, ghi đè phân công hôm nay của các phòng được chia, ghi nhật ký `hk.auto_assign` và báo realtime `hk.assigned`.

## Thứ tự dọn

1. Nhóm ưu tiên: phòng khách đến hôm nay chưa sạch → phòng khách trả → phòng khách ở tiếp bẩn → phòng trống bẩn.
2. Trong nhóm: phòng **lễ tân báo dọn gấp** (nút ở Quầy lễ tân, `POST reservations/:id/rush-clean`, chỉ khách đến hôm nay chưa nhận phòng) lên đầu, rồi khách **VIP** hoặc **xin nhận phòng sớm** lên trước.
3. Rồi giờ đến dự kiến (ETA) sớm hơn; phòng không có giờ đến xếp sau.

Lễ tân bật "Khách xin nhận phòng sớm" hoặc sửa giờ đến trên trang đặt phòng: màn Buồng phòng của mọi máy tự xếp lại (realtime `hk.queue`, kèm làm mới 20 giây/lần).

## Tổng vệ sinh

`POST /api/rooms/:id/deep-clean {due}` (quyền `HK.ASSIGN`). Phòng đang sạch / đã kiểm khi được yêu cầu thì chuyển **Bẩn** để lễ tân không xếp khách vào giữa lúc dọn. Phòng chuyển Sạch / Đã kiểm thì hết yêu cầu và ghi `last_deep_clean_at`.

## API

| Đường dẫn | Ghi chú |
|---|---|
| `GET properties/:pid/housekeeping/credits` | điểm từng loại |
| `PUT properties/:pid/housekeeping/credits` | `HK.CREDIT` |
| `GET properties/:pid/housekeeping/on-duty` | người trong ca |
| `POST properties/:pid/housekeeping/auto-assign {apply}` | xem trước / áp dụng |
| `POST rooms/:id/deep-clean {due}` | `HK.ASSIGN` |
