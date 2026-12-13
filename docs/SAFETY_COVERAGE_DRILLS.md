# Người trực PCCC, cứu hộ, sơ cứu mỗi ca và diễn tập (Phase 170)

Thẻ **Trực an toàn, diễn tập** (`/hse?tab=coverage`). Xem: quản lý, nhân sự. Lưu quy định và ghi diễn tập: quyền `HSE.SAFETY`.

## Quy định người trực

Mỗi cơ sở, mỗi vai trò (Trực PCCC, Cứu hộ hồ bơi / bãi biển, Sơ cứu) một quy định: **tối thiểu mỗi ca** (1–20 người), **khung giờ** tuỳ chọn (vd hồ bơi 06:00–19:00; ca qua đêm được tính đúng), bật / tắt.

## Đối chiếu lịch xếp ca

Với `SAFETY_COVERAGE_DAYS` ngày tới (mặc định 7): mỗi ca có ít nhất một người được xếp × mỗi quy định đang bật có khung giờ giao với ca, đếm số người trong ca có chứng chỉ vai trò đó **còn hạn vào đúng ngày ca**. Thiếu người → dòng đỏ trên trang, cảnh báo `SAFETY_COVERAGE_GAP` (mức cao) và mục khẩn trên chuông của quản lý, nhân sự.

Người còn trong danh sách: đang làm, đang nghỉ phép, tạm đình chỉ (theo trạng thái hồ sơ nhân viên).

## Diễn tập

- Loại: thực tập phương án chữa cháy, thoát nạn (luôn bắt buộc); cứu đuối (khi có quy định cứu hộ); sơ cứu (khi có quy định sơ cứu).
- Ghi: ngày (không ở tương lai, trong 60 ngày gần nhất), thời lượng, **ít nhất 2 người tham gia**, tình huống giả định, nhận xét, có cơ quan chức năng chứng kiến hay không.
- Biên bản chỉ thêm, không sửa, không xoá.
- Chu kỳ `SAFETY_DRILL_MONTHS` (mặc định 12 tháng); còn 30 ngày là "Sắp đến hạn"; cảnh báo `SAFETY_DRILL_DUE`.

Chu kỳ 12 tháng là mặc định của hệ thống. Tần suất thực tập phương án chữa cháy và cứu nạn cứu hộ theo Luật Phòng cháy, chữa cháy và cứu nạn, cứu hộ 2024 và văn bản hướng dẫn: đối chiếu quy định hiện hành và yêu cầu của cơ quan Công an địa phương với từng cơ sở.
