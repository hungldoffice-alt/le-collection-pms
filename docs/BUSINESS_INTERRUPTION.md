# Bản tin gián đoạn và báo cáo thiệt hại (Phase 120)

## Bản tin (quyền `BI.DISRUPTION`, lễ tân / quản lý)

Ghi bản tin từ nguồn chính thức: loại (bão, dừng tàu / chuyến bay, mất điện lưới, khác), nội dung, cấp độ, **cơ quan phát**, **số hiệu**, giờ bắt đầu / kết thúc (giờ Việt Nam), số giờ mất điện. Hệ thống không tự lấy tin thời tiết từ internet.

- Quản lý **khác người ghi** bấm **Xác minh** sau khi đối chiếu bản gốc (`BI.DISRUPTION.VERIFY`; tự xác minh → 409 `DISRUPTION_SELF_VERIFY`).
- Gắn bản tin vào sự kiện bất khả kháng (Phase 65) khi chưa xác minh. Ghi sai thì **Huỷ** kèm lý do; bản tin không sửa / xoá được.

## Báo cáo thiệt hại (quyền `BI.LOSS.REPORT`, kế toán / quản lý)

Chọn một sự kiện bất khả kháng hoặc khoảng ngày (tối đa 92 ngày):

| Khoản | Cách tính |
|---|---|
| Phí huỷ / không đến được miễn | thao tác "Miễn phí" của sự kiện |
| Doanh thu phòng mất | giá phòng × số đêm của đặt phòng huỷ / không đến được miễn phí, mỗi đặt phòng một lần |
| Giảm giá gia hạn hỗ trợ | thao tác "Gia hạn giá hỗ trợ" |
| Cọc giữ làm tín dụng | thao tác "Giữ cọc" |
| Điện / nước / dầu máy phát tăng | chi phí trong kỳ − bình quân ngày của `BI_BASELINE_DAYS` (28) ngày ngay trước × số ngày |
| Giờ mất điện | tổng giờ của bản tin mất điện lưới |

Các khoản theo sự kiện được tách: **có bản tin đã xác minh** (đủ chứng cứ gửi bảo hiểm) và **chưa xác minh**. Tải Excel / CSV hoặc in (có ô ký người lập, kế toán trưởng, giám đốc). Báo cáo là chứng từ quản trị, không tự ghi bút toán.
