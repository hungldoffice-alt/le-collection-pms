# Hàng đi đường TK 151 (Phase 174)

## Lúc tàu chạy

Bấm **Xác nhận tàu đã chạy** (ngày tàu chạy không sau ngày kinh doanh, không quá 31 ngày trước). Máy kiểm lại giá đơn mua (chặn giá bất thường, Phase 135), số còn lại của từng dòng, khối lượng nếu chia theo kg, rồi ghi một chứng từ:

| Nợ | Có | Số tiền |
|---|---|---|
| 151 (cơ sở của từng đơn) | 331 nhà cung cấp | số xếp × đơn giá đơn mua |
| 151 (cơ sở của từng dòng) | 331 nhà xe | cước + phí phân bổ |
| 1331 (cơ sở tạo lô) | 331 nhà xe | thuế GTGT cước |

Hoá đơn cước vào sổ hoá đơn đầu vào cùng chứng từ (để kê khai thuế), không ghi công nợ lần hai.

## Đang đi đường

- Nhận hàng theo đơn mua bị chặn với dòng đang trên lô (`FREIGHT_IN_TRANSIT`): phải dỡ qua lô.
- Thẻ **Hàng đi đường**: giá trị từng dòng chưa dỡ (hàng + cước) theo cơ sở, đối chiếu số dư TK 151 trên sổ cái. Chênh lệch khác 0 khi có bút toán tay vào 151.
- Giờ đến dự kiến = giờ đã khai trên lô; không khai thì ngày tàu chạy (14:00) + `ISLAND_TRANSIT_LEAD_DAYS` ngày.
- Lượt quét (`FREIGHT_SCAN_INTERVAL_MS`, mặc định 30 phút) báo **một lần** khi lô quá giờ đến + `FREIGHT_DELAY_GRACE_HOURS` (12) mà chưa cập cảng: nhật ký `freight.delayed`, thông báo thời gian thực cho các cơ sở có hàng, chuông khẩn "Lô hàng ra đảo trễ giờ đến".
- **Dời giờ đến** (biển động, tàu nghỉ, chờ cảng) cần lý do; đếm số lần dời, báo trễ tính lại từ giờ mới.
- **Báo cập cảng** khi tàu tới đảo; lô chuyển sang Đã cập cảng, chờ dỡ.

## Lúc dỡ hàng

Phần đủ nhập kho ghi Có 151 (không ghi thêm 331 tiền hàng); xem `TRANSIT_CLAIMS.md`. Khi mọi dòng đã dỡ, lô đóng và TK 151 của lô về 0.
