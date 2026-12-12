# Quy tắc tự động (Phase 124)

Mỗi cơ sở có quy tắc dạng **Khi** (sự kiện) **nếu** (điều kiện) **thì** (hành động duyệt sẵn). Quản lý tạo ở trang **Quy tắc tự động** (quyền `SYS.AUTOMATION`).

## Sự kiện

Có đặt phòng mới (kể cả đặt trên web), khách nhận phòng, khách trả phòng, buồng phòng đổi trạng thái phòng, thu tiền vào folio (kể cả tiền chuyển khoản tự khớp).

## Điều kiện

Chỉ trên các trường liệt kê sẵn của từng sự kiện (hạng VIP, nhãn khách, khách quay lại, quốc tịch, số đêm, người lớn / trẻ em, loại kênh, tên kênh, hạng phòng, bữa ăn, tiền phòng cả kỳ, số ngày đặt trước, giờ đến, xin nhận sớm, yêu cầu đặc biệt; trạng thái phòng mới, số phòng, khách đến hôm nay; số tiền, hình thức thu) với phép so sánh cố định. Không có biểu thức hay mã chạy được. "Mọi điều kiện" hoặc "một trong các điều kiện".

## Hành động duyệt sẵn

| Hành động | Dùng với | Làm gì |
|---|---|---|
| Gắn nhãn hồ sơ khách | sự kiện đặt phòng | thêm nhãn (2–30 ký tự), ghi nhật ký |
| Báo bộ phận | mọi sự kiện | thông báo trên màn hình bộ phận (lễ tân, buồng phòng, bếp…), có thể "khẩn"; nội dung có biến `{code}` `{guest}` `{room}` `{eta}` `{nights}` `{toStatus}` `{amount}` |
| Yêu cầu đồ chào mừng | đặt phòng mới, nhận phòng | tạo yêu cầu cho bếp / buồng phòng theo gói duyệt sẵn (trái cây, nước, bánh sinh nhật, hoa, trang trí, đồ trẻ em, chuẩn bị giường tối). **Không ghi phí vào folio** |
| Dọn phòng trước | đặt phòng mới | đánh dấu "xin nhận sớm" để buồng phòng xếp lên trước |

Không có hành động nào ghi folio, đổi giá, giảm giá, thu / hoàn tiền: quy tắc không thể vượt ngưỡng duyệt tài chính hay giá sàn.

## An toàn khi chạy

- Chạy **sau khi** thao tác gốc đã lưu; lỗi của quy tắc không làm hỏng thao tác của người dùng.
- Mỗi quy tắc chạy **một lần** cho mỗi sự kiện của mỗi đối tượng (đổi trạng thái phòng: một lần mỗi phòng, trạng thái, ngày).
- Trần số lần mỗi ngày (mặc định 200, 1–1000).
- Mỗi lần chạy ghi nhật ký (không sửa, không xoá): quy tắc, đối tượng, kết quả từng hành động.
- Tắt toàn hệ thống: `AUTOMATION_ENABLED=off`.

## Sửa, ngừng, thử

- Sửa = **phiên bản mới** cùng mã (QT001, QT002…); bản cũ ngừng, giữ lịch sử. Quy tắc không xoá; đã ngừng thì không bật lại (tạo phiên bản mới).
- **Thử trước** với một mã đặt phòng có sẵn: cho biết khớp hay không và dữ liệu dùng để so; không thực hiện hành động nào.
- Tạo, phiên bản mới, ngừng đều ghi nhật ký.
