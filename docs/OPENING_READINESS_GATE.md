# Cổng sẵn sàng khai trương (Phase 162)

Trang **Khai trương cơ sở mới → Sẵn sàng khai trương** (`/opening`).

Cơ sở mới tạo ở trạng thái **Đang chuẩn bị** (`SETUP`). Khi `READINESS_GATE` bật (mặc định), quản trị toàn chuỗi chỉ chuyển được sang **Đang hoạt động** (mở bán công khai, hiện trên trang đặt phòng) khi mọi hạng mục bắt buộc áp dụng được đã **được ký** và bằng chứng tự kiểm vẫn đạt lúc chuyển (`READINESS_GATE_BLOCKED`, thông báo liệt kê hạng mục còn thiếu).

## Hạng mục bắt buộc

| Hạng mục | Tự kiểm | Áp dụng |
|---|---|---|
| Đăng ký kinh doanh, giấy phép lưu trú | hồ sơ loại Giấy phép kinh doanh còn hạn trong kho hồ sơ pháp lý | mọi cơ sở |
| Nghiệm thu PCCC | hồ sơ PCCC còn hạn | mọi cơ sở |
| Giấy chứng nhận đủ điều kiện ANTT | hồ sơ ANTT còn hạn | cơ sở có phòng |
| Giấy chứng nhận VSATTP | hồ sơ VSATTP còn hạn | cơ sở có điểm bán ăn uống |
| Chạy thử PMS | có hạng phòng bán được, phòng, gói giá, tài khoản nhân viên | cơ sở có phòng |
| Kiểm tra kênh OTA | có nguồn đặt OTA đang dùng | cơ sở có phòng |
| Thử nhận tiền VietQR | pháp nhân có tài khoản nhận tiền (hoặc `VIETQR_ACCOUNT_NO`); hiện số lần nhận tiền thử thành công | mọi cơ sở |

Quản lý có thể thêm hạng mục riêng (không bắt buộc, có hạn và người phụ trách).

## Quy trình

1. Quản lý cơ sở có `PROP.READINESS` bấm **Đánh dấu xong** kèm ghi chú bằng chứng (số giấy, ngày kiểm tra, người kiểm tra). Bằng chứng tự kiểm chưa đạt thì không đánh dấu được (`READINESS_EVIDENCE_MISSING`).
2. Quản trị toàn chuỗi (bản này không có vai trò SUPER_ADMIN riêng; quản trị toàn chuỗi đóng vai trò đó) **Ký** từng hạng mục. Ký ghi nhật ký nhạy cảm và khoá hạng mục (`READINESS_LOCKED`, cả ở CSDL).
3. Hạng mục VSATTP, OTA hoặc hạng mục riêng không áp dụng: quản trị toàn chuỗi đánh dấu **Không áp dụng** với lý do ≥ 10 ký tự.
4. Đủ điều kiện: quản trị chuyển trạng thái ở **Công ty, cơ sở, thuế** (`/admin/company`).

Sau khai trương, danh mục chỉ để xem lại, không sửa được. Tạm ngừng rồi hoạt động lại không đi qua cổng này.

## Giới hạn

- Thử OTA chỉ kiểm có nguồn đặt OTA trong PMS; không gọi sang OTA (quy tắc chỉ đọc).
- Thử VietQR không tạo giao dịch thật; số lần nhận tiền thành công chỉ để tham khảo.
