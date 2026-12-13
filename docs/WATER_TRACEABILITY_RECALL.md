# Truy xuất lô nước đóng chai và thu hồi (Phase 158)

Trang **Xưởng → Truy xuất, thu hồi lô nước** (`/production/trace`). Xem: kho, buồng phòng, quản lý, kế toán của xưởng; lễ tân và nhà hàng của cơ sở nhận chỉ thấy thẻ Thu hồi.

## Nhật ký xử lý nước theo ca

Kho / quản lý có `IV.WATER.TRACE` ghi mỗi ca: TDS nước cấp và sau RO, áp RO, đèn UV (sáng / hỏng, số giờ), ozone dư. Chỉ số ngoài ngưỡng hiện ngay khi nhập và lưu thành danh sách lỗi của ca.

| Ngưỡng | Mặc định |
|---|---|
| TDS sau RO `WATER_RO_PERMEATE_TDS_MAX` | 50 ppm |
| Tỉ lệ loại bỏ RO `WATER_RO_REJECTION_MIN_PCT` | 90% |
| Ozone dư `WATER_OZONE_MIN` – `WATER_OZONE_MAX` | 0,1 – 0,4 mg/L |
| Giờ đèn UV `WATER_UV_LAMP_HOURS_MAX` | 9.000 giờ |

Nhật ký chỉ thêm (trigger chặn sửa, xoá). Khi kết luận kiểm nghiệm lô **đạt**, ngày chạy mẻ phải có ít nhất một nhật ký đạt (409 `WATER_NO_TREATMENT_LOG` / `WATER_TREATMENT_FAILED`); các nhật ký của ngày đó được gắn vào lô. `WATER_TRACE_GUARD=off` chỉ gắn, không chặn.

## Truy xuất

- **Ngược dòng**: nhật ký xử lý nước của ngày chạy mẻ, lô vật tư đã xuất kho cho mẻ (phôi, nắp, nhãn, kèm hạn dùng), vật tư ngoài kho có ghi số lô, kết quả kiểm nghiệm.
- **Xuôi dòng**: mọi lần giao bình đầy theo lô từ sổ vỏ bình, gộp theo nơi nhận (cơ sở trong chuỗi hoặc khách sỉ).
- **Tra ngược lô vật tư**: nhập số lô, thấy các mẻ nước đã dùng và nơi đã nhận.

## Thu hồi một lần bấm

Quản lý có `IV.RECALL` chọn mức thu hồi (I / II / III) và lý do ≥ 10 ký tự:

1. Lô bị đánh dấu thu hồi; số còn ở xưởng bị khoá, giao thêm bị chặn ở CSDL (409 `BATCH_RECALLED`).
2. Lập đợt thu hồi `THyymm-nnn` với danh sách nơi nhận, số đã nhận, ngày giao đầu / cuối; danh sách được băm SHA-256 để đối chiếu.
3. Báo ngay cho các cơ sở nhận (thông báo trực tiếp) và kênh cảnh báo xưởng (webhook).

Từng nơi nhận được ghi kết quả (đã báo, đã thu về kèm số lượng, đã dùng hết, đã huỷ tại chỗ có biên bản) bởi xưởng hoặc quản lý cơ sở nhận. Số thu về không giảm và không vượt số đã nhận. Đóng đợt cần mọi nơi nhận có kết quả (409 `RECALL_OPEN_LINES`); đợt đã đóng bị khoá (`RECALL_LOCKED`). Đợt thu hồi đang mở là chỉ báo mức ảnh hưởng 5 trong sổ rủi ro.

## Giới hạn

- Lô chạy trước khi nâng cấp không có nhật ký gắn kèm; truy xuất hiển thị nhật ký theo ngày chạy nếu có.
- Không in sẵn biên bản thu hồi; danh sách và mã băm xem trên trang.
