# Sổ sự cố, tai nạn lao động (Phase 172)

Thẻ **Sự cố, tai nạn** (`/hse?tab=incidents`). **Mọi nhân viên** báo được. Điều tra, hành động, đóng sổ, báo cáo định kỳ: quyền `HSE.INCIDENT` (nhạy cảm; mặc định quản lý, nhân sự).

## Báo cáo

Loại: tai nạn lao động, bệnh nghề nghiệp, suýt xảy ra tai nạn, điều kiện không an toàn. Ghi lúc xảy ra (không ở tương lai), nơi, bộ phận, diễn biến (≥ 10 ký tự), đã xử lý ngay.

- Tai nạn lao động phải chọn mức độ: nhẹ / nặng / chết người.
- Tai nạn và bệnh nghề nghiệp **không ẩn danh** được; suýt tai nạn và điều kiện không an toàn thì được.
- Chỉ người có `HSE.INCIDENT` ghi được người bị nạn và số ngày nghỉ.
- Mã `AT-YYYY-NNNN` theo năm, cấp tuần tự (khoá tư vấn).
- Tai nạn nặng / chết người: cảnh báo `SAFETY_INCIDENT_SERIOUS` ngay và mục khẩn trên chuông.
- Nhân viên thường chỉ thấy báo cáo của mình (không thấy người bị nạn, điều tra).

## Điều tra và hành động

- Nguyên nhân gốc ≥ 20 ký tự + nhóm (con người, quy trình, thiết bị, môi trường, vật tư).
- Hành động khắc phục / phòng ngừa: việc, người làm, hạn (không ở quá khứ). Người làm ghi **đã làm** kèm ghi chú; **người khác** xác nhận (`HSE_SELF_VERIFY`). Quá hạn → `HSE_ACTION_OVERDUE`.

## Việc phải làm theo quy định

Máy tự lập danh mục theo loại và mức độ: sơ cứu, chi phí y tế (mọi tai nạn); trả lương trong thời gian điều trị (có ngày nghỉ); biên bản điều tra cấp cơ sở (trừ chết người, do cơ quan nhà nước điều tra); khai báo cơ quan chức năng (chết người, hoặc nặng từ 2 người); hồ sơ BHXH và bồi thường / trợ cấp (nặng, chết người).

## Đóng sổ

Chỉ đóng khi: đủ nguyên nhân gốc; tai nạn có ít nhất một hành động (suýt tai nạn: có hành động hoặc lý do không cần ≥ 20 ký tự); mọi hành động đã được xác nhận; đủ việc theo quy định (`HSE_CLOSE_BLOCKED`). Đóng sổ cần ghi kết luận; sau khi đóng mọi thứ bị khoá (`HSE_LOCKED`, trigger cơ sở dữ liệu). Không xoá được sự cố.

## Báo cáo định kỳ

6 tháng đầu năm (hạn 05/7) và cả năm (hạn 10/01 năm sau): số tai nạn mất ngày công, người bị nạn, ngày nghỉ, theo loại và mức độ, giờ công lấy từ chấm công, **tần suất trên 1.000.000 giờ** (LTIFR). Gửi cơ quan quản lý lao động cấp tỉnh (từ 2025 là Sở Nội vụ).

Căn cứ tham khảo: Luật An toàn, vệ sinh lao động 2015; Nghị định 39/2016/NĐ-CP và văn bản sửa đổi về khai báo, điều tra, thống kê, báo cáo tai nạn lao động. **Đối chiếu quy định và mẫu báo cáo hiện hành trước khi nộp.**
