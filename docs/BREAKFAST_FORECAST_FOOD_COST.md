# Dự báo ăn sáng cho bếp và rà giá vốn món ăn theo tuần (Phase 126)

## Dự báo ăn sáng

- Mỗi 5 phút máy kiểm tra; từ `BREAKFAST_FORECAST_AT` (mặc định `18:00` giờ Việt Nam) lập dự báo cho **sáng mai** của mọi cơ sở có phòng đang hoạt động chưa có bản dự báo ngày đó.
- Tính khách ăn sáng đêm trước ngày phục vụ:
  - khách **đang ở** (CHECKED_IN) có đêm đó trong kỳ ở;
  - khách **sắp đến** (CONFIRMED / TENTATIVE) nhận phòng từ ngày kinh doanh hiện tại trở đi;
  - chỉ mã giá có ăn sáng (BB, HB, FB). Khách chỉ thuê phòng (RO) không tính.
- Kết quả: số phòng, người lớn, trẻ em; tách khách đang ở / khách đến; theo gói ăn; theo quốc tịch (8 nước nhiều nhất, còn lại gộp "Nước khác"). Quốc tịch lấy theo khách đứng tên đặt phòng.
- Lưu một bản chụp mỗi cơ sở mỗi ngày phục vụ (`breakfast_forecasts`). Tính lại thì tăng `revision`, nhật ký `breakfast.forecast` ghi số trước / sau.
- Gửi bếp: realtime `breakfast.forecast` (phòng `property:<id>`), và webhook `BREAKFAST_FORECAST_WEBHOOK_URL` nếu đặt (qua hàng đợi webhook có ký, thử lại).
- Màn **Nhà hàng → Dự báo ăn sáng**: số đã gửi bếp, số tính lại lúc này và chênh lệch (đặt mới, huỷ, đổi ngày), nút "Tính lại và gửi bếp" (chỉ ngày sau ngày kinh doanh, tối đa 14 ngày tới), lịch sử dự báo so với thực tế đã soát.
- Độ chính xác = suất trong tiêu chuẩn đã soát / suất dự báo (suất thêm tính tiền không tính).

API: `GET|POST properties/:pid/breakfast/forecast`, `GET properties/:pid/breakfast/forecast-history?from&to` (vai trò nhà hàng, lễ tân, quản lý).

## Rà giá vốn món ăn theo tuần

- Mỗi 30 phút máy kiểm tra; từ `FOOD_COST_REVIEW_AT` (mặc định `10:00`) rà **tuần trước (thứ Hai → Chủ nhật)** cho mọi cơ sở có điểm bán nhà hàng / bar đang hoạt động.
- So **giá vốn thực xuất kho** cho nhà hàng / bar với **giá vốn theo công thức** của món đã bán (cùng cách tính báo cáo Chênh lệch giá vốn món ăn).
- Lệch = (thực − lý thuyết) / lý thuyết. Vượt `FOOD_COST_VARIANCE_PCT` (mặc định 3%, khoảng 0,5–50) **theo cả hai chiều** thì gắn cờ. Có xuất kho mà lý thuyết bằng 0 cũng gắn cờ.
- Lưu 10 nguyên liệu lệch nhiều nhất và số nguyên liệu có xuất mà không thuộc công thức nào.
- Gắn cờ: realtime `fnb.food_cost.flag`, webhook `FOOD_COST_WEBHOOK_URL` (không đặt thì dùng `ALERT_WEBHOOK_URL`).
- Giải trình: bếp trưởng / quản lý / kế toán có `POS.FOODCOST` ghi **một lần** (≥ 10 ký tự), không sửa được. Trigger `food_cost_reviews_guard`: không xoá, số liệu không đổi, giải trình chỉ đặt một lần.
- Màn **Nhà hàng → Giá vốn món theo tuần** (danh sách tuần, chi tiết, giải trình, nút rà tuần trước nếu máy chưa rà).

Quyền mới `POS.FOODCOST` (phân hệ POS): vai trò nhà hàng, quản lý, kế toán; chức danh bếp trưởng (CHEF) có sẵn.

API: `GET food-cost/reviews?propertyId`, `POST properties/:pid/food-cost/reviews {weekFrom}` (409 nếu tuần chưa hết, 400 nếu không phải thứ Hai), `POST food-cost/reviews/:id/explain {explanation}` (409 `FOOD_COST_EXPLAINED` nếu đã giải trình).
