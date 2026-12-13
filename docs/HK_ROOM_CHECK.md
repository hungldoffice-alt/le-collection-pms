# Ảnh, video kiểm tra phòng và báo lỗi phòng (13/12/2026)

Yêu cầu: "Module buồng phòng nên thêm hình ảnh video kiểm tra phòng trước khi dọn, báo lỗi phòng bằng hình ảnh. Có thể chụp trực tiếp bằng điện thoại để không phải lưu trữ trên điện thoại."

## Luồng trên điện thoại (/hk)

- **Kiểm tra phòng**: chụp ảnh (ô chọn tệp `capture="environment"` mở thẳng camera sau, ảnh không vào thư viện ảnh), quay video tối đa 30 giây. Mỗi tệp tải lên ngay khi chụp, có % và nút Gửi lại khi mất mạng. Chọn *Phòng bình thường* hoặc *Có vấn đề* (ghi chú hoặc thêm lỗi phòng, chọn ảnh của lỗi trong ảnh vừa chụp).
- **Báo lỗi phòng**: ảnh, loại lỗi, mức (nhẹ / trong ngày / nặng), vị trí, mô tả. Mỗi lỗi mở một phiếu kỹ thuật `CORRECTIVE` (lỗi nặng ưu tiên `HIGH`), có thông báo loa kỹ thuật nếu đã bật.
- **Ảnh phòng**: lịch sử 30 ngày, kèm lỗi còn đang sửa. Video đã tự xoá hiện "Video đã xoá sau N ngày".
- Thẻ phòng: *Chụp kiểm tra trước khi dọn* (bắt buộc mà chưa kiểm), *Đã chụp kiểm tra*, *N lỗi đang sửa*.

Ảnh được thu nhỏ trên máy (cạnh dài 1600 px, JPEG 0,82). Video: trang https quay ngay trên trang (`MediaRecorder`, 1,2 Mbps, tự dừng 30 giây, không ghi âm); trang http mở camera quay của máy, kiểm độ dài sau khi quay.

## Cài đặt (Phân công buồng phòng, quyền `HK.ROOMCHECK.CONFIG`)

| Chế độ | Ý nghĩa |
|---|---|
| Tắt | Ẩn nút Kiểm tra phòng; báo lỗi phòng vẫn dùng được |
| Tuỳ chọn (mặc định) | Buồng phòng chụp khi cần |
| Bắt buộc | Phòng khách vừa trả (`rooms.turnover_at`) phải có lần kiểm từ lúc trả thì mới chuyển Bẩn → Đang dọn / Sạch (409 `PRECLEAN_CHECK_REQUIRED`). Phòng khách ở tiếp không bắt buộc. Hoàn tác không bị chặn. |

Số ngày giữ video 7–365 (mặc định 30).

## Lưu trữ, quyền

- Ảnh, video là `media_assets` loại `HK_CHECK` / `ROOM_DEFECT`: riêng tư, niêm phong (không qua kho ảnh chung), chỉ mở qua `GET properties/:pid/hk/media/:id` (quyền `HK.ROOMCHECK` hoặc `HK.MAINT`, ghi nhật ký `hk.media_view`, video trả từng đoạn `Range`).
- `room_checks`, `room_defects` chỉ ghi thêm (trigger `hk_evidence_append_only`). Lần kiểm gắn đặt phòng vừa trả / đang ở để đối chiếu khi khiếu nại.
- Ảnh đính kèm phải do chính người gửi chụp trong 12 giờ, chưa dùng cho lần kiểm (lỗi) khác, tối đa 8 tệp, 2 video.
- Dọn tệp (`HK_MEDIA_PURGE_INTERVAL_MS`, mặc định 6 giờ): video quá số ngày giữ (trừ video của lỗi còn đang sửa) và tệp tải lên không dùng sau 48 giờ bị xoá khỏi đĩa (cả kho lạnh), dòng giữ lại với `purged_at`. Ảnh giữ lại, ảnh `HK_CHECK` cũ được nén theo lượt nén ảnh.
- Cỡ video tối đa `MEDIA_VIDEO_MAX_BYTES` (40 MB). Caddy cho `/hk/upload` tới 64 MB, đường khác 20 MB.

## Quyền

| Mã | Vai trò mặc định | Chức danh |
|---|---|---|
| `HK.ROOMCHECK` | Buồng phòng, quản lý | Nhân viên buồng, giám sát buồng, kỹ thuật, buồng phòng kiêm kỹ thuật, trưởng bộ phận buồng |
| `HK.ROOMCHECK.CONFIG` | Quản lý | |

Kiểm thử: `apps/api/test/hk-room-checks.spec.ts`, `packages/shared/src/hk-check.test.ts`.
