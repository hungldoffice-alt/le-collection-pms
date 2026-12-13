# Giấy khám sức khoẻ, tập huấn an toàn thực phẩm, chứng chỉ an toàn (Phase 169)

Trang **Nhân sự → An toàn lao động**, thẻ **Giấy sức khoẻ, chứng chỉ** (`/hse?tab=certs`). Xem: quản lý, nhân sự của cơ sở. Ghi, thu hồi: quyền `HSE.CERT` (mặc định quản lý, nhân sự; mẫu chức danh Chuyên viên nhân sự, Nhân sự kiêm hành chính).

## Giấy bắt buộc theo bộ phận

| Bộ phận (mã trên hồ sơ nhân viên) | Giấy bắt buộc |
|---|---|
| Nhà hàng, bar (`FB`), Bếp (`KITCHEN`), Xưởng nước (`PLANT`) | Khám sức khoẻ hằng năm + giấy tập huấn kiến thức an toàn thực phẩm |
| Spa (`SPA`) | Khám sức khoẻ hằng năm |

Bộ phận khác không bắt buộc nhưng vẫn ghi được giấy. Chứng chỉ PCCC, cứu hộ, sơ cứu dùng cho phần người trực an toàn (xem `SAFETY_COVERAGE_DRILLS.md`).

Danh mục trên là cấu hình mặc định của hệ thống (`HSE_REQUIRED_BY_DEPT` trong `packages/shared/src/hse.ts`), không phải trích dẫn quy định. Chu kỳ khám và nhóm phải tập huấn ATTP cần đối chiếu quy định hiện hành (Luật An toàn thực phẩm, nghị định hướng dẫn và thông tư của Bộ Y tế về khám sức khoẻ) trước khi áp dụng.

## Ghi giấy

- Ngày cấp không ở tương lai, không quá 5 năm trước.
- Hạn gợi ý: khám sức khoẻ 12 tháng, ATTP 36 tháng (sửa theo hạn ghi trên giấy). PCCC, cứu hộ, sơ cứu phải nhập hạn.
- Khám sức khoẻ phải chọn kết luận: đủ sức khoẻ / có hạn chế (ghi hạn chế) / chưa đủ sức khoẻ. Kết luận chưa đủ sức khoẻ: máy nhắc ngay và tính là thiếu giấy.
- Giấy đã ghi **không sửa, không xoá** (trigger cơ sở dữ liệu). Ghi nhầm: **Thu hồi** (lý do bắt buộc) rồi ghi lại. Khám lại thì ghi giấy mới; giấy cũ giữ trong lịch sử.

## Cảnh báo

Lượt quét cảnh báo nhân sự (mỗi 6 giờ) ghi vào `/hr/headcount`:

- `HSE_CERT_EXPIRING`: giấy bắt buộc hết hạn trong `HSE_CERT_ALERT_DAYS` ngày (mặc định 30), một lần cho mỗi giấy.
- `HSE_CERT_MISSING`: nhân viên thiếu / hết hạn / chưa đủ sức khoẻ, một lần mỗi tháng mỗi người.

Hệ thống **không chặn xếp ca**: quản lý tự quyết định (vd chuyển việc không tiếp xúc thực phẩm).

## Dữ liệu cá nhân

Chỉ ghi kết luận và hạn chế công việc, không ghi chẩn đoán bệnh. Bảng chỉ quản lý và nhân sự xem được.
