# Bảng điều hành nhiều chiều (Phase 128)

## Cấp xem

Toàn chuỗi → Pháp nhân → Cơ sở → Trung tâm lợi nhuận → Kênh bán. Bấm một dòng để đi xuống cấp dưới, giữ bộ lọc phía trên; đường dẫn ở đầu trang để quay lên.

| Trung tâm | Gồm |
|---|---|
| Phòng | bộ phận USALI phòng |
| Ẩm thực | nhà hàng, bar, minibar |
| Spa | spa |
| Giặt là | bộ phận LAUNDRY; giặt cho cơ sở khác qua hoá đơn nội bộ |
| Nhà máy nước | nước bán cho cơ sở khác qua hoá đơn nội bộ |
| Khác | còn lại |

Kênh = nguồn đặt phòng của folio; dịch vụ không gắn đặt phòng tính là **Khách vãng lai**; doanh thu nội bộ là kênh **Nội bộ**.

## Số liệu

- Doanh thu thuần folio (`folio_lines.net`, trước phí phục vụ và VAT), bỏ bộ phận không phải doanh thu (phiếu quà tặng, chênh lệch tỷ giá...).
- Đêm phòng theo kênh; giá phòng trung bình = doanh thu phòng / đêm phòng.
- Doanh thu nội bộ: hoá đơn nội bộ đã phát hành (`ic_invoices` ISSUED) theo dịch vụ. Ở cấp **pháp nhân và toàn chuỗi** được **loại trừ** (đã là chi phí của cơ sở nhận); ở cấp cơ sở trở xuống vẫn hiện.
- Tối đa 366 ngày mỗi lần xem. Tải Excel / CSV (module `BI_DRILLDOWN`).

## An toàn

- Quyền `BI.EXPLORE` (phân hệ BO): quản lý, kế toán. Chỉ thấy cơ sở mình có quyền.
- Mỗi lần xem chạy trong **giao dịch chỉ đọc** (`SET TRANSACTION READ ONLY`, RepeatableRead) với `statement_timeout = BI_STATEMENT_TIMEOUT_MS` (mặc định 15000, khoảng 1000–120000) để truy vấn nặng không giữ kết nối của lễ tân.
- Kết quả không có khoá dữ liệu cá nhân (tên khách, điện thoại, email, giấy tờ...): kiểm `findPii` trước khi trả, có thì bỏ (`stripPii`).
- Không có bản sao đọc riêng (read replica): spec nhắc "kho dữ liệu / bản sao đọc"; hệ thống đọc trên cơ sở dữ liệu chính với giới hạn trên. Khi có bản sao (docs/DR_MULTI_REGION.md) có thể trỏ riêng.

API: `GET bi/explorer?level&from&to&entityId&propertyId&center`, `GET bi/explorer/export` (thêm `format=xlsx|csv`).
