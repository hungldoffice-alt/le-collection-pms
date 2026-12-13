# Kiểm tra chất lượng thương hiệu và khắc phục (QA / CAPA, Phase 119)

## Bộ tiêu chuẩn

Bộ **LC-BRAND** (21 mục) có sẵn theo khu: Sảnh, Phòng khách (đồ vải, tiện nghi), Cảnh quan, Spa, F&B, Xưởng giặt. Mỗi mục có trọng số, điểm tối đa, có bắt buộc ảnh không, và mức độ CAPA khi không đạt (nghiêm trọng / lớn / nhỏ). Sửa bộ tiêu chuẩn = tạo phiên bản mới (quyền `QA.TEMPLATE`, quản trị), bản cũ ngừng dùng; lượt kiểm cũ giữ nguyên mục đã chép.

## Lượt kiểm (quyền `QA.AUDIT`, quản lý)

1. Bắt đầu lượt kiểm (ngày kiểm trong 30 ngày gần nhất).
2. Chấm từng mục 0..tối đa hoặc **Không áp dụng**; chụp ảnh (ảnh riêng tư, loại `QA`).
3. Nộp khi đã chấm hết. Mục bắt buộc ảnh hoặc dưới ngưỡng phải có ảnh; mục dưới ngưỡng phải có ghi chú.
4. Điểm = Σ(điểm / tối đa × trọng số) / Σ trọng số, theo khu và tổng. Nộp xong không sửa được.

## CAPA

Mục dưới `QA_CAPA_THRESHOLD_PCT` (85%) tự thành phiếu CAPA cho bộ phận của khu, hạn = ngày kiểm + `QA_CAPA_DAYS_CRITICAL` / `MAJOR` / `MINOR` (2 / 7 / 14 ngày).

- Bộ phận (`QA.CAPA`) ghi nguyên nhân, khắc phục, phòng ngừa (mỗi ô ≥ 10 ký tự) và ảnh sau khi sửa.
- Quản lý khác người khắc phục (`QA.CAPA.VERIFY`) xác nhận đóng, hoặc mở lại kèm ghi chú (409 `CAPA_SELF_VERIFY` nếu tự xác nhận).
- Quá hạn chưa khắc phục: báo một lần (realtime, webhook `qa.capa_overdue` tới `QA_CAPA_WEBHOOK_URL`).

## KPI quản lý cơ sở

KPI tháng có thêm dòng **Quản lý cơ sở** (`GM`): điểm QA bình quân các lượt nộp trong tháng (60%, mục tiêu `KPI_QA_SCORE_TARGET` 90) và tỷ lệ CAPA đến hạn trong tháng được khắc phục đúng hạn (40%, `KPI_CAPA_ONTIME_PCT` 90).
