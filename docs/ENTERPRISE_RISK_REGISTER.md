# Sổ rủi ro doanh nghiệp và bản đồ nhiệt (Phase 160)

Trang **Điều hành → Sổ rủi ro, bản đồ nhiệt** (`/governance/risk`). Quản lý và kế toán có `GOV.RISK` xem các cơ sở được phân; pháp nhân chỉ hiện khi xem được mọi cơ sở của pháp nhân đó; rủi ro toàn chuỗi cần vai trò và quyền gán toàn chuỗi.

## Điểm rủi ro

Điểm = khả năng × mức ảnh hưởng (thang 1–5). Mức: 1–4 thấp, 5–9 trung bình, 10–16 cao, 20–25 nghiêm trọng. Bản đồ nhiệt 5 × 5 đặt mỗi rủi ro vào ô theo hai trục; rê chuột vào ô để xem tên.

## Chỉ báo sống (đọc thẳng từ sổ kiểm soát)

Khả năng quy theo số việc đang mở; mức ảnh hưởng cố định theo loại.

| Nhóm | Chỉ báo |
|---|---|
| Tài chính, thuế | ngoại lệ sau Night Audit, công nợ quá hạn trên 90 ngày, nghĩa vụ thuế / báo cáo quá hạn (pháp nhân), nhắc giữ tiền nộp thuế (pháp nhân) |
| Pháp lý, hồ sơ | giấy phép sắp / đã hết hạn, nước thải vượt chuẩn, hợp đồng điện tử sắp hết hạn |
| Vận hành, chất lượng | phiếu kỹ thuật ưu tiên cao, lỗi khoá cửa, vị trí then chốt thiếu người, đồ giặt khách trả trễ |
| An ninh mạng, dữ liệu | cảnh báo an ninh chưa xác nhận |
| Cung ứng, xưởng | dòng mua bị giữ vì vượt giá, lô nước không đạt, đợt thu hồi đang mở |

## Rủi ro ghi tay

Quản lý có `GOV.RISK.EDIT` ghi rủi ro (mã `RR-nnnn`): tên, nhóm, phạm vi (cơ sở hoặc toàn chuỗi), khả năng, ảnh hưởng, người chịu trách nhiệm, biện pháp, hạn rà soát. Mỗi lần rà soát chấm lại điểm, đổi trạng thái (đang mở, đang xử lý, chấp nhận rủi ro, đã đóng) và thêm một dòng lịch sử (chỉ thêm). Rủi ro đã đóng bị khoá (`RISK_LOCKED`). Quá hạn rà soát hiện màu đỏ.

## Giới hạn

- Ngưỡng quy khả năng và mức ảnh hưởng của chỉ báo sống cố định trong mã.
- Trang chỉ đọc chỉ báo, không tự tạo việc khắc phục; mỗi chỉ báo dẫn tới trang xử lý tương ứng.
