# Bán vượt có kiểm soát

Quyết định của chủ đầu tư (12/12/2026): cho phép bán vượt, nhưng có giới hạn, có người chịu trách nhiệm và có nhật ký.

## Nguyên tắc

- Phòng **đã xếp số** không bao giờ bị trùng: ràng buộc `room_nights UNIQUE(room_id, night)` giữ nguyên.
- Bán vượt chỉ là đặt phòng **theo hạng, chưa xếp số phòng** (`reservations.overbooked = true`, `waitlist_room_type_id`, `waitlist_rooms`).
- Mỗi cơ sở × hạng × đêm có giới hạn (`overbook_limits`, mặc định 0 = tắt). Trần: `OVERBOOK_MAX_PCT` % số phòng của hạng (mặc định 10%, tối thiểu 1).
- Số phòng bán vượt chưa xếp ≤ giới hạn ở mọi đêm. Kiểm tra trong giao dịch có khoá tư vấn theo (cơ sở, hạng), nên nhiều người bấm cùng lúc cũng không vượt.
- Không hạ được giới hạn xuống dưới số đã bán vượt.

## Quyền

| Quyền | Ai | Việc |
|---|---|---|
| `RM.OVERBOOK.LIMIT` | Quản lý, trưởng bộ phận lễ tân (FOM); giám sát lễ tân không có | Đặt giới hạn (xác nhận mức 2, ghi lý do, nhật ký `overbook.limit`) |
| `FO.RES.OVERBOOK` | Quản lý, FOM, giám sát lễ tân (FO-SUP); nhân viên lễ tân (GSA) không có | Nhận đặt phòng bán vượt (`reservation.overbook`), chuyển khách (`reservation.walk`) |
| `FO.RES.EDIT` | Lễ tân | Xếp phòng cho đặt phòng bán vượt khi có phòng trống (`reservation.overbook_assign`) |

## Luồng

1. Hết phòng ở màn Tạo đặt phòng → nút **Bán vượt** (giá công bố của hạng, chốt vào đặt phòng).
2. Lịch phòng hiện **+N vượt** ở dòng hạng phòng; Quầy lễ tân hiện "Bán vượt, chưa xếp phòng".
3. Có phòng trống → **Xếp phòng** (giữ giá đã chốt). Chưa xếp thì không nhận phòng được, không đổi ngày được.
4. Hết phòng thật → **Chuyển khách**: ghi nơi nhận (cơ sở trong chuỗi hoặc khách sạn khác), lý do, chi phí đền bù. Đặt phòng huỷ không thu phí.
5. Màn **Bán vượt** (`/overbook`): bảng giới hạn / đã dùng 14 đêm, danh sách chờ xếp, các lần chuyển khách và tổng đền bù.

## Chưa làm

- Chi phí đền bù chỉ ghi nhận trên đặt phòng và báo cáo; kế toán hạch toán chi phí bằng chứng từ chi như thường lệ (chưa tự sinh bút toán).
- Không đẩy tình trạng bán vượt lên OTA (OneCMS chỉ đọc).
