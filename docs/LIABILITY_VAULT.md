# Hồ sơ sự cố khách niêm phong (Phase 133)

Hồ sơ để bảo vệ trách nhiệm pháp lý khi khách gặp sự cố tại cơ sở (trượt ngã, chấn thương, ốm, nghi ngộ độc, dị ứng, đuối nước, mất cắp, hư hỏng tài sản, xô xát, cháy khói).

## Lập và nộp

- Lễ tân, buồng phòng, nhà hàng, spa, quản lý lập **nháp** tại cơ sở mình (`liability_incidents`, mã `SC<yymm>-<số>`). Mọi trường để trống được khi đang nháp.
- Nháp gồm: thời điểm, khu vực và vị trí cụ thể, loại, mức độ (nhẹ, vừa, nghiêm trọng, nguy hiểm tính mạng), người bị ảnh hưởng, đặt phòng (tuỳ chọn), diễn biến, sơ cứu (có / không, chi tiết), chuyển cơ sở y tế (có / không, tên), gọi 115, báo công an (đơn vị / số biên bản), nhân chứng (tên, là khách / nhân viên / người khác, liên hệ, lời kể), các đoạn camera (camera, từ, đến, ghi chú) hoặc lý do không có camera, tệp đính kèm (JPEG, PNG, WebP, PDF; tối đa 30 tệp).
- **Nộp** (`POST liability-incidents/:id/submit`) chỉ được khi đủ (`liabilitySubmitErrors` trong `packages/shared/src/liability.ts`): mô tả từ 30 ký tự, ghi rõ có / không sơ cứu và chuyển y tế, có tên cơ sở y tế nếu chuyển, có đơn vị công an nếu đã báo, lời kể nhân chứng từ 10 ký tự, có camera hoặc lý do, mỗi đoạn camera tối đa 24 giờ, thời điểm không ở tương lai. Mức nghiêm trọng trở lên mà không sơ cứu, không chuyển y tế thì không nộp được. Thiếu → `400 LIABILITY_INCOMPLETE` kèm danh sách.
- Khi nộp: máy so mã băm từng tệp với kho tệp, rồi tính **dấu niêm phong** SHA-256 trên JSON chuẩn hoá của nội dung (`liabilitySealPayload`), lưu `seal_hash`, `submitted_at`, `submitted_by`. Mức nghiêm trọng, nguy hiểm tính mạng báo ngay lên màn quản lý cơ sở (sự kiện realtime `guest.alert`).

## Sau khi niêm phong

- Không sửa, không xoá (trigger `liability_incidents_guard`, lỗi `LIABILITY_SEALED`; API trả `409 LIABILITY_SEALED`).
- Thông tin mới ghi bằng **phụ lục** (`liability_addenda`, chỉ thêm, trigger `liability_addenda_guard`): ghi chú, cập nhật y tế, đã trích xuất camera, khách khiếu nại / đòi bồi thường, làm việc với bảo hiểm, pháp lý; tệp thêm sau niêm phong thành phụ lục "tệp bổ sung". Người lập hoặc quản lý cơ sở thêm phụ lục.
- **Kiểm niêm phong** (`GET liability-incidents/:id/verify`): tính lại dấu từ nội dung đang lưu và mã băm từng tệp trên đĩa.

## Ai xem được

- Người lập xem, sửa nháp của mình. Sau khi nộp, người lập chỉ thấy tóm tắt (mã, thời điểm, loại, mức độ, trạng thái).
- **Toàn văn** (y tế, nhân chứng, camera, tệp): quyền `SEC.LIABILITY.READ`: vai trò quản lý tại cơ sở, quản trị hệ thống, chức danh **Pháp chế, tuân thủ** (`LEGAL`, vai trò chỉ xem + quyền này). Không có vai trò SUPER_ADMIN hay LEGAL riêng như spec: dùng quản trị, quản lý cơ sở và chức danh pháp chế.
- Mỗi lần xem toàn văn, mở tệp, kiểm niêm phong ghi nhật ký nhạy cảm (`liability.view`, `liability.file_view`, `liability.verify`); xem danh sách người đã xem ở `GET liability-incidents/:id/views`.
- Tệp hồ sơ lưu loại `INCIDENT` (riêng tư, niêm phong): không mở qua kho ảnh chung (`properties/:pid/media/:id/file` trả 404), chỉ qua `GET liability-incidents/:id/files/:mediaId` (không lưu đệm).

## Camera

- Đầu ghi tự ghi đè sau `LIABILITY_CCTV_OVERWRITE_DAYS` ngày (mặc định 15). Mỗi đoạn camera hiện "trích xuất trước ngày …" (ngày bắt đầu + số ngày − 1). Chưa có phụ lục "Đã trích xuất camera" thì trang nhắc.

## Màn hình, API

- **Lễ tân → Hồ sơ sự cố khách** (`/liability`).
- API: `GET|POST properties/:pid/liability-incidents`, `GET|PATCH liability-incidents/:id`, `POST liability-incidents/:id/files?label=`, `POST liability-incidents/:id/files/:mediaId/detach`, `GET liability-incidents/:id/files/:mediaId`, `POST liability-incidents/:id/submit`, `POST liability-incidents/:id/addenda {kind, body}`, `GET liability-incidents/:id/verify`, `GET liability-incidents/:id/views`.
