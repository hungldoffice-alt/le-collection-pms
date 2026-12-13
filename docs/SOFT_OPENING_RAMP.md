# Mở bán dần và tuyển dụng trước khai trương (Phase 164)

Trang **Khai trương cơ sở mới** (`/opening`), thẻ **Mở bán dần** và **Tuyển dụng**.

## Mở bán dần

- Quản lý có `RM.RAMP` khai các giai đoạn: từ đêm nào, bán tối đa bao nhiêu phần trăm số phòng đang dùng (vd 30% → 60% → 100%). Giai đoạn phải tăng dần theo ngày và phần trăm, giai đoạn cuối 100%.
- Mỗi đêm trong giai đoạn dưới 100%: trần = số phòng đang dùng × phần trăm, làm tròn xuống. Giữ phòng làm vượt trần bị từ chối (`RAMP_CAP_EXCEEDED`) ở mọi đường tạo đặt phòng (lễ tân, trang đặt phòng, kênh, gia hạn). Khách đang ở đổi phòng không bị chặn.
- Trong các đêm đang mở bán dần không mở bán vượt (`RAMP_NO_OVERBOOK`).
- Giai đoạn đã bắt đầu (trước ngày kinh doanh của cơ sở) không sửa, không xoá (`RAMP_PAST_LOCKED`).
- Trang hiển thị 8 tuần tới theo tuần: trần mỗi đêm, số phòng đã bán cao nhất, số đêm đã đủ trần.
- `RAMP_GUARD=off` chỉ hiển thị, không chặn.

## Tuyển dụng theo mốc

- Quản lý, nhân sự có `HR.PREOPENING` khai số người cần cho từng bộ phận trước một ngày (FO, HK, FB, KITCHEN, SPA, ENG, SEC, ADMIN).
- Đã nhận việc = nhân viên đang làm hoặc nghỉ phép của cơ sở, cùng mã bộ phận, ngày vào làm không sau mốc.
- Tình trạng: **Đủ người**, **Còn thời gian**, **Sắp tới hạn còn thiếu** (còn ≤ `PREOPENING_HIRING_ALERT_DAYS` ngày, mặc định 14), **Quá hạn còn thiếu**. Hai mức sau tạo cảnh báo nhân sự `PREOPENING_HIRING_GAP` (mỗi mốc một lần mỗi mức).
- Mốc đã qua không xoá được (giữ để đối chiếu).

## Giới hạn

- Trần tính theo số phòng của cả cơ sở, không theo từng hạng phòng.
- Không tự đóng / mở bán trên kênh OTA (quy tắc không đẩy dữ liệu sang OTA): kênh nhận lỗi khi giữ phòng vượt trần.
